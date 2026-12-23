//! Copies of the whole database file (`domain::database_backup`) and putting one back.
//!
//! Restoring happens in two steps, because the open database cannot be replaced: [`prepare_restore`] leaves a checked
//! copy of the backup next to the database, and [`apply_pending_restore`] swaps it in before the next start opens it.

use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::time::Duration;

use rusqlite::{Connection, OpenFlags};

use super::migrations;
use crate::domain::database_backup::{BackupKind, DatabaseBackup, beyond_kept, file_name, parse_file_name};
use crate::error::{AppError, AppResult};

/// The restarted app can start before the previous one let go of the database (Windows refuses to replace open files).
const REPLACE_ATTEMPTS: u32 = 50;
const REPLACE_RETRY_DELAY: Duration = Duration::from_millis(100);

/// Copies the database into `dir`, then deletes the backups of each kind beyond how many are kept. The copy only gets
/// its name once complete, so a crash never leaves a broken backup in the list.
pub fn write(connection: &Connection, dir: &Path, kind: BackupKind, now_ms: i64) -> AppResult<DatabaseBackup> {
    std::fs::create_dir_all(dir).map_err(|error| AppError::io(dir, error))?;
    let name = file_name(kind, now_ms);
    let file = dir.join(&name);
    let partial = dir.join(format!("{name}.part"));
    let written = copy_into(connection, &partial).and_then(|()| rename(&partial, &file));
    if let Err(error) = written {
        discard(&partial);
        return Err(error);
    }
    let size_bytes = file.metadata().map_err(|error| AppError::io(&file, error))?.len() as i64;
    for old in beyond_kept(&list(dir)?) {
        discard(&dir.join(&old.name));
    }
    Ok(DatabaseBackup {
        name,
        kind,
        created_ms: now_ms,
        size_bytes,
    })
}

fn copy_into(connection: &Connection, file: &Path) -> AppResult<()> {
    remove_if_present(file)?;
    connection.execute("VACUUM INTO ?1", [file.to_string_lossy()])?;
    // SQLite does not wait for this copy to reach the disk.
    std::fs::OpenOptions::new()
        .write(true)
        .open(file)
        .and_then(|copy| copy.sync_all())
        .map_err(|error| AppError::io(file, error))
}

/// The backups in `dir`, newest first; none while the folder does not exist.
pub fn list(dir: &Path) -> AppResult<Vec<DatabaseBackup>> {
    let failed = |error| AppError::io(dir, error);
    let entries = match std::fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(failed(error)),
    };
    let mut backups = Vec::new();
    for entry in entries {
        let entry = entry.map_err(failed)?;
        let name = entry.file_name().to_string_lossy().into_owned();
        if let Some((kind, created_ms)) = parse_file_name(&name) {
            backups.push(DatabaseBackup {
                name,
                kind,
                created_ms,
                size_bytes: entry.metadata().map_err(failed)?.len() as i64,
            });
        }
    }
    backups.sort_by_key(|backup| std::cmp::Reverse(backup.created_ms));
    Ok(backups)
}

/// Backs up a database that already holds data and is about to be migrated.
pub fn write_before_migrating(connection: &Connection, dir: &Path, now_ms: i64) -> AppResult<Option<DatabaseBackup>> {
    let has_tables: bool = connection.query_row("SELECT EXISTS (SELECT 1 FROM sqlite_master)", [], |row| row.get(0))?;
    if !has_tables || migrations::pending(connection)? <= 0 {
        return Ok(None);
    }
    write(connection, dir, BackupKind::Migration, now_ms).map(Some)
}

/// Whether there is anything worth a daily backup. A library that came up empty must not push out the good backups.
pub fn has_library(connection: &Connection) -> AppResult<bool> {
    Ok(connection.query_row(
        "SELECT EXISTS (SELECT 1 FROM library_folders) OR EXISTS (SELECT 1 FROM videos)",
        [],
        |row| row.get(0),
    )?)
}

/// Checks the backup `name` of `dir`, backs up the current state and leaves the backup ready to replace `database` at
/// the next start.
pub fn prepare_restore(connection: &Connection, database: &Path, dir: &Path, name: &str, now_ms: i64) -> AppResult<()> {
    if !list(dir)?.iter().any(|backup| backup.name == name) {
        return Err(AppError::NotFound(format!("backup {name}")));
    }
    let source = dir.join(name);
    let partial = database.with_extension("db.restore.part");
    // Copied first: the backup of the current state may push this one out.
    let prepared = std::fs::copy(&source, &partial)
        .map_err(|error| AppError::io(&source, error))
        .and_then(|_| check(&partial))
        .and_then(|()| write(connection, dir, BackupKind::Restore, now_ms))
        .and_then(|_| rename(&partial, &pending_restore(database)));
    if prepared.is_err() {
        discard(&partial);
    }
    prepared
}

/// Refuses a file that is not a sound database this version can open.
fn check(file: &Path) -> AppResult<()> {
    let damaged = |error: rusqlite::Error| {
        tracing::warn!(file = %file.display(), %error, "unreadable database backup");
        AppError::InvalidInput("this backup is damaged and can't be restored".into())
    };
    let connection = Connection::open_with_flags(file, OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(damaged)?;
    let verdict: String = connection
        .query_row("PRAGMA quick_check(1)", [], |row| row.get(0))
        .map_err(damaged)?;
    if verdict != "ok" {
        return Err(damaged(rusqlite::Error::InvalidParameterName(verdict)));
    }
    if migrations::pending(&connection)? < 0 {
        return Err(AppError::InvalidInput(
            "this backup was made by a newer version of Mnemo".into(),
        ));
    }
    Ok(())
}

fn pending_restore(database: &Path) -> PathBuf {
    database.with_extension("db.restore")
}

/// Puts a backup chosen in the previous session in place of `database`, which must not be open. If it fails, the
/// backup stays ready for the next start.
pub fn apply_pending_restore(database: &Path) -> AppResult<()> {
    let pending = pending_restore(database);
    if !pending.exists() {
        return Ok(());
    }
    let mut attempt = 1;
    loop {
        match replace(database, &pending) {
            Ok(()) => {
                tracing::info!(database = %database.display(), "database restored from a backup");
                return Ok(());
            }
            Err(error) if attempt == REPLACE_ATTEMPTS => return Err(error),
            Err(_) => std::thread::sleep(REPLACE_RETRY_DELAY),
        }
        attempt += 1;
    }
}

/// The journals go first: SQLite would apply the ones of the old database to the new file.
fn replace(database: &Path, pending: &Path) -> AppResult<()> {
    for extension in ["db-wal", "db-shm", "db-journal"] {
        remove_if_present(&database.with_extension(extension))?;
    }
    rename(pending, database)
}

fn rename(from: &Path, to: &Path) -> AppResult<()> {
    std::fs::rename(from, to).map_err(|error| AppError::io(to, error))
}

fn remove_if_present(file: &Path) -> AppResult<()> {
    match std::fs::remove_file(file) {
        Err(error) if error.kind() != ErrorKind::NotFound => Err(AppError::io(file, error)),
        _ => Ok(()),
    }
}

/// Deletes a file that is no longer needed; a leftover does no harm, so a failure is only logged.
fn discard(file: &Path) {
    if let Err(error) = remove_if_present(file) {
        tracing::warn!(%error, "could not delete an old database backup");
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::Db;

    const NOW: i64 = 1_800_000_000_000;

    struct Fixture {
        dir: tempfile::TempDir,
    }

    impl Fixture {
        fn new() -> Self {
            Self {
                dir: tempfile::tempdir().unwrap(),
            }
        }

        fn database(&self) -> PathBuf {
            self.dir.path().join("mnemo.db")
        }

        fn backups(&self) -> PathBuf {
            self.dir.path().join("backups")
        }

        fn open(&self) -> Db {
            Db::open(&self.database(), &self.backups(), NOW).unwrap()
        }

        /// The files next to the database that belong to a restore.
        fn restore_leftovers(&self) -> usize {
            std::fs::read_dir(self.dir.path())
                .unwrap()
                .filter(|entry| {
                    let name = entry.as_ref().unwrap().file_name();
                    name.to_string_lossy().contains("restore")
                })
                .count()
        }
    }

    async fn add_folder(db: &Db, path: &'static str) {
        db.call(move |connection| Ok(connection.execute("INSERT INTO library_folders (path) VALUES (?1)", [path])?))
            .await
            .unwrap();
    }

    async fn folder_paths(db: &Db) -> Vec<String> {
        db.call(|connection| crate::db::folders::paths(connection))
            .await
            .unwrap()
    }

    async fn back_up(db: &Db, fixture: &Fixture, now_ms: i64) -> DatabaseBackup {
        let dir = fixture.backups();
        db.call(move |connection| write(connection, &dir, BackupKind::Manual, now_ms))
            .await
            .unwrap()
    }

    async fn restore(db: &Db, fixture: &Fixture, name: &str, now_ms: i64) -> AppResult<()> {
        let (database, dir, name) = (fixture.database(), fixture.backups(), name.to_owned());
        db.call(move |connection| prepare_restore(connection, &database, &dir, &name, now_ms))
            .await
    }

    #[tokio::test]
    async fn a_new_database_is_not_backed_up() {
        let fixture = Fixture::new();
        fixture.open();
        assert_eq!(list(&fixture.backups()).unwrap(), []);
    }

    #[tokio::test]
    async fn a_database_is_backed_up_before_its_migration_and_only_then() {
        let fixture = Fixture::new();
        // A 1.x database: tables, but no schema version.
        let legacy = Connection::open(fixture.database()).unwrap();
        legacy
            .execute_batch(
                "CREATE TABLE library_folders (id INTEGER PRIMARY KEY AUTOINCREMENT, path TEXT UNIQUE NOT NULL,
                     created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
                 INSERT INTO library_folders (path) VALUES ('Old');",
            )
            .unwrap();
        drop(legacy);

        let db = fixture.open();
        assert_eq!(folder_paths(&db).await, ["Old"]);
        drop(db);
        fixture.open();

        let backups = list(&fixture.backups()).unwrap();
        assert_eq!(backups.len(), 1);
        assert_eq!((backups[0].kind, backups[0].created_ms), (BackupKind::Migration, NOW));
        let copy = Connection::open(fixture.backups().join(&backups[0].name)).unwrap();
        let columns: i64 = copy
            .query_row("SELECT COUNT(*) FROM pragma_table_info('library_folders')", [], |row| {
                row.get(0)
            })
            .unwrap();
        assert_eq!(columns, 3, "the copy keeps the schema from before the migration");
    }

    #[tokio::test]
    async fn opens_the_database_even_when_the_backup_before_a_migration_fails() {
        let fixture = Fixture::new();
        Connection::open(fixture.database())
            .unwrap()
            .execute_batch("CREATE TABLE notes (id INTEGER)")
            .unwrap();
        // A file where the folder should be.
        std::fs::write(fixture.backups(), b"").unwrap();
        assert!(folder_paths(&fixture.open()).await.is_empty());
    }

    #[tokio::test]
    async fn a_restored_backup_replaces_the_library_at_the_next_start() {
        let fixture = Fixture::new();
        let db = fixture.open();
        add_folder(&db, "Before").await;
        let backup = back_up(&db, &fixture, NOW).await;
        assert!(backup.size_bytes > 0);
        add_folder(&db, "After").await;

        restore(&db, &fixture, &backup.name, NOW + 1).await.unwrap();
        assert_eq!(
            folder_paths(&db).await,
            ["Before", "After"],
            "nothing changes until the restart"
        );
        drop(db);

        let db = fixture.open();
        assert_eq!(folder_paths(&db).await, ["Before"]);
        assert_eq!(fixture.restore_leftovers(), 0);

        // The state before the restore can be brought back the same way.
        let previous = list(&fixture.backups()).unwrap().remove(0);
        assert_eq!(previous.kind, BackupKind::Restore);
        restore(&db, &fixture, &previous.name, NOW + 2).await.unwrap();
        drop(db);
        assert_eq!(folder_paths(&fixture.open()).await, ["Before", "After"]);
    }

    #[tokio::test]
    async fn journals_of_the_replaced_database_are_not_applied_to_the_backup() {
        let fixture = Fixture::new();
        let db = fixture.open();
        add_folder(&db, "Before").await;
        let backup = back_up(&db, &fixture, NOW).await;
        add_folder(&db, "After").await;
        restore(&db, &fixture, &backup.name, NOW + 1).await.unwrap();
        // The app was killed: its write-ahead log is still there after the database is let go of.
        let wal = fixture.database().with_extension("db-wal");
        let left_behind = std::fs::read(&wal).unwrap();
        assert!(!left_behind.is_empty());
        drop(db);
        std::fs::write(&wal, left_behind).unwrap();

        assert_eq!(folder_paths(&fixture.open()).await, ["Before"]);
    }

    #[tokio::test]
    async fn the_oldest_backup_before_a_restore_can_itself_be_restored() {
        // Its own restore makes a third backup of that kind, which pushes it out.
        let fixture = Fixture::new();
        let db = fixture.open();
        add_folder(&db, "First").await;
        let dir = fixture.backups();
        let oldest = db
            .call(move |connection| {
                let oldest = write(connection, &dir, BackupKind::Restore, NOW)?;
                write(connection, &dir, BackupKind::Restore, NOW + 1)?;
                Ok(oldest)
            })
            .await
            .unwrap();
        add_folder(&db, "Second").await;

        restore(&db, &fixture, &oldest.name, NOW + 2).await.unwrap();
        drop(db);
        assert_eq!(folder_paths(&fixture.open()).await, ["First"]);
    }

    #[tokio::test]
    async fn refuses_backups_that_cannot_be_opened() {
        let fixture = Fixture::new();
        let db = fixture.open();
        add_folder(&db, "Kept").await;
        let damaged = file_name(BackupKind::Daily, 1);
        std::fs::create_dir_all(fixture.backups()).unwrap();
        std::fs::write(fixture.backups().join(&damaged), b"not a database at all").unwrap();
        let newer = file_name(BackupKind::Daily, 2);
        Connection::open(fixture.backups().join(&newer))
            .unwrap()
            .pragma_update(None, "user_version", 999)
            .unwrap();

        for name in [damaged, newer] {
            let refused = restore(&db, &fixture, &name, NOW).await;
            assert!(matches!(refused, Err(AppError::InvalidInput(_))), "{name}");
        }
        for name in ["mnemo-daily-3.db", "../mnemo.db"] {
            let refused = restore(&db, &fixture, name, NOW).await;
            assert!(matches!(refused, Err(AppError::NotFound(_))), "{name}");
        }
        assert_eq!(fixture.restore_leftovers(), 0);
        assert_eq!(
            list(&fixture.backups()).unwrap().len(),
            2,
            "nothing was backed up either"
        );
    }

    #[tokio::test]
    async fn old_backups_make_room_for_new_ones_and_other_files_stay() {
        let fixture = Fixture::new();
        let db = fixture.open();
        std::fs::create_dir_all(fixture.backups()).unwrap();
        std::fs::write(fixture.backups().join("notes.txt"), b"mine").unwrap();
        for day in 0..7 {
            back_up(&db, &fixture, NOW + day).await;
        }
        let times: Vec<_> = list(&fixture.backups())
            .unwrap()
            .iter()
            .map(|backup| backup.created_ms - NOW)
            .collect();
        assert_eq!(times, [6, 5, 4, 3, 2]);
        assert!(fixture.backups().join("notes.txt").exists());
    }
}
