import { useNavigate } from "@tanstack/react-router";
import { ExternalLink, Palette, RotateCcw, StepBack, StepForward, Subtitles } from "lucide-react";
import { SUBTITLE_DELAY_STEP_MS } from "../../../shared/ipc/bindings";
import { useKeyboardShortcuts, useSaveSubtitleStyle, useSubtitleStyle } from "../../../shared/ipc/queries";
import { cx } from "../../../shared/lib/cx";
import { shortcutHint } from "../../../shared/lib/keyboard";
import { STYLED_SUBTITLE_OPTIONS } from "../../../shared/lib/subtitleStyle";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
    IconButton,
    Spinner,
} from "../../../shared/ui";
import { openInDefaultPlayer } from "../../../shared/video";
import type { SubtitleDelay } from "../hooks/useSubtitleDelay";
import type { SubtitlesState } from "../hooks/useSubtitles";
import { formatSubtitleDelay } from "../lib/subtitleDelay";
import { sourceFromKey, sourceKey, subtitleTrackLabel } from "../lib/tracks";

type SubtitlesMenuProps = {
    path: string;
    subtitles: SubtitlesState;
    delay: SubtitleDelay;
    enabled: boolean;
};

/** Chooses the subtitles shown (off, the file next to the video, or a track inside it) and moves them in time. */
export function SubtitlesMenu({ path, subtitles, delay, enabled }: SubtitlesMenuProps) {
    const { tracks, tracksStatus, hasFile, active, extracting, available } = subtitles;
    const hasImageTracks = tracks?.some((track) => !track.isText) ?? false;
    const shortcuts = useKeyboardShortcuts();
    const navigate = useNavigate();
    const style = useSubtitleStyle();
    const saveStyle = useSaveSubtitleStyle();

    if (!available && tracksStatus !== "loading" && !hasImageTracks) {
        return <IconButton label="No subtitles for this video" icon={<Subtitles />} variant="overlay" disabled />;
    }

    const shown = enabled && active !== null;
    // The menu stays open, to move the subtitles until they match.
    const move = (event: Event, byMs: number) => {
        event.preventDefault();
        delay.change(byMs);
    };
    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <IconButton
                    label="Subtitles"
                    shortcut={shortcutHint(shortcuts.subtitles)}
                    icon={extracting !== null ? <Spinner /> : <Subtitles />}
                    variant="overlay"
                    aria-busy={extracting !== null || undefined}
                    className={cx(shown && "bg-surface-hover/60")}
                />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" side="top" className="max-w-80">
                <DropdownMenuLabel>Subtitles</DropdownMenuLabel>
                <DropdownMenuRadioGroup
                    value={shown ? sourceKey(active) : "off"}
                    onValueChange={(key) => subtitles.choose(sourceFromKey(key))}
                >
                    <DropdownMenuRadioItem value="off">Off</DropdownMenuRadioItem>
                    {hasFile && <DropdownMenuRadioItem value="file">Subtitle file</DropdownMenuRadioItem>}
                    {tracks?.map((track) => (
                        <DropdownMenuRadioItem
                            key={track.index}
                            value={sourceKey({ kind: "embedded", index: track.index })}
                            disabled={!track.isText}
                            className="h-auto min-h-8 py-1.5"
                        >
                            <span className="flex min-w-0 flex-col">
                                <span className="truncate">{subtitleTrackLabel(track)}</span>
                                {!track.isText && (
                                    <span className="text-caption text-text-subtle">
                                        Image subtitles can't be shown here
                                    </span>
                                )}
                            </span>
                            {extracting === track.index && <Spinner className="ml-auto" label="Loading subtitles" />}
                        </DropdownMenuRadioItem>
                    ))}
                </DropdownMenuRadioGroup>
                {tracksStatus === "loading" && (
                    <DropdownMenuItem disabled icon={<Spinner />}>
                        Looking for subtitles in the file…
                    </DropdownMenuItem>
                )}
                {tracksStatus === "error" && (
                    <DropdownMenuItem disabled>Could not read the subtitles inside the file</DropdownMenuItem>
                )}
                {available && (
                    <>
                        <DropdownMenuSeparator />
                        <DropdownMenuLabel>
                            <span aria-live="polite">Delay: {formatSubtitleDelay(delay.delayMs)}</span>
                        </DropdownMenuLabel>
                        <DropdownMenuItem
                            icon={<StepBack />}
                            shortcut={shortcutHint(shortcuts.subtitlesEarlier)}
                            onSelect={(event) => move(event, -SUBTITLE_DELAY_STEP_MS)}
                        >
                            Show earlier
                        </DropdownMenuItem>
                        <DropdownMenuItem
                            icon={<StepForward />}
                            shortcut={shortcutHint(shortcuts.subtitlesLater)}
                            onSelect={(event) => move(event, SUBTITLE_DELAY_STEP_MS)}
                        >
                            Show later
                        </DropdownMenuItem>
                        <DropdownMenuItem
                            icon={<RotateCcw />}
                            disabled={delay.delayMs === 0}
                            onSelect={() => delay.reset()}
                        >
                            Reset delay
                        </DropdownMenuItem>
                    </>
                )}
                {subtitles.ass !== null && (
                    <>
                        <DropdownMenuSeparator />
                        <DropdownMenuLabel>Styling</DropdownMenuLabel>
                        <DropdownMenuRadioGroup value={style.styled}>
                            {STYLED_SUBTITLE_OPTIONS.map(({ value, label }) => (
                                <DropdownMenuRadioItem
                                    key={value}
                                    value={value}
                                    onSelect={() => saveStyle.mutate({ ...style, styled: value })}
                                >
                                    {label}
                                </DropdownMenuRadioItem>
                            ))}
                        </DropdownMenuRadioGroup>
                    </>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem
                    icon={<Palette />}
                    onSelect={() => void navigate({ to: "/settings", search: { tab: "playback" } })}
                >
                    Subtitle style…
                </DropdownMenuItem>
                {hasImageTracks && (
                    <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem icon={<ExternalLink />} onSelect={() => openInDefaultPlayer(path)}>
                            Open in default player
                        </DropdownMenuItem>
                    </>
                )}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
