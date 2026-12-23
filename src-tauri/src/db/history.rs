//! The watch history: one row each time a video becomes watched.

use std::collections::HashSet;

use rusqlite::{Connection, named_params, params};

use super::hidden::VISIBLE;
use super::videos::{COLUMNS, map_row};
use crate::domain::models::{DailyWatchTotal, HistoryCursor, HistoryEntry, HistoryPage};
use crate::error::AppResult;

/// Records that a video was watched (kept for parity with the legacy `watch_history` table).
pub fn record(connection: &Connection, video_id: i64, watched_seconds: f64) -> AppResult<()> {
    connection.execute(
        "INSERT INTO watch_history (video_id, watch_duration_seconds) VALUES (?1, ?2)",
        params![video_id, watched_seconds.round()],
    )?;
    Ok(())
}

/// Rows before a history cursor (`:until`, `:until_id`), or every row when `:until` is NULL. The first comparison
/// is a plain range on `watched_at`, so SQLite reads only that part of its index.
const BEFORE_CURSOR: &str = "h.watched_at <= COALESCE(:until, '9999-12-31')
                             AND (:until IS NULL OR (h.watched_at, h.video_id) < (:until, :until_id))";

/// History entries: one per video per local day, at its first time that day. Mnemo 1.x wrote a row on every
/// progress tick past the threshold, so its rows are grouped here rather than deleted, and the scan is limited:
/// to rows from `datetime(:from, :shift)` on (all of them when `:from` is NULL) and to rows before the cursor. An
/// entry with a row before the cursor keeps its first time, and one without comes at or after the cursor.
fn entries() -> String {
    format!(
        "SELECT h.video_id, date(h.watched_at, 'localtime') AS day, MIN(h.watched_at) AS watched_at
         FROM watch_history h
         WHERE h.watched_at >= COALESCE(datetime(:from, :shift), '') AND {BEFORE_CURSOR}
         GROUP BY h.video_id, day"
    )
}

/// A page of the history, newest first, starting after `cursor`. Videos in hidden folders are left out.
pub fn list_page(connection: &Connection, cursor: Option<&HistoryCursor>, limit: usize) -> AppResult<HistoryPage> {
    let until = cursor.map(|cursor| cursor.watched_at.as_str());
    let until_id = cursor.map(|cursor| cursor.video_id);
    // One extra entry tells whether an older page exists.
    let count = limit + 1;
    let oldest_day = oldest_day_of_page(connection, until, until_id, count)?;
    let sql = format!(
        "SELECT {COLUMNS}, e.day AS day, strftime('%Y-%m-%dT%H:%M:%SZ', e.watched_at) AS shown_at,
                e.watched_at AS exact_at
         FROM ({entries}) e JOIN videos v ON v.id = e.video_id
         WHERE {VISIBLE}
         ORDER BY e.watched_at DESC, e.video_id DESC
         LIMIT :limit",
        entries = entries()
    );
    let mut statement = connection.prepare_cached(&sql)?;
    let rows = statement
        .query_map(
            named_params! {
                // A day starts within a day of its UTC date in every time zone.
                ":from": oldest_day,
                ":shift": "-1 day",
                ":until": until,
                ":until_id": until_id,
                ":limit": count as i64,
            },
            |row| {
                let entry = HistoryEntry {
                    video: map_row(row)?,
                    day: row.get("day")?,
                    watched_at: row.get("shown_at")?,
                };
                Ok((entry, row.get::<_, String>("exact_at")?))
            },
        )?
        .collect::<Result<Vec<_>, _>>()?;

    let next_cursor = if rows.len() > limit {
        rows.get(limit.saturating_sub(1))
            .map(|(entry, stored_at)| HistoryCursor {
                watched_at: stored_at.clone(),
                video_id: entry.video.id,
            })
    } else {
        None
    };
    let entries = rows.into_iter().take(limit).map(|(entry, _)| entry).collect();
    Ok(HistoryPage { entries, next_cursor })
}

/// The video and local day of each visible row before the cursor, newest first.
fn rows_before_cursor() -> String {
    format!(
        "SELECT h.video_id, date(h.watched_at, 'localtime')
         FROM watch_history h JOIN videos v ON v.id = h.video_id
         WHERE h.watched_at IS NOT NULL AND {BEFORE_CURSOR} AND {VISIBLE}
         ORDER BY h.watched_at DESC"
    )
}

/// The local day of the `count`-th visible entry before the cursor, or `None` when there are fewer. Rows are read
/// newest first, and the entries of a day all come before those of older days, so the page needs no older rows.
fn oldest_day_of_page(
    connection: &Connection,
    until: Option<&str>,
    until_id: Option<i64>,
    count: usize,
) -> AppResult<Option<String>> {
    let mut statement = connection.prepare_cached(&rows_before_cursor())?;
    let mut rows = statement.query(named_params! { ":until": until, ":until_id": until_id })?;
    let mut seen = HashSet::new();
    while let Some(row) = rows.next()? {
        let day: String = row.get(1)?;
        if seen.insert((row.get::<_, i64>(0)?, day.clone())) && seen.len() == count {
            return Ok(Some(day));
        }
    }
    Ok(None)
}

/// Totals for the last `days` local days including today, oldest first, without videos in hidden folders. Days
/// without history are left out. Each video counts once per day, with its full length.
pub fn daily_totals(connection: &Connection, days: u32) -> AppResult<Vec<DailyWatchTotal>> {
    let sql = format!(
        "SELECT e.day, COUNT(*), COALESCE(SUM(v.duration_seconds), 0)
         FROM ({entries}) e JOIN videos v ON v.id = e.video_id
         WHERE e.day >= date('now', 'localtime', :first_day) AND {VISIBLE}
         GROUP BY e.day
         ORDER BY e.day",
        entries = entries()
    );
    let mut statement = connection.prepare_cached(&sql)?;
    let totals = statement
        .query_map(
            named_params! {
                // The scan starts a day earlier than the first local day, which covers every time zone.
                ":from": "now",
                ":shift": format!("-{} days", days.saturating_add(1)),
                ":until": None::<String>,
                ":until_id": None::<i64>,
                ":first_day": format!("-{} days", days.saturating_sub(1)),
            },
            |row| {
                Ok(DailyWatchTotal {
                    day: row.get(0)?,
                    videos: row.get(1)?,
                    seconds: row.get(2)?,
                })
            },
        )?
        .collect::<Result<_, _>>()?;
    Ok(totals)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::test_support;
    use crate::db::videos::tests::{add_video, path};

    /// Stores a history row at a UTC time. Noon keeps the local date the same in time zones from -11h to +11h.
    fn watched_at(connection: &Connection, video_id: i64, at: &str) {
        connection
            .execute(
                "INSERT INTO watch_history (video_id, watched_at, watch_duration_seconds) VALUES (?1, ?2, 0)",
                params![video_id, at],
            )
            .unwrap();
    }

    fn days_and_ids(page: &HistoryPage) -> Vec<(&str, i64)> {
        page.entries
            .iter()
            .map(|entry| (entry.day.as_str(), entry.video.id))
            .collect()
    }

    #[test]
    fn groups_rows_per_video_per_day_newest_first() {
        let connection = test_support::connection();
        let pilot = add_video(&connection, &path(&["D:", "pilot.mkv"]), 1200.0);
        let finale = add_video(&connection, &path(&["D:", "finale.mkv"]), 1500.0);
        // The 1.x player wrote one row per progress tick.
        for minute in 10..40 {
            watched_at(&connection, pilot.id, &format!("2026-03-10 12:{minute}:00"));
        }
        watched_at(&connection, pilot.id, "2026-03-12 12:00:00");
        watched_at(&connection, finale.id, "2026-03-11 12:00:00");

        let page = list_page(&connection, None, 10).unwrap();
        assert_eq!(
            days_and_ids(&page),
            [
                ("2026-03-12", pilot.id),
                ("2026-03-11", finale.id),
                ("2026-03-10", pilot.id)
            ]
        );
        assert_eq!(page.entries[2].watched_at, "2026-03-10T12:10:00Z");
        assert_eq!(page.next_cursor, None);
    }

    #[test]
    fn pages_through_the_history_without_gaps_or_repeats() {
        let connection = test_support::connection();
        let mut expected = Vec::new();
        for day in 1..=7 {
            // Two videos at the same instant must both appear.
            for name in ["ep", "twin"] {
                let video = add_video(&connection, &path(&["D:", &format!("{name}{day}.mkv")]), 60.0);
                watched_at(&connection, video.id, &format!("2026-03-{day:02} 12:00:00"));
                expected.push(video.id);
            }
        }

        let mut seen = Vec::new();
        let mut cursor = None;
        loop {
            let page = list_page(&connection, cursor.as_ref(), 3).unwrap();
            assert!(page.entries.len() <= 3);
            seen.extend(page.entries.iter().map(|entry| entry.video.id));
            match page.next_cursor {
                Some(next) => cursor = Some(next),
                None => break,
            }
        }
        assert_eq!(seen.len(), expected.len());
        seen.sort_unstable();
        expected.sort_unstable();
        assert_eq!(seen, expected);
    }

    #[test]
    fn leaves_out_removed_videos_and_rows_without_a_date() {
        let connection = test_support::connection();
        let kept = add_video(&connection, &path(&["D:", "kept.mkv"]), 60.0);
        let removed = add_video(&connection, &path(&["D:", "removed.mkv"]), 60.0);
        watched_at(&connection, kept.id, "2026-03-10 12:00:00");
        watched_at(&connection, removed.id, "2026-03-10 12:00:00");
        connection
            .execute(
                "UPDATE watch_history SET watched_at = NULL WHERE video_id = ?1",
                [kept.id],
            )
            .unwrap();
        connection
            .execute("DELETE FROM videos WHERE id = ?1", [removed.id])
            .unwrap();

        assert!(list_page(&connection, None, 10).unwrap().entries.is_empty());
    }

    #[test]
    fn sums_each_video_once_per_day_within_the_period() {
        let connection = test_support::connection();
        let short = add_video(&connection, &path(&["D:", "short.mkv"]), 600.0);
        let long = add_video(&connection, &path(&["D:", "long.mkv"]), 3000.0);
        for _ in 0..5 {
            history_row_now(&connection, short.id);
        }
        history_row_now(&connection, long.id);
        connection
            .execute(
                "INSERT INTO watch_history (video_id, watched_at) VALUES (?1, datetime('now', '-30 days'))",
                [long.id],
            )
            .unwrap();

        let totals = daily_totals(&connection, 14).unwrap();
        assert_eq!(totals.len(), 1);
        assert_eq!(totals[0].videos, 2);
        assert_eq!(totals[0].seconds, 3600.0);
        assert_eq!(daily_totals(&connection, 60).unwrap().len(), 2);
    }

    fn history_row_now(connection: &Connection, video_id: i64) {
        record(connection, video_id, 0.0).unwrap();
    }

    /// Every page, from the newest, with `limit` entries each.
    fn all_pages(connection: &Connection, limit: usize) -> Vec<(i64, String)> {
        let mut seen = Vec::new();
        let mut cursor = None;
        loop {
            let page = list_page(connection, cursor.as_ref(), limit).unwrap();
            seen.extend(page.entries.into_iter().map(|entry| (entry.video.id, entry.watched_at)));
            match page.next_cursor {
                Some(next) => cursor = Some(next),
                None => return seen,
            }
        }
    }

    #[test]
    fn pages_keep_the_first_time_of_entries_whose_rows_cross_the_cursor() {
        let connection = test_support::connection();
        let early = add_video(&connection, &path(&["D:", "early.mkv"]), 60.0);
        let late = add_video(&connection, &path(&["D:", "late.mkv"]), 60.0);
        // 1.x ticks of both videos, interleaved on the same day.
        for minute in [10, 20, 30] {
            watched_at(&connection, early.id, &format!("2026-03-10 12:{minute}:00"));
            watched_at(&connection, late.id, &format!("2026-03-10 12:{}:00", minute + 5));
        }
        watched_at(&connection, early.id, "2026-03-09 12:00:00");

        let expected = [
            (late.id, "2026-03-10T12:15:00Z".to_owned()),
            (early.id, "2026-03-10T12:10:00Z".to_owned()),
            (early.id, "2026-03-09T12:00:00Z".to_owned()),
        ];
        assert_eq!(all_pages(&connection, 10), expected);
        assert_eq!(all_pages(&connection, 1), expected);
    }

    #[test]
    fn hidden_videos_do_not_shorten_a_page() {
        let connection = test_support::connection();
        let shown = add_video(&connection, &path(&["D:", "shown.mkv"]), 60.0);
        for day in 1..=3 {
            watched_at(&connection, shown.id, &format!("2026-03-{day:02} 12:00:00"));
        }
        // Newer entries, all hidden: they must not count towards the page.
        for day in 10..=19 {
            let hidden = add_video(&connection, &path(&["D:", "Hidden", &format!("{day}.mkv")]), 60.0);
            watched_at(&connection, hidden.id, &format!("2026-03-{day:02} 12:00:00"));
        }
        crate::db::hidden::hide(&connection, &path(&["D:", "Hidden"])).unwrap();

        let page = list_page(&connection, None, 2).unwrap();
        assert_eq!(
            days_and_ids(&page),
            [("2026-03-03", shown.id), ("2026-03-02", shown.id)]
        );
        let rest = list_page(&connection, page.next_cursor.as_ref(), 2).unwrap();
        assert_eq!(days_and_ids(&rest), [("2026-03-01", shown.id)]);
        assert_eq!(rest.next_cursor, None);
    }

    /// The plan SQLite picks for `sql`, without binding its parameters.
    fn plan(connection: &Connection, sql: &str) -> String {
        let mut statement = connection.prepare(&format!("EXPLAIN QUERY PLAN {sql}")).unwrap();
        let mut rows = statement.raw_query();
        let mut steps = Vec::new();
        while let Some(row) = rows.next().unwrap() {
            steps.push(row.get::<_, String>(3).unwrap());
        }
        steps.join("\n")
    }

    #[test]
    fn reads_only_the_rows_a_page_needs() {
        let connection = test_support::connection();
        let range = "USING INDEX idx_watch_history_watched_at (watched_at>? AND watched_at<?)";
        assert!(plan(&connection, &entries()).contains(range));
        assert!(plan(&connection, &rows_before_cursor()).contains(range));
    }
}
