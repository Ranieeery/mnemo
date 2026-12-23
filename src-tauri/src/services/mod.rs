//! Business rules. Services orchestrate repositories, the file system and external tools; commands only adapt them
//! to IPC.

pub mod asset_scope;
pub mod backup;
pub mod database_backups;
pub mod folder_order;
pub mod hidden;
pub mod library;
pub mod library_groups;
pub mod maintenance;
pub mod media;
pub mod relocation;
pub mod scanner;
pub mod search;
pub mod subtitles;
pub mod sync;
pub mod system;
pub mod tags;
pub mod updates;
pub mod videos;
pub mod watch;
pub mod window;

/// Unix time in milliseconds, as the app stores times.
pub fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .ok()
        .and_then(|elapsed| i64::try_from(elapsed.as_millis()).ok())
        .unwrap_or_default()
}
