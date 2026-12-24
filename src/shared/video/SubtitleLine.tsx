import type { SubtitleStyle } from "../ipc/bindings";
import { cx } from "../lib/cx";
import { subtitleCss } from "../lib/subtitleStyle";

type SubtitleLineProps = {
    text: string;
    style: SubtitleStyle;
    /** For setting `--subtitle-clearance`, which moves the line up over what covers the bottom of the video. */
    className?: string;
};

/**
 * A subtitle drawn over a video in the user's style. Used by the player and by the preview in Settings, so both look
 * the same. Place it inside a positioned size container (`relative @container`) covering the video.
 */
export function SubtitleLine({ text, style, className }: SubtitleLineProps) {
    const css = subtitleCss(style);
    return (
        <div
            className={cx(
                "pointer-events-none absolute inset-x-0 flex justify-center px-[4%] transition-[bottom] duration-(--duration-base) ease-standard",
                className
            )}
            style={css.box}
        >
            <p className="max-w-full rounded-control text-center whitespace-pre-line" style={css.text}>
                {text}
            </p>
        </div>
    );
}
