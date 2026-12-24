import { Search, X } from "lucide-react";
import { type KeyboardEvent, type RefObject, useRef } from "react";
import { cx } from "../lib/cx";
import { comboParts } from "../lib/keyboard";
import { inputClasses } from "./Input";
import { Kbd } from "./Kbd";
import { Spinner } from "./Spinner";

type SearchInputProps = {
    value: string;
    onValueChange: (value: string) => void;
    /** Accessible name of the field. */
    label: string;
    placeholder?: string;
    /** Shows a spinner while results load. */
    busy?: boolean;
    /** The key that focuses the field ("Ctrl+K"), shown in it while it is empty and out of focus. */
    shortcut?: string;
    /** For focusing the field from outside. */
    inputRef?: RefObject<HTMLInputElement | null>;
    className?: string;
};

export function SearchInput({
    value,
    onValueChange,
    label,
    placeholder,
    busy = false,
    shortcut,
    inputRef,
    className,
}: SearchInputProps) {
    const ownRef = useRef<HTMLInputElement>(null);
    const fieldRef = inputRef ?? ownRef;

    const clear = () => {
        onValueChange("");
        fieldRef.current?.focus();
    };

    const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
        // Escape clears a non-empty search first; only an empty field lets it bubble (e.g. to close something).
        if (event.key === "Escape" && value) {
            event.stopPropagation();
            clear();
        }
    };

    return (
        <div className={cx("group/search relative flex items-center", className)}>
            <Search className="pointer-events-none absolute left-3 size-4 text-text-subtle" aria-hidden />
            <input
                ref={fieldRef}
                type="search"
                autoComplete="off"
                aria-label={label}
                aria-busy={busy || undefined}
                aria-keyshortcuts={shortcut?.replace("Ctrl", "Control")}
                value={value}
                placeholder={placeholder}
                onChange={(event) => onValueChange(event.target.value)}
                onKeyDown={handleKeyDown}
                className={cx(inputClasses, "pl-9 pr-9 [&::-webkit-search-cancel-button]:hidden")}
            />
            {shortcut && !value && !busy && (
                // Screen readers get it from `aria-keyshortcuts`.
                <span
                    aria-hidden
                    className="pointer-events-none absolute right-2 flex gap-0.5 group-focus-within/search:hidden"
                >
                    {comboParts(shortcut).map((part) => (
                        <Kbd key={part}>{part}</Kbd>
                    ))}
                </span>
            )}
            <div className="absolute right-2 flex items-center">
                {busy ? (
                    <Spinner className="text-text-muted" />
                ) : (
                    value && (
                        <button
                            type="button"
                            aria-label="Clear search"
                            onClick={clear}
                            className="flex size-6 items-center justify-center rounded-badge text-text-muted hover:bg-surface-hover hover:text-text"
                        >
                            <X className="size-4" aria-hidden />
                        </button>
                    )
                )}
            </div>
        </div>
    );
}
