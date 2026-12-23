import { Check } from "lucide-react";
import type { TagWithUsage } from "../../../shared/ipc/bindings";
import { cx } from "../../../shared/lib/cx";
import { plural } from "../../../shared/lib/plural";

type TagChoicesProps = {
    /** The tags to choose from, with how many of the current videos have each. */
    tags: readonly TagWithUsage[];
    chosen: readonly string[];
    onChange: (chosen: string[]) => void;
};

/**
 * Tags as toggles, always by name: a chosen one stays where it was, so the focus does too. A chosen tag no video has
 * any more is kept first, to be turned off.
 */
export function TagChoices({ tags, chosen, onChange }: TagChoicesProps) {
    const unused = chosen.filter((name) => !tags.some((tag) => tag.name === name));
    const choices = [...unused.map((name) => ({ name, videoCount: 0 })), ...tags];

    return (
        <ul aria-label="Tags" className="flex flex-wrap gap-1.5">
            {choices.map(({ name, videoCount }) => {
                const pressed = chosen.includes(name);
                return (
                    <li key={name} className="max-w-full">
                        <button
                            type="button"
                            aria-pressed={pressed}
                            aria-label={`${name}, ${plural(videoCount, "video")}`}
                            onClick={() =>
                                onChange(pressed ? chosen.filter((other) => other !== name) : [...chosen, name])
                            }
                            className={cx(
                                // The transparent edge shows in Windows high contrast mode, where the check mark tells
                                // the chosen ones apart.
                                "flex min-h-7 max-w-full items-center gap-1.5 rounded-full border border-transparent px-3 py-0.5 text-left text-small",
                                "transition-colors duration-(--duration-fast) ease-standard",
                                pressed
                                    ? "bg-accent text-accent-foreground hover:bg-accent-hover"
                                    : "bg-surface-raised text-text hover:bg-surface-hover"
                            )}
                        >
                            {pressed && <Check className="size-3.5 shrink-0" aria-hidden />}
                            <span className="min-w-0 break-words">{name}</span>
                            <span className={cx("tabular-nums", !pressed && "text-text-muted")}>{videoCount}</span>
                        </button>
                    </li>
                );
            })}
        </ul>
    );
}
