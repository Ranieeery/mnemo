use std::path::{Path, PathBuf};

use tauri::State;

use crate::domain::models::{MediaToolsStatus, MediaTracks, ProcessingStatus, SubtitleFile, SubtitleFonts, Video};
use crate::domain::paths::is_within;
use crate::domain::playable_copy::PlayableCopyCheck;
use crate::error::AppResult;
use crate::services::library::ensure_all_in_library;
use crate::services::media::processing::Priority;
use crate::services::{media, subtitles};
use crate::state::AppState;

#[tauri::command]
#[specta::specta]
pub async fn media_tools_status() -> MediaToolsStatus {
    media::tools_status().await
}

/// Brings each folder up to date with the disk (renamed, moved and vanished files), then queues its new videos to be
/// read in the background. Progress and the end of each job arrive as events; `report` asks for the job's summary to
/// be shown. Files still being copied are read by the sync once they settle. A folder already queued (or inside one)
/// adds its new files to that job. Returns the ids of the jobs reading the folders, matching the events of their ends.
/// Fails, queuing nothing, if any folder is outside the library or the comparison fails.
#[tauri::command]
#[specta::specta]
pub async fn process_folders(state: State<'_, AppState>, paths: Vec<String>, report: bool) -> AppResult<Vec<u64>> {
    if paths.is_empty() {
        return Ok(Vec::new());
    }
    let paths: Vec<PathBuf> = paths.into_iter().map(PathBuf::from).collect();
    ensure_all_in_library(&state.db, paths.clone()).await?;
    let new_files = state.sync.reconcile_now(paths.clone()).await?;
    let mut jobs: Vec<u64> = paths
        .into_iter()
        .map(|path| {
            let files = new_files
                .iter()
                .filter(|file| is_within(file, &path))
                .cloned()
                .collect();
            state.processor.enqueue(path, files, Priority::Normal, report)
        })
        .collect();
    jobs.sort_unstable();
    jobs.dedup();
    Ok(jobs)
}

/// Cancels reading the videos of one folder, or of every folder when `null`; running ffmpeg processes are killed.
#[tauri::command]
#[specta::specta]
pub fn cancel_processing(state: State<'_, AppState>, folder: Option<String>) {
    state.processor.cancel(folder.as_deref().map(Path::new));
}

/// What the processing pipeline is doing now, for screens that open while it runs.
#[tauri::command]
#[specta::specta]
pub fn get_processing_status(state: State<'_, AppState>) -> ProcessingStatus {
    state.processor.status()
}

/// Makes the frame at `position_seconds` the video's thumbnail, or restores the automatic one when `null`.
#[tauri::command]
#[specta::specta]
pub async fn set_video_thumbnail(
    state: State<'_, AppState>,
    id: i64,
    position_seconds: Option<f64>,
) -> AppResult<Video> {
    media::cover::set_video_thumbnail(&state.db, &media::Ffmpeg, &state.paths.thumbnails, id, position_seconds).await
}

/// The audio and subtitle streams inside a library video.
#[tauri::command]
#[specta::specta]
pub async fn list_media_tracks(state: State<'_, AppState>, path: String) -> AppResult<MediaTracks> {
    media::tracks::list_tracks(&state.db, &media::Ffmpeg, path).await
}

/// A text subtitle stream of a library video (`index` among its subtitle streams), as ASS when it is ASS/SSA and as
/// WebVTT otherwise. Reads the whole file, so it can take a few seconds on large videos.
#[tauri::command]
#[specta::specta]
pub async fn extract_subtitle(state: State<'_, AppState>, path: String, index: i64) -> AppResult<SubtitleFile> {
    media::tracks::extract_subtitle(&state.db, &media::Ffmpeg, path, index).await
}

/// The fonts attached to a library video, for drawing its styled subtitles. Raw bytes: each font comes after its length,
/// a 32-bit little-endian number.
#[tauri::command]
#[specta::specta]
pub async fn get_subtitle_fonts(state: State<'_, AppState>, path: String) -> AppResult<SubtitleFonts> {
    media::fonts::subtitle_fonts(&state.db, &media::Ffmpeg, path).await
}

/// Whether a library video the player could not open can get a playable copy; fails with the reason when it cannot.
#[tauri::command]
#[specta::specta]
pub async fn check_playable_copy(state: State<'_, AppState>, path: String) -> AppResult<PlayableCopyCheck> {
    state.playable_copies.check(path).await
}

/// The path of a library video's playable copy, made first if needed (seconds to minutes, at disk speed). A new call
/// or `cancel_playable_copy` cancels the copy being made.
#[tauri::command]
#[specta::specta]
pub async fn make_playable_copy(state: State<'_, AppState>, path: String) -> AppResult<String> {
    state.playable_copies.make(path).await
}

#[tauri::command]
#[specta::specta]
pub fn cancel_playable_copy(state: State<'_, AppState>) {
    state.playable_copies.cancel();
}

/// The external subtitle next to a library video, if any.
#[tauri::command]
#[specta::specta]
pub async fn find_subtitle(state: State<'_, AppState>, video_path: String) -> AppResult<Option<SubtitleFile>> {
    subtitles::find_for_video(&state.db, video_path).await
}
