//! Backups of the whole database, made on their own or from Settings, and restoring one (`db::snapshots`).

use std::path::PathBuf;

use crate::db::{Db, snapshots};
use crate::domain::database_backup::{BackupKind, DatabaseBackup, is_daily_due};
use crate::error::AppResult;

/// The backups, newest first.
pub async fn list(dir: PathBuf) -> AppResult<Vec<DatabaseBackup>> {
    tokio::task::spawn_blocking(move || snapshots::list(&dir)).await?
}

/// Makes the day's backup, unless it exists or the library is empty. Returns whether one was made.
pub async fn back_up_daily(db: &Db, dir: PathBuf, now_ms: i64) -> AppResult<bool> {
    db.call(move |connection| {
        let last = snapshots::list(&dir)?
            .into_iter()
            .find(|backup| backup.kind == BackupKind::Daily)
            .map(|backup| backup.created_ms);
        if !is_daily_due(last, now_ms) || !snapshots::has_library(connection)? {
            return Ok(false);
        }
        snapshots::write(connection, &dir, BackupKind::Daily, now_ms)?;
        Ok(true)
    })
    .await
}

pub async fn back_up_now(db: &Db, dir: PathBuf, now_ms: i64) -> AppResult<DatabaseBackup> {
    db.call(move |connection| snapshots::write(connection, &dir, BackupKind::Manual, now_ms))
        .await
}

/// Gets the backup `name` ready to replace the database, after backing up the current state. The app must restart for
/// it to take effect.
pub async fn prepare_restore(db: &Db, database: PathBuf, dir: PathBuf, name: String, now_ms: i64) -> AppResult<()> {
    db.call(move |connection| snapshots::prepare_restore(connection, &database, &dir, &name, now_ms))
        .await
}

#[cfg(test)]
mod tests {
    use super::*;

    const DAY_MS: i64 = 24 * 60 * 60 * 1000;

    #[tokio::test]
    async fn backs_up_a_library_once_a_day() {
        let folder = tempfile::tempdir().unwrap();
        let dir = folder.path().join("backups");
        let db = Db::open_in_memory().unwrap();
        assert!(
            !back_up_daily(&db, dir.clone(), DAY_MS).await.unwrap(),
            "an empty library"
        );
        db.call(|connection| Ok(connection.execute("INSERT INTO library_folders (path) VALUES ('Videos')", [])?))
            .await
            .unwrap();

        assert!(back_up_daily(&db, dir.clone(), DAY_MS).await.unwrap());
        // One made by hand does not count as the day's backup, nor the other way around.
        back_up_now(&db, dir.clone(), DAY_MS + 1).await.unwrap();
        assert!(!back_up_daily(&db, dir.clone(), DAY_MS + 2).await.unwrap());
        assert!(back_up_daily(&db, dir.clone(), 2 * DAY_MS).await.unwrap());

        let kinds: Vec<_> = list(dir).await.unwrap().iter().map(|backup| backup.kind).collect();
        assert_eq!(kinds, [BackupKind::Daily, BackupKind::Manual, BackupKind::Daily]);
    }
}
