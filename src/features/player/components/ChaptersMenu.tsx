import { TableOfContents } from "lucide-react";
import type { Chapter } from "../../../shared/ipc/bindings";
import { formatDuration } from "../../../shared/lib/formatDuration";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuLabel,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuTrigger,
    IconButton,
} from "../../../shared/ui";
import { chapterIndexAt, chapterTitle } from "../lib/chapters";

type ChaptersMenuProps = {
    chapters: readonly Chapter[];
    currentTime: number;
    onSeek: (seconds: number) => void;
};

/** Jumps to a chapter of the file, with the one playing marked. Nothing for files without chapters. */
export function ChaptersMenu({ chapters, currentTime, onSeek }: ChaptersMenuProps) {
    if (chapters.length === 0) {
        return null;
    }
    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <IconButton label="Chapters" icon={<TableOfContents />} variant="overlay" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" side="top" className="w-80">
                <DropdownMenuLabel>Chapters</DropdownMenuLabel>
                {/* Long files have dozens: the list scrolls, following the arrow keys. */}
                <div className="max-h-64 overflow-y-auto">
                    <DropdownMenuRadioGroup
                        value={String(chapterIndexAt(chapters, currentTime))}
                        onValueChange={(value) => onSeek(chapters[Number(value)]?.startSeconds ?? 0)}
                    >
                        {chapters.map((chapter, index) => (
                            <DropdownMenuRadioItem
                                key={chapter.startSeconds}
                                value={String(index)}
                                className="h-auto min-h-8 py-1.5"
                            >
                                <span className="min-w-0 flex-1 break-words">{chapterTitle(chapters, index)}</span>
                                <span className="shrink-0 text-caption text-text-muted tabular-nums">
                                    {formatDuration(chapter.startSeconds)}
                                </span>
                            </DropdownMenuRadioItem>
                        ))}
                    </DropdownMenuRadioGroup>
                </div>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
