use tauri::State;

use crate::domain::models::{DailyWatchTotal, HistoryCursor, HistoryPage, Video};
use crate::error::AppResult;
use crate::services::{videos, watch};
use crate::state::AppState;

#[tauri::command]
#[specta::specta]
pub async fn get_video(state: State<'_, AppState>, path: String) -> AppResult<Option<Video>> {
    videos::find_by_path(&state.db, path).await
}

#[tauri::command]
#[specta::specta]
pub async fn update_video_details(
    state: State<'_, AppState>,
    id: i64,
    title: String,
    description: String,
) -> AppResult<Video> {
    videos::update_details(&state.db, id, title, description).await
}

/// Stores how much later the subtitles of a video show, in milliseconds (negative: earlier).
#[tauri::command]
#[specta::specta]
pub async fn set_subtitle_delay(state: State<'_, AppState>, id: i64, delay_ms: i64) -> AppResult<Video> {
    videos::set_subtitle_delay(&state.db, id, delay_ms).await
}

#[tauri::command]
#[specta::specta]
pub async fn set_watched(state: State<'_, AppState>, id: i64, watched: bool) -> AppResult<Video> {
    watch::set_watched(&state.db, id, watched).await
}

/// Saves the playback position; `finished` is set when playback reached the end of the video.
#[tauri::command]
#[specta::specta]
pub async fn save_progress(
    state: State<'_, AppState>,
    id: i64,
    position_seconds: f64,
    finished: bool,
) -> AppResult<Video> {
    watch::save_progress(&state.db, id, position_seconds, finished).await
}

/// Marks every video inside a folder as watched or unwatched. Returns how many changed.
#[tauri::command]
#[specta::specta]
pub async fn set_folder_watched(state: State<'_, AppState>, path: String, watched: bool) -> AppResult<i64> {
    watch::set_folder_watched(&state.db, path, watched).await
}

/// A page of the watch history (one entry per video per day), newest first. Pass the previous page's
/// `nextCursor` to get older entries.
#[tauri::command]
#[specta::specta]
pub async fn list_watch_history(
    state: State<'_, AppState>,
    cursor: Option<HistoryCursor>,
    limit: i64,
) -> AppResult<HistoryPage> {
    watch::history_page(&state.db, cursor, limit).await
}

/// Watched time per local day over the last `days` days (today included), oldest first; days without history are
/// left out.
#[tauri::command]
#[specta::specta]
pub async fn get_watch_totals(state: State<'_, AppState>, days: i64) -> AppResult<Vec<DailyWatchTotal>> {
    watch::daily_totals(&state.db, days).await
}

/// Clears the watch status of every video (tags are kept). Returns how many changed.
#[tauri::command]
#[specta::specta]
pub async fn reset_all_watch_status(state: State<'_, AppState>) -> AppResult<i64> {
    watch::reset_all(&state.db).await
}
