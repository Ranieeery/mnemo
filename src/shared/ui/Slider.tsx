import { Slider as Primitive } from "radix-ui";
import { cx } from "../lib/cx";
import { forcedFillClasses, forcedKnobClasses, forcedTrackClasses } from "./forcedColors";

type SliderProps = {
    value: number;
    onValueChange: (value: number) => void;
    /** Called once when the user releases the thumb; use it for expensive work like saving. */
    onValueCommit?: (value: number) => void;
    min?: number;
    max?: number;
    step?: number;
    /** Accessible name of the thumb, e.g. "Volume". */
    label: string;
    /** Human-readable value for screen readers, e.g. "40%". */
    valueText?: string;
    /** `compact` is a thinner track with a smaller thumb, for secondary controls like volume. */
    size?: "regular" | "compact";
    disabled?: boolean;
    /** Values pointed out on the track, e.g. where chapters start. Decoration: say what they mean elsewhere. */
    marks?: readonly number[];
    /** Must set the width (e.g. `w-full`, `w-48`): the slider has no intrinsic size. */
    className?: string;
};

export function Slider({
    value,
    onValueChange,
    onValueCommit,
    min = 0,
    max = 100,
    step = 1,
    label,
    valueText,
    size = "regular",
    disabled = false,
    marks = [],
    className,
}: SliderProps) {
    const compact = size === "compact";
    return (
        <Primitive.Root
            value={[value]}
            onValueChange={([next]) => next !== undefined && onValueChange(next)}
            onValueCommit={([next]) => next !== undefined && onValueCommit?.(next)}
            min={min}
            max={max}
            step={step}
            disabled={disabled}
            className={cx(
                "group/slider relative flex h-5 touch-none select-none items-center data-[disabled]:opacity-40",
                className
            )}
        >
            {/* A regular track thickens under the pointer, like the progress strip of a hovered card. */}
            <Primitive.Track
                className={cx(
                    "relative grow overflow-hidden rounded-full bg-surface-hover",
                    forcedTrackClasses,
                    compact
                        ? "h-0.5"
                        : "h-1 transition-[height] duration-(--duration-fast) ease-standard group-hover/slider:h-1.5"
                )}
            >
                <Primitive.Range className={cx("absolute h-full bg-accent", forcedFillClasses)} />
            </Primitive.Track>
            {marks.map((mark) => (
                // Taller than the track, so it shows over the filled and the empty part alike.
                <span
                    key={mark}
                    aria-hidden
                    className={cx(
                        "pointer-events-none absolute h-2.5 w-0.5 -translate-x-1/2 rounded-full bg-text",
                        forcedKnobClasses
                    )}
                    style={{ left: `${((mark - min) / (max - min)) * 100}%` }}
                />
            ))}
            <Primitive.Thumb
                aria-label={label}
                aria-valuetext={valueText}
                className={cx(
                    "block rounded-full bg-text shadow-raised transition-transform duration-(--duration-fast) ease-standard hover:scale-110",
                    forcedKnobClasses,
                    compact ? "size-3" : "size-3.5"
                )}
            />
        </Primitive.Root>
    );
}
