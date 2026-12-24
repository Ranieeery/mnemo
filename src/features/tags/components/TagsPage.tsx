import { Link } from "@tanstack/react-router";
import { ListFilter, Tags } from "lucide-react";
import { errorMessage } from "../../../shared/ipc/client";
import { useLibraryFolders } from "../../../shared/ipc/queries";
import { folderName } from "../../../shared/lib/folderName";
import { parentPath } from "../../../shared/lib/paths";
import { plural } from "../../../shared/lib/plural";
import { Button, buttonClasses, ChoiceGroup, EmptyState, ErrorState, Skeleton } from "../../../shared/ui";
import {
    matchesStatus,
    STATUS_FILTERS,
    type StatusFilter,
    statusLabels,
    toEntry,
    VideoGrid,
} from "../../../shared/video";
import { useTaggedVideos } from "../queries";
import { TagChoices } from "./TagChoices";

const nameList = new Intl.ListFormat("en", { type: "conjunction" });

const statusOptions = STATUS_FILTERS.map((status) => ({ value: status, label: statusLabels[status] }));

type TagsPageProps = {
    /** The names of the chosen tags. */
    chosen: string[];
    status: StatusFilter;
    onChange: (next: { chosen: string[]; status: StatusFilter }) => void;
};

/** Finds videos by tag: choosing several shows the videos that have all of them. */
export function TagsPage({ chosen, status, onChange }: TagsPageProps) {
    return (
        <div className="flex flex-col gap-6 px-page py-8">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <h1 className="text-display font-semibold text-text">Tags</h1>
                <Link to="/settings" search={{ tab: "tags" }} className={buttonClasses("ghost")}>
                    Manage tags
                </Link>
            </div>
            <TaggedVideos chosen={chosen} status={status} onChange={onChange} />
        </div>
    );
}

function TaggedVideos({ chosen, status, onChange }: TagsPageProps) {
    const tagged = useTaggedVideos(chosen);
    const libraryFolders = useLibraryFolders().data;

    if (tagged.isPending) {
        return (
            <div role="status" aria-label="Loading tags">
                <Skeleton className="h-8 w-full max-w-xl" />
            </div>
        );
    }
    if (tagged.isError) {
        return (
            <ErrorState
                title="Could not load the tags"
                message={errorMessage(tagged.error)}
                onRetry={() => tagged.refetch()}
            />
        );
    }
    const { tags, videos } = tagged.data;
    if (chosen.length === 0 && tags.length === 0) {
        return (
            <EmptyState
                icon={Tags}
                title="No tagged videos yet"
                description="Add tags from a video's details, or tag a whole folder from its menu."
            />
        );
    }

    const entries = videos.map(toEntry);
    const shown = entries.filter((entry) => matchesStatus(entry, status));
    const showAll = () => onChange({ chosen, status: "all" });

    return (
        <>
            <TagChoices tags={tags} chosen={chosen} onChange={(next) => onChange({ chosen: next, status })} />
            {chosen.length === 0 ? (
                <p className="text-body text-text-muted">
                    Choose a tag to see its videos. With more than one, only the videos that have them all are shown.
                </p>
            ) : (
                <>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <p role="status" className="min-w-0 text-body break-words text-text-muted tabular-nums">
                            {status === "all"
                                ? plural(entries.length, "video")
                                : `Showing ${shown.length} of ${plural(entries.length, "video")}`}
                            {/* Naming them all says that every chosen tag counts, not any of them. */}
                            {` tagged ${nameList.format(chosen.map((name) => `“${name}”`))}`}
                        </p>
                        <ChoiceGroup
                            label="Show"
                            value={status}
                            options={statusOptions}
                            onChange={(next) => onChange({ chosen, status: next })}
                        />
                    </div>
                    {entries.length === 0 ? (
                        <EmptyState
                            icon={Tags}
                            title="No videos have these tags"
                            description="Videos in hidden folders are not shown here."
                            action={<Button onClick={() => onChange({ chosen: [], status })}>Clear the tags</Button>}
                        />
                    ) : shown.length === 0 ? (
                        <EmptyState
                            icon={ListFilter}
                            title="No videos match the filter"
                            description="The filter hides the other videos with these tags."
                            action={<Button onClick={showAll}>Show all videos</Button>}
                        />
                    ) : (
                        <VideoGrid
                            entries={shown}
                            detail={(entry) => folderName(parentPath(entry.path), libraryFolders)}
                        />
                    )}
                </>
            )}
        </>
    );
}
