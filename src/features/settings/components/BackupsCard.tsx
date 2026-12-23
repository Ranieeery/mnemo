import { DatabaseBackup as DatabaseBackupIcon, RotateCcw } from "lucide-react";
import { useState } from "react";
import type { BackupKind, DatabaseBackup } from "../../../shared/ipc/bindings";
import { errorMessage } from "../../../shared/ipc/client";
import { formatBytes } from "../../../shared/lib/formatBytes";
import { Button, Card, ConfirmDialog, ErrorState, Skeleton } from "../../../shared/ui";
import { useCreateDatabaseBackup, useDatabaseBackups, useRestoreDatabaseBackup } from "../queries";
import { SettingRow } from "./SettingRow";

const madeAtFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

const kindLabels: Record<BackupKind, string> = {
    daily: "Daily",
    migration: "Before an update",
    manual: "Made by you",
    restore: "Before a restore",
};

/** The copies Mnemo keeps of its database, a way to make one now and to go back to one. */
export function BackupsCard() {
    const backups = useDatabaseBackups();
    const create = useCreateDatabaseBackup();
    const restore = useRestoreDatabaseBackup();
    const [chosen, setChosen] = useState<DatabaseBackup | null>(null);
    const [confirmOpen, setConfirmOpen] = useState(false);

    if (backups.isPending) {
        return <Skeleton className="h-40 w-full" />;
    }
    if (backups.isError) {
        return (
            <ErrorState
                title="Could not list the backups"
                message={errorMessage(backups.error)}
                onRetry={() => backups.refetch()}
            />
        );
    }
    return (
        <Card>
            <SettingRow
                title="Backups"
                description="Mnemo copies its database once a day and before an update changes it: folders, progress, tags, history and settings. The latest of each kind are kept. Videos and thumbnails are not included."
            >
                <Button icon={<DatabaseBackupIcon />} loading={create.isPending} onClick={() => create.mutate()}>
                    Back up now
                </Button>
            </SettingRow>
            {backups.data.length === 0 ? (
                <p className="border-t border-border px-5 py-3 text-small text-text-muted">No backups yet</p>
            ) : (
                <ul aria-label="Backups" className="flex flex-col gap-1 border-t border-border px-5 py-3">
                    {backups.data.map((backup) => {
                        const madeAt = madeAtFormat.format(backup.createdMs);
                        return (
                            <li key={backup.name} className="flex items-center justify-between gap-4">
                                <div className="flex min-w-0 flex-wrap gap-x-3 text-small text-text-muted">
                                    <span className="text-text tabular-nums">{madeAt}</span>
                                    <span>{kindLabels[backup.kind]}</span>
                                    <span className="tabular-nums">{formatBytes(backup.sizeBytes)}</span>
                                </div>
                                <Button
                                    size="sm"
                                    variant="ghost"
                                    icon={<RotateCcw />}
                                    aria-label={`Restore the backup of ${madeAt}`}
                                    onClick={() => {
                                        setChosen(backup);
                                        setConfirmOpen(true);
                                    }}
                                >
                                    Restore
                                </Button>
                            </li>
                        );
                    })}
                </ul>
            )}
            <ConfirmDialog
                open={confirmOpen}
                onOpenChange={setConfirmOpen}
                title="Restore this backup?"
                description={
                    chosen &&
                    `Folders, progress, tags, history and settings go back to how they were on ${madeAtFormat.format(chosen.createdMs)}. The library as it is now is backed up first, then Mnemo restarts. Video files are not touched.`
                }
                confirmLabel="Restore and restart"
                tone="danger"
                onConfirm={async () => {
                    if (chosen) {
                        await restore.mutateAsync(chosen.name);
                    }
                }}
            />
        </Card>
    );
}
