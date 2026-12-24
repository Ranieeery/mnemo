//! The fonts attached to a video, which its styled subtitles are drawn with.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

use super::TrackToolkit;
use super::ffprobe::FontAttachment;
use crate::db::Db;
use crate::domain::models::SubtitleFonts;
use crate::error::{AppError, AppResult};
use crate::services::library::library_file;

/// Fonts are held in memory while the video plays. Real releases bring a few dozen, up to some tens of megabytes; these
/// limits only stop a broken or hostile file. Text in a font left out is drawn with the fallback one.
const MAX_FONTS: usize = 200;
const MAX_FONTS_BYTES: u64 = 192 * 1024 * 1024;

/// The fonts attached to a library video, in file order.
pub async fn subtitle_fonts<T: TrackToolkit>(db: &Db, toolkit: &T, path: String) -> AppResult<SubtitleFonts> {
    let file = library_file(db, path).await?;
    let attached = toolkit.font_attachments(&file).await?;
    let indexes = within_limits(&attached);
    if indexes.len() < attached.len() {
        tracing::warn!(
            video = %file.display(),
            left_out = attached.len() - indexes.len(),
            "the video has too many fonts to load"
        );
    }
    if indexes.is_empty() {
        return Ok(SubtitleFonts(Vec::new()));
    }
    let scratch = ScratchDir::create()?;
    toolkit.extract_attachments(&file, &indexes, &scratch.0).await?;
    tokio::task::spawn_blocking(move || {
        let fonts = indexes.iter().map(|index| {
            let font = scratch.0.join(index.to_string());
            std::fs::read(&font).map_err(|error| AppError::io(font, error))
        });
        fonts.collect::<AppResult<_>>().map(SubtitleFonts)
    })
    .await?
}

/// The stream indexes of the fonts that fit, in file order.
fn within_limits(attached: &[FontAttachment]) -> Vec<i64> {
    let mut total: u64 = 0;
    attached
        .iter()
        .filter(|font| {
            let fits = total.saturating_add(font.size) <= MAX_FONTS_BYTES;
            if fits {
                total += font.size;
            }
            fits
        })
        .map(|font| font.stream_index)
        .take(MAX_FONTS)
        .collect()
}

/// A folder in the system's temporary one, deleted with everything in it when dropped.
struct ScratchDir(PathBuf);

impl ScratchDir {
    fn create() -> AppResult<Self> {
        static SEQUENCE: AtomicU64 = AtomicU64::new(0);
        let name = format!(
            "mnemo-fonts-{}-{}",
            std::process::id(),
            SEQUENCE.fetch_add(1, Ordering::Relaxed)
        );
        let dir = std::env::temp_dir().join(name);
        std::fs::create_dir_all(&dir).map_err(|error| AppError::io(&dir, error))?;
        Ok(Self(dir))
    }
}

impl Drop for ScratchDir {
    fn drop(&mut self) {
        if let Err(error) = std::fs::remove_dir_all(Path::new(&self.0)) {
            tracing::warn!(dir = %self.0.display(), %error, "could not delete the extracted fonts");
        }
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Mutex;

    use super::*;
    use crate::domain::models::{MediaTracks, SubtitleFormat};
    use crate::services::library::add_folder;
    use crate::services::scanner::tests::tree;

    fn font(stream_index: i64, size: u64) -> FontAttachment {
        FontAttachment { stream_index, size }
    }

    /// Writes each attachment as its own index. Remembers where it was told to write.
    struct FakeToolkit {
        attached: Vec<FontAttachment>,
        extraction_fails: bool,
        dirs: Mutex<Vec<PathBuf>>,
    }

    impl FakeToolkit {
        fn with(attached: Vec<FontAttachment>) -> Self {
            Self {
                attached,
                extraction_fails: false,
                dirs: Mutex::default(),
            }
        }
    }

    impl TrackToolkit for FakeToolkit {
        async fn tracks(&self, _video: &Path) -> AppResult<MediaTracks> {
            unreachable!("fonts do not need the tracks")
        }

        async fn font_attachments(&self, _video: &Path) -> AppResult<Vec<FontAttachment>> {
            Ok(self.attached.clone())
        }

        async fn extract_attachments(&self, _video: &Path, stream_indexes: &[i64], dir: &Path) -> AppResult<()> {
            self.dirs.lock().unwrap().push(dir.to_path_buf());
            for index in stream_indexes {
                std::fs::write(dir.join(index.to_string()), [*index as u8]).unwrap();
            }
            if self.extraction_fails {
                return Err(AppError::Timeout("ffmpeg".into()));
            }
            Ok(())
        }

        async fn extract_subtitle(&self, _video: &Path, _index: i64, _format: SubtitleFormat) -> AppResult<String> {
            unreachable!("fonts do not need the subtitles")
        }
    }

    async fn library() -> (Db, tempfile::TempDir, String) {
        let dir = tree(&["Show/Ep 1.mkv"]);
        let db = Db::open_in_memory().unwrap();
        add_folder(&db, dir.path().join("Show").to_string_lossy().into_owned())
            .await
            .unwrap();
        let video = dir.path().join("Show").join("Ep 1.mkv").to_string_lossy().into_owned();
        (db, dir, video)
    }

    #[tokio::test]
    async fn reads_the_fonts_in_order_and_leaves_no_files_behind() {
        let (db, _dir, video) = library().await;
        let toolkit = FakeToolkit::with(vec![font(5, 1), font(3, 1), font(12, 1)]);
        let fonts = subtitle_fonts(&db, &toolkit, video.clone()).await.unwrap();
        assert_eq!(fonts, SubtitleFonts(vec![vec![5], vec![3], vec![12]]));

        let failing = FakeToolkit {
            extraction_fails: true,
            ..FakeToolkit::with(vec![font(3, 1)])
        };
        assert!(subtitle_fonts(&db, &failing, video).await.is_err());
        let used: Vec<_> = [&toolkit, &failing]
            .iter()
            .flat_map(|toolkit| toolkit.dirs.lock().unwrap().clone())
            .collect();
        assert_eq!(used.len(), 2);
        assert_ne!(used[0], used[1]);
        assert!(used.iter().all(|dir| !dir.exists()));
    }

    #[tokio::test]
    async fn a_video_without_fonts_runs_no_extraction() {
        let (db, _dir, video) = library().await;
        let toolkit = FakeToolkit::with(Vec::new());
        assert_eq!(
            subtitle_fonts(&db, &toolkit, video).await.unwrap(),
            SubtitleFonts(Vec::new())
        );
        assert!(toolkit.dirs.lock().unwrap().is_empty());
    }

    #[tokio::test]
    async fn only_reads_files_inside_the_library() {
        let (db, _dir, _video) = library().await;
        let elsewhere = tree(&["other.mkv"]);
        let outside = elsewhere.path().join("other.mkv").to_string_lossy().into_owned();
        let toolkit = FakeToolkit::with(vec![font(3, 1)]);
        assert!(matches!(
            subtitle_fonts(&db, &toolkit, outside).await,
            Err(AppError::InvalidInput(_))
        ));
        assert!(toolkit.dirs.lock().unwrap().is_empty());
    }

    #[test]
    fn fonts_past_the_limits_are_left_out() {
        // One too large on its own does not keep out the ones after it.
        let sizes = [font(1, 10), font(2, MAX_FONTS_BYTES), font(3, 20), font(4, u64::MAX)];
        assert_eq!(within_limits(&sizes), [1, 3]);
        let many: Vec<_> = (0..300).map(|index| font(index, 1)).collect();
        assert_eq!(within_limits(&many).len(), MAX_FONTS);
    }
}
