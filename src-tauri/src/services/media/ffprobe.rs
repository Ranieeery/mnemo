use serde::Deserialize;
use serde::de::DeserializeOwned;

use crate::domain::models::{AudioTrack, Chapter, MediaTracks, SubtitleTrack};
use crate::domain::playable_copy::{Codec, ContainerStreams};
use crate::error::{AppError, AppResult};

fn parse_json<T: DeserializeOwned>(json: &[u8]) -> AppResult<T> {
    serde_json::from_slice(json).map_err(|error| AppError::MediaProcessFailed {
        tool: "ffprobe".into(),
        message: format!("unexpected output: {error}"),
    })
}

#[derive(Deserialize)]
struct ProbeOutput {
    #[serde(default)]
    streams: Vec<ProbeStream>,
    format: Option<ProbeFormat>,
}

#[derive(Deserialize)]
struct ProbeStream {
    codec_type: Option<String>,
    codec_name: Option<String>,
    codec_long_name: Option<String>,
    #[serde(default)]
    disposition: Disposition,
}

impl ProbeStream {
    /// A real video stream: cover art embedded in audio files is reported as a single-frame video stream too.
    fn is_video(&self) -> bool {
        self.codec_type.as_deref() == Some("video") && self.disposition.attached_pic == 0
    }
}

#[derive(Default, Deserialize)]
struct ProbeFormat {
    duration: Option<String>,
    format_name: Option<String>,
    format_long_name: Option<String>,
}

/// Extracts the duration from `ffprobe -print_format json -show_format -show_streams` output. Files without a video
/// stream are rejected; a missing or unparsable duration counts as unknown (0).
pub fn parse_duration(json: &[u8]) -> AppResult<f64> {
    let output: ProbeOutput = parse_json(json)?;
    if !output.streams.iter().any(ProbeStream::is_video) {
        return Err(AppError::MediaProcessFailed {
            tool: "ffprobe".into(),
            message: "no video stream found".into(),
        });
    }
    Ok(output
        .format
        .and_then(|format| format.duration)
        .and_then(|duration| duration.parse::<f64>().ok())
        .filter(|duration| duration.is_finite() && *duration > 0.0)
        .unwrap_or(0.0))
}

/// Reads the container and the first video stream from `ffprobe -print_format json -show_format -show_streams`
/// output, with the human-readable names ffprobe gives them.
pub fn parse_container_streams(json: &[u8]) -> AppResult<ContainerStreams> {
    let output: ProbeOutput = parse_json(json)?;
    let format = output.format.unwrap_or_default();
    let container = format
        .format_long_name
        .or(format.format_name)
        .unwrap_or_else(|| "an unknown container".into());
    let video = output.streams.into_iter().find(ProbeStream::is_video).map(|stream| {
        let name = stream.codec_name.unwrap_or_else(|| "unknown".into());
        Codec {
            long_name: stream.codec_long_name.unwrap_or_else(|| name.clone()),
            name,
        }
    });
    Ok(ContainerStreams { container, video })
}

#[derive(Deserialize)]
struct TrackOutput {
    #[serde(default)]
    streams: Vec<TrackStream>,
    #[serde(default)]
    chapters: Vec<ProbeChapter>,
}

#[derive(Deserialize)]
struct ProbeChapter {
    start_time: Option<String>,
    #[serde(default)]
    tags: ChapterTags,
}

#[derive(Default, Deserialize)]
struct ChapterTags {
    title: Option<String>,
}

#[derive(Deserialize)]
struct TrackStream {
    codec_type: Option<String>,
    codec_name: Option<String>,
    channels: Option<i64>,
    #[serde(default)]
    tags: StreamTags,
    #[serde(default)]
    disposition: Disposition,
}

#[derive(Default, Deserialize)]
struct StreamTags {
    language: Option<String>,
    title: Option<String>,
}

#[derive(Default, Deserialize)]
struct Disposition {
    #[serde(default)]
    default: u8,
    #[serde(default)]
    forced: u8,
    #[serde(default)]
    attached_pic: u8,
}

/// Subtitle codecs ffmpeg can turn into WebVTT. Everything else (PGS, VobSub, DVB...) is a picture.
const TEXT_SUBTITLE_CODECS: &[&str] = &["subrip", "srt", "ass", "ssa", "webvtt", "mov_text", "text", "microdvd"];

/// Chapters in time order. Those without a usable start, or repeating one, are left out, and a single chapter is none:
/// it would be the whole video.
fn usable_chapters(found: Vec<ProbeChapter>) -> Vec<Chapter> {
    let mut chapters: Vec<Chapter> = found
        .into_iter()
        .filter_map(|chapter| {
            let start_seconds = chapter.start_time?.parse::<f64>().ok()?;
            (start_seconds.is_finite() && start_seconds >= 0.0).then(|| Chapter {
                start_seconds,
                title: chapter
                    .tags
                    .title
                    .map(|title| title.trim().to_owned())
                    .filter(|title| !title.is_empty()),
            })
        })
        .collect();
    chapters.sort_by(|a, b| a.start_seconds.total_cmp(&b.start_seconds));
    chapters.dedup_by_key(|chapter| chapter.start_seconds);
    if chapters.len() < 2 {
        chapters.clear();
    }
    chapters
}

/// Lists the audio and subtitle streams and the chapters from `ffprobe -print_format json -show_streams
/// -show_chapters` output. Indexes count each kind of stream separately, as ffmpeg's `0:a:N` and `0:s:N` stream
/// specifiers do.
pub fn parse_tracks(json: &[u8]) -> AppResult<MediaTracks> {
    let output: TrackOutput = parse_json(json)?;
    let mut tracks = MediaTracks {
        audio: Vec::new(),
        subtitles: Vec::new(),
        chapters: usable_chapters(output.chapters),
    };
    for stream in output.streams {
        let codec = stream.codec_name.unwrap_or_else(|| "unknown".into());
        let language = stream
            .tags
            .language
            .filter(|language| !language.is_empty() && language != "und");
        let title = stream.tags.title.filter(|title| !title.trim().is_empty());
        match stream.codec_type.as_deref() {
            Some("audio") => tracks.audio.push(AudioTrack {
                index: tracks.audio.len() as i64,
                language,
                title,
                codec,
                channels: stream.channels,
                is_default: stream.disposition.default == 1,
            }),
            Some("subtitle") => tracks.subtitles.push(SubtitleTrack {
                index: tracks.subtitles.len() as i64,
                language,
                title,
                is_text: TEXT_SUBTITLE_CODECS.contains(&codec.as_str()),
                codec,
                is_default: stream.disposition.default == 1,
                is_forced: stream.disposition.forced == 1,
            }),
            _ => {}
        }
    }
    Ok(tracks)
}

/// A font attached to a video.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FontAttachment {
    /// Position among all the streams of the file.
    pub stream_index: i64,
    pub size: u64,
}

#[derive(Deserialize)]
struct AttachmentOutput {
    #[serde(default)]
    streams: Vec<AttachmentStream>,
}

#[derive(Deserialize)]
struct AttachmentStream {
    index: i64,
    codec_type: Option<String>,
    codec_name: Option<String>,
    extradata_size: Option<u64>,
    #[serde(default)]
    tags: AttachmentTags,
}

#[derive(Default, Deserialize)]
struct AttachmentTags {
    filename: Option<String>,
    mimetype: Option<String>,
}

impl AttachmentStream {
    /// ffprobe only knows the usual font types; some files declare theirs as plain data, told apart by the name.
    fn is_font(&self) -> bool {
        const EXTENSIONS: [&str; 5] = ["ttf", "otf", "ttc", "woff", "woff2"];
        let extension = self
            .tags
            .filename
            .as_deref()
            .and_then(|name| name.rsplit_once('.'))
            .map(|(_, extension)| extension.to_ascii_lowercase());
        self.codec_type.as_deref() == Some("attachment")
            && (matches!(self.codec_name.as_deref(), Some("ttf" | "otf"))
                || self
                    .tags
                    .mimetype
                    .as_deref()
                    .is_some_and(|mimetype| mimetype.contains("font"))
                || extension.is_some_and(|extension| EXTENSIONS.contains(&extension.as_str())))
    }
}

/// Lists the attached fonts from `ffprobe -print_format json -show_streams` output.
pub fn parse_font_attachments(json: &[u8]) -> AppResult<Vec<FontAttachment>> {
    let output: AttachmentOutput = parse_json(json)?;
    Ok(output
        .streams
        .into_iter()
        .filter(AttachmentStream::is_font)
        .map(|stream| FontAttachment {
            stream_index: stream.index,
            size: stream.extradata_size.unwrap_or_default(),
        })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_container_and_the_first_real_video_stream() {
        // Trimmed output for an MPEG-TS saved as `.mp4`, with cover art before the video stream.
        let json = br#"{ "streams": [
            { "codec_name": "aac", "codec_long_name": "AAC (Advanced Audio Coding)", "codec_type": "audio" },
            { "codec_name": "mjpeg", "codec_type": "video", "disposition": { "attached_pic": 1 } },
            { "codec_name": "h264", "codec_long_name": "H.264 / AVC", "codec_type": "video" }
        ], "format": { "format_name": "mpegts", "format_long_name": "MPEG-TS (MPEG-2 Transport Stream)" } }"#;
        assert_eq!(
            parse_container_streams(json).unwrap(),
            ContainerStreams {
                container: "MPEG-TS (MPEG-2 Transport Stream)".into(),
                video: Some(Codec {
                    name: "h264".into(),
                    long_name: "H.264 / AVC".into(),
                }),
            }
        );
        let audio_only = parse_container_streams(br#"{ "streams": [{ "codec_type": "audio" }] }"#).unwrap();
        assert_eq!(audio_only.video, None);
        assert_eq!(audio_only.container, "an unknown container");
    }

    /// Trimmed `ffprobe` output of an anime release: two audio tracks, text and image subtitles, a font attachment.
    const MKV_STREAMS: &[u8] = br#"{ "streams": [
        { "index": 0, "codec_name": "hevc", "codec_type": "video", "disposition": { "default": 1, "forced": 0 } },
        { "index": 1, "codec_name": "ac3", "codec_type": "audio", "channels": 6,
          "disposition": { "default": 1, "forced": 0 }, "tags": { "language": "jpn", "title": "Japanese 5.1" } },
        { "index": 2, "codec_name": "aac", "codec_type": "audio", "channels": 2,
          "disposition": { "default": 0, "forced": 0 }, "tags": { "language": "eng" } },
        { "index": 3, "codec_name": "ass", "codec_type": "subtitle",
          "disposition": { "default": 1, "forced": 0 }, "tags": { "language": "eng", "title": "Full" } },
        { "index": 4, "codec_name": "subrip", "codec_type": "subtitle",
          "disposition": { "default": 0, "forced": 1 }, "tags": { "language": "por" } },
        { "index": 5, "codec_name": "hdmv_pgs_subtitle", "codec_type": "subtitle",
          "disposition": { "default": 0, "forced": 0 }, "tags": { "language": "und", "title": " " } },
        { "index": 6, "codec_name": "ttf", "codec_type": "attachment", "tags": { "filename": "font.ttf" } }
    ] }"#;

    #[test]
    fn lists_audio_and_subtitle_tracks_with_their_own_indexes() {
        let tracks = parse_tracks(MKV_STREAMS).unwrap();
        assert_eq!(
            tracks.audio,
            [
                AudioTrack {
                    index: 0,
                    language: Some("jpn".into()),
                    title: Some("Japanese 5.1".into()),
                    codec: "ac3".into(),
                    channels: Some(6),
                    is_default: true,
                },
                AudioTrack {
                    index: 1,
                    language: Some("eng".into()),
                    title: None,
                    codec: "aac".into(),
                    channels: Some(2),
                    is_default: false,
                },
            ]
        );
        let subtitles: Vec<_> = tracks
            .subtitles
            .iter()
            .map(|track| {
                (
                    track.index,
                    track.language.as_deref(),
                    track.title.as_deref(),
                    track.is_default,
                    track.is_forced,
                    track.is_text,
                )
            })
            .collect();
        assert_eq!(
            subtitles,
            [
                (0, Some("eng"), Some("Full"), true, false, true),
                (1, Some("por"), None, false, true, true),
                (2, None, None, false, false, false),
            ]
        );
    }

    #[test]
    fn lists_the_attached_fonts_whatever_type_they_declare() {
        let json = br#"{ "streams": [
            { "index": 0, "codec_name": "h264", "codec_type": "video", "extradata_size": 44 },
            { "index": 3, "codec_name": "ttf", "codec_type": "attachment", "extradata_size": 100,
              "tags": { "filename": "Aero.ttf", "mimetype": "application/x-truetype-font" } },
            { "index": 4, "codec_type": "attachment", "extradata_size": 200,
              "tags": { "filename": "Odd.OTF", "mimetype": "application/octet-stream" } },
            { "index": 5, "codec_type": "attachment", "extradata_size": 300, "tags": { "mimetype": "font/sfnt" } },
            { "index": 6, "codec_type": "attachment", "tags": { "filename": "cover.jpg", "mimetype": "image/jpeg" } }
        ] }"#;
        let fonts: Vec<_> = parse_font_attachments(json)
            .unwrap()
            .into_iter()
            .map(|font| (font.stream_index, font.size))
            .collect();
        assert_eq!(fonts, [(3, 100), (4, 200), (5, 300)]);
        assert!(parse_font_attachments(b"{}").unwrap().is_empty());
    }

    #[test]
    fn lists_the_chapters_in_time_order() {
        let json = br#"{ "streams": [], "chapters": [
            { "id": 2, "start_time": "95.500000", "end_time": "1300.000000", "tags": { "title": " Part A " } },
            { "id": 1, "start_time": "0.000000", "end_time": "95.500000", "tags": { "title": "Opening" } },
            { "id": 3, "start_time": "1300.000000", "end_time": "1400.000000", "tags": { "title": " " } },
            { "id": 4, "start_time": "1300.000000", "end_time": "1300.000000" },
            { "id": 5, "start_time": "N/A" },
            { "id": 6, "start_time": "-3.0" }
        ] }"#;
        let chapters: Vec<_> = parse_tracks(json)
            .unwrap()
            .chapters
            .into_iter()
            .map(|chapter| (chapter.start_seconds, chapter.title))
            .collect();
        assert_eq!(
            chapters,
            [
                (0.0, Some("Opening".into())),
                (95.5, Some("Part A".into())),
                (1300.0, None)
            ]
        );
    }

    #[test]
    fn a_single_chapter_is_the_whole_video() {
        let json = br#"{ "chapters": [{ "start_time": "0.000000", "tags": { "title": "Movie" } }] }"#;
        assert!(parse_tracks(json).unwrap().chapters.is_empty());
    }

    #[test]
    fn tolerates_streams_without_tags_or_dispositions() {
        let tracks =
            parse_tracks(br#"{ "streams": [ { "codec_type": "audio" }, { "codec_type": "video" } ] }"#).unwrap();
        assert_eq!(tracks.audio[0].codec, "unknown");
        assert_eq!(tracks.audio[0].language, None);
        assert!(tracks.subtitles.is_empty());
        assert!(parse_tracks(b"{}").unwrap().audio.is_empty());
        assert!(parse_tracks(b"not json").is_err());
    }

    #[test]
    fn reads_the_duration_of_a_video() {
        let json = br#"{
            "streams": [ { "codec_type": "audio" }, { "codec_type": "video", "width": 1920 } ],
            "format": { "duration": "1425.360000", "bit_rate": "4000000" }
        }"#;
        assert_eq!(parse_duration(json).unwrap(), 1425.36);
    }

    #[test]
    fn unknown_duration_is_zero() {
        let json = br#"{ "streams": [ { "codec_type": "video" } ], "format": { "duration": "N/A" } }"#;
        assert_eq!(parse_duration(json).unwrap(), 0.0);
        assert_eq!(
            parse_duration(br#"{ "streams": [ { "codec_type": "video" } ] }"#).unwrap(),
            0.0
        );
    }

    #[test]
    fn infinite_negative_or_zero_durations_are_unknown() {
        for duration in ["inf", "-inf", "nan", "-12.5", "0"] {
            let json = format!(
                r#"{{ "streams": [ {{ "codec_type": "video" }} ], "format": {{ "duration": "{duration}" }} }}"#
            );
            assert_eq!(parse_duration(json.as_bytes()).unwrap(), 0.0, "{duration}");
        }
    }

    #[test]
    fn rejects_files_without_video_and_invalid_output() {
        assert!(parse_duration(br#"{ "streams": [ { "codec_type": "audio" } ], "format": {} }"#).is_err());
        assert!(parse_duration(b"not json").is_err());
    }

    #[test]
    fn cover_art_is_not_a_video_stream() {
        // Regression (B7): an audio file with embedded cover art was taken for a video.
        let song = br#"{ "streams": [
            { "codec_type": "audio" },
            { "codec_type": "video", "disposition": { "default": 0, "attached_pic": 1 } }
        ], "format": { "duration": "215.4" } }"#;
        assert!(parse_duration(song).is_err());
        let movie_with_cover = br#"{ "streams": [
            { "codec_type": "video", "disposition": { "attached_pic": 0 } },
            { "codec_type": "video", "disposition": { "attached_pic": 1 } }
        ], "format": { "duration": "5400" } }"#;
        assert_eq!(parse_duration(movie_with_cover).unwrap(), 5400.0);
    }
}
