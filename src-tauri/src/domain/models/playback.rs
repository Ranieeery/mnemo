//! Subtitles, media tracks and the player preferences.

use serde::{Deserialize, Serialize};
use specta::datatype::DataType;
use specta::{Type, Types};
use specta_typescript::{Number, define};
use tauri::ipc::{InvokeResponseBody, IpcResponse};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum SubtitleFormat {
    Srt,
    Vtt,
    Sub,
    Ass,
}

impl SubtitleFormat {
    /// Every format, in the order subtitles are looked up next to a video.
    pub const ALL: [Self; 4] = [Self::Srt, Self::Vtt, Self::Sub, Self::Ass];

    /// File extension (lowercase, without the dot).
    pub fn extension(self) -> &'static str {
        match self {
            Self::Srt => "srt",
            Self::Vtt => "vtt",
            Self::Sub => "sub",
            Self::Ass => "ass",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SubtitleFile {
    pub format: SubtitleFormat,
    pub content: String,
}

/// The fonts attached to a video, sent as raw bytes (they can be tens of megabytes): each one after its length, a
/// 32-bit little-endian number.
#[derive(Debug, PartialEq, Eq)]
pub struct SubtitleFonts(pub Vec<Vec<u8>>);

impl IpcResponse for SubtitleFonts {
    fn body(self) -> tauri::Result<InvokeResponseBody> {
        let mut bytes = Vec::with_capacity(self.0.iter().map(|font| font.len() + 4).sum());
        for font in self.0 {
            let length = u32::try_from(font.len()).map_err(std::io::Error::other)?;
            bytes.extend(length.to_le_bytes());
            bytes.extend(font);
        }
        Ok(InvokeResponseBody::Raw(bytes))
    }
}

impl Type for SubtitleFonts {
    fn definition(_: &mut Types) -> DataType {
        DataType::Reference(define("ArrayBuffer"))
    }
}

/// The audio and subtitle streams inside a video file, in file order, and its chapters.
#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct MediaTracks {
    pub audio: Vec<AudioTrack>,
    pub subtitles: Vec<SubtitleTrack>,
    /// In time order; empty when the file has none or just one, which would be the whole video.
    pub chapters: Vec<Chapter>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct Chapter {
    #[specta(type = Number)]
    pub start_seconds: f64,
    pub title: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AudioTrack {
    /// Position among the file's audio streams (ffmpeg's `0:a:<index>`).
    pub index: i64,
    /// ISO 639 code from the file, when it has one other than "undetermined".
    pub language: Option<String>,
    pub title: Option<String>,
    pub codec: String,
    pub channels: Option<i64>,
    pub is_default: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SubtitleTrack {
    /// Position among the file's subtitle streams (ffmpeg's `0:s:<index>`).
    pub index: i64,
    pub language: Option<String>,
    pub title: Option<String>,
    pub codec: String,
    pub is_default: bool,
    pub is_forced: bool,
    /// Text subtitles can be extracted and shown; image ones (PGS, VobSub, DVB) cannot without OCR.
    pub is_text: bool,
}

/// How the built-in player was left: kept between sessions and used for every video. Fields missing from a stored
/// value take their default (see `db::settings::Player`), so fields can be added later without a migration.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct PlayerPreferences {
    /// From 0 (silent) to 1 (full).
    #[specta(type = Number)]
    pub volume: f64,
    pub muted: bool,
    #[specta(type = Number)]
    pub speed: f64,
    pub subtitles_enabled: bool,
    pub theater: bool,
    /// Width of the "Up next" column in pixels, set by dragging its edge; `None` lets it follow the window.
    pub up_next_width: Option<i64>,
}

impl Default for PlayerPreferences {
    fn default() -> Self {
        Self {
            volume: 1.0,
            muted: false,
            speed: 1.0,
            subtitles_enabled: true,
            theater: false,
            up_next_width: None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fonts_are_packed_each_after_its_length() {
        let InvokeResponseBody::Raw(bytes) = SubtitleFonts(vec![vec![7, 8, 9], Vec::new(), vec![1]]).body().unwrap()
        else {
            panic!("fonts were sent as JSON");
        };
        assert_eq!(bytes, [3, 0, 0, 0, 7, 8, 9, 0, 0, 0, 0, 1, 0, 0, 0, 1]);
    }
}
