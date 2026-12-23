//! Automatic copies of the database: why each one was made, how they are named and how many are kept.

use serde::Serialize;
use specta::Type;

const DAY_MS: i64 = 24 * 60 * 60 * 1000;

/// Why a backup was made. Each kind is kept apart, so daily backups never push out the one made before an update.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum BackupKind {
    /// The first time the app starts on a day.
    Daily,
    /// Before a newer version of the app changes the database.
    Migration,
    /// Asked for in Settings.
    Manual,
    /// The library as it was before another backup was restored.
    Restore,
}

impl BackupKind {
    const ALL: [Self; 4] = [Self::Daily, Self::Migration, Self::Manual, Self::Restore];

    /// How the kind is written in file names.
    fn tag(self) -> &'static str {
        match self {
            Self::Daily => "daily",
            Self::Migration => "migration",
            Self::Manual => "manual",
            Self::Restore => "restore",
        }
    }

    /// How many backups of the kind are kept.
    fn kept(self) -> usize {
        match self {
            Self::Daily | Self::Manual => 5,
            Self::Migration | Self::Restore => 2,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct DatabaseBackup {
    /// The file's name in the backups folder, which identifies the backup.
    pub name: String,
    pub kind: BackupKind,
    /// Unix time in milliseconds.
    pub created_ms: i64,
    pub size_bytes: i64,
}

/// The kind and time are kept in the name: file times change when a file is copied to another disk.
pub fn file_name(kind: BackupKind, created_ms: i64) -> String {
    format!("mnemo-{}-{created_ms}.db", kind.tag())
}

/// The kind and time of a backup file, or `None` for any other file.
pub fn parse_file_name(name: &str) -> Option<(BackupKind, i64)> {
    let (tag, created_ms) = name.strip_prefix("mnemo-")?.strip_suffix(".db")?.split_once('-')?;
    let kind = BackupKind::ALL.into_iter().find(|kind| kind.tag() == tag)?;
    Some((kind, created_ms.parse().ok()?))
}

/// Whether the day's backup is still to be made. Days are UTC: which hour the day turns does not matter here.
pub fn is_daily_due(last_ms: Option<i64>, now_ms: i64) -> bool {
    last_ms.is_none_or(|last| last.div_euclid(DAY_MS) != now_ms.div_euclid(DAY_MS))
}

/// The backups beyond how many are kept of their kind. `backups` go from the newest to the oldest.
pub fn beyond_kept(backups: &[DatabaseBackup]) -> Vec<&DatabaseBackup> {
    BackupKind::ALL
        .into_iter()
        .flat_map(|kind| {
            backups
                .iter()
                .filter(move |backup| backup.kind == kind)
                .skip(kind.kept())
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn backup(kind: BackupKind, created_ms: i64) -> DatabaseBackup {
        DatabaseBackup {
            name: file_name(kind, created_ms),
            kind,
            created_ms,
            size_bytes: 1,
        }
    }

    #[test]
    fn names_carry_the_kind_and_the_time() {
        for kind in BackupKind::ALL {
            assert_eq!(
                parse_file_name(&file_name(kind, 1_700_000_000_000)),
                Some((kind, 1_700_000_000_000))
            );
        }
    }

    #[test]
    fn other_files_are_not_backups() {
        for name in [
            "mnemo.db",
            "mnemo-daily-1.db.part",
            "mnemo-daily-soon.db",
            "mnemo-weekly-1.db",
            "../mnemo-daily-1.db",
            "",
        ] {
            assert_eq!(parse_file_name(name), None, "{name}");
        }
    }

    #[test]
    fn the_daily_backup_is_due_once_a_day() {
        let noon = 20_000 * DAY_MS + DAY_MS / 2;
        assert!(is_daily_due(None, noon));
        assert!(!is_daily_due(Some(noon - 60_000), noon));
        // Earlier on the clock than yesterday's, but another day.
        assert!(is_daily_due(Some(noon - DAY_MS + 60_000), noon));
        // A clock set back must not stop the backups until it catches up.
        assert!(is_daily_due(Some(noon + 30 * DAY_MS), noon));
    }

    #[test]
    fn each_kind_keeps_its_newest_backups() {
        let mut backups: Vec<_> = (1..=7).rev().map(|day| backup(BackupKind::Daily, day)).collect();
        backups.extend((1..=3).rev().map(|day| backup(BackupKind::Migration, day)));
        let removed: Vec<_> = beyond_kept(&backups)
            .into_iter()
            .map(|backup| (backup.kind, backup.created_ms))
            .collect();
        assert_eq!(
            removed,
            [
                (BackupKind::Daily, 2),
                (BackupKind::Daily, 1),
                (BackupKind::Migration, 1)
            ]
        );
    }
}
