import type { Chapter } from "../../../shared/ipc/bindings";
import { chapterJump, chapterTitle } from "../lib/chapters";
import type { PlayerCommand } from "../lib/shortcuts";
import { formatSubtitleDelay } from "../lib/subtitleDelay";
import { playerPreferences, usePlayerStore } from "../store";
import type { useMiniPlayer } from "./useMiniPlayer";
import type { usePlayback } from "./usePlayback";
import { usePlayerShortcuts } from "./usePlayerShortcuts";
import type { useFullscreen } from "./useStageUi";
import type { SubtitleDelay } from "./useSubtitleDelay";
import type { SubtitlesState } from "./useSubtitles";

type PlayerCommandTargets = {
    playback: ReturnType<typeof usePlayback>;
    subtitles: SubtitlesState;
    subtitleDelay: SubtitleDelay;
    chapters: readonly Chapter[];
    fullscreen: ReturnType<typeof useFullscreen>;
    miniPlayer: ReturnType<typeof useMiniPlayer>;
    /** Shows the controls, as moving the pointer does. */
    reveal: () => void;
    /** Says over the video, and to screen readers, what a key did. */
    show: (label: string) => void;
    onClose: () => void;
};

/** Carries out the player's keyboard shortcuts. */
export function usePlayerCommands({
    playback,
    subtitles,
    subtitleDelay,
    chapters,
    fullscreen,
    miniPlayer,
    reveal,
    show,
    onClose,
}: PlayerCommandTargets) {
    const runCommand = (command: PlayerCommand) => {
        reveal();
        switch (command.type) {
            case "togglePlay":
                playback.togglePlay();
                return show(playback.playing ? "Paused" : "Playing");
            case "seek":
                playback.seekBy(command.by);
                return show(command.by > 0 ? `+${command.by}s` : `−${-command.by}s`);
            case "volume":
                playerPreferences.changeVolume(command.by);
                return show(`Volume ${Math.round(usePlayerStore.getState().volume * 100)}%`);
            case "speed":
                playerPreferences.changeSpeed(command.by);
                return show(`${usePlayerStore.getState().speed}×`);
            case "resetSpeed":
                playerPreferences.setSpeed(1);
                return show("1×");
            case "mute":
                playerPreferences.toggleMute();
                return show(usePlayerStore.getState().muted ? "Muted" : "Sound on");
            case "subtitles":
                if (!subtitles.available) {
                    return show("No subtitles for this video");
                }
                playerPreferences.toggleSubtitles();
                return show(usePlayerStore.getState().subtitlesEnabled ? "Subtitles on" : "Subtitles off");
            case "subtitleDelay":
                if (!subtitles.available) {
                    return show("No subtitles for this video");
                }
                return show(`Subtitle delay ${formatSubtitleDelay(subtitleDelay.change(command.by))}`);
            case "chapter": {
                if (chapters.length === 0) {
                    return show("No chapters in this video");
                }
                const index = chapterJump(chapters, playback.currentTime, command.direction);
                const chapter = chapters[index];
                if (!chapter) {
                    return show(command.direction === 1 ? "No next chapter" : "No previous chapter");
                }
                playback.seekTo(chapter.startSeconds);
                return show(chapterTitle(chapters, index));
            }
            case "fullscreen":
                if (miniPlayer.mini) {
                    // Over a window still in the mini player, full screen would leave both half applied.
                    return void miniPlayer.exit().then((exited) => exited && fullscreen.toggle());
                }
                return fullscreen.toggle();
            case "theater":
                playerPreferences.toggleTheater();
                // The mini player shows no page layout: say what it will be once it ends.
                if (miniPlayer.mini) {
                    show(usePlayerStore.getState().theater ? "Theater mode on" : "Theater mode off");
                }
                return;
            case "miniPlayer":
                if (!miniPlayer.available) {
                    return show("The mini player isn't supported on this system");
                }
                return void miniPlayer.toggle();
            case "close":
                // Esc steps out one level at a time: full screen, then the mini player, then the player.
                if (document.fullscreenElement) {
                    return void document.exitFullscreen();
                }
                if (miniPlayer.mini) {
                    return void miniPlayer.exit();
                }
                return onClose();
        }
    };
    usePlayerShortcuts(runCommand);
}
