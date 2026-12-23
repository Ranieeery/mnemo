import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { DatabaseBackup } from "../../shared/ipc/bindings";
import { callsOf, commandError, mockCommands } from "../../shared/test/ipc";
import { renderScreen } from "../../shared/test/render";
import { BackupsCard } from "./components/BackupsCard";

function backupFixture(overrides: Partial<DatabaseBackup> = {}): DatabaseBackup {
    const createdMs = overrides.createdMs ?? Date.UTC(2026, 11, 20, 12);
    return { name: `mnemo-daily-${createdMs}.db`, kind: "daily", createdMs, sizeBytes: 2048, ...overrides };
}

const daily = backupFixture();
const beforeUpdate = backupFixture({
    name: "mnemo-migration-1.db",
    kind: "migration",
    createdMs: Date.UTC(2025, 5, 10, 12),
});

describe("BackupsCard", () => {
    it("lists the backups with when and why they were made", async () => {
        mockCommands({ list_database_backups: [daily, beforeUpdate] });
        renderScreen(<BackupsCard />);
        const [first, second] = within(await screen.findByRole("list", { name: "Backups" })).getAllByRole("listitem");
        expect(first).toHaveTextContent(/2026.*Daily.*2\.0 KB/);
        expect(second).toHaveTextContent(/2025.*Before an update/);
    });

    it("makes a backup on request and shows it", async () => {
        const backups: DatabaseBackup[] = [];
        mockCommands({
            list_database_backups: () => [...backups],
            create_database_backup: () => {
                const made = backupFixture({ kind: "manual" });
                backups.push(made);
                return made;
            },
        });
        const { user } = renderScreen(<BackupsCard />);
        expect(await screen.findByText("No backups yet")).toBeInTheDocument();

        await user.click(screen.getByRole("button", { name: "Back up now" }));
        expect(await screen.findByText("Made by you")).toBeInTheDocument();
        expect(await screen.findByText("Library backed up")).toBeInTheDocument();
    });

    it("restores the chosen backup only after confirming", async () => {
        const calls = mockCommands({
            list_database_backups: [daily, beforeUpdate],
            restore_database_backup: null,
        });
        const { user } = renderScreen(<BackupsCard />);
        await user.click(await screen.findByRole("button", { name: /^Restore the backup of .*2025/ }));
        const dialog = await screen.findByRole("alertdialog", { name: "Restore this backup?" });
        expect(dialog).toHaveTextContent(/2025.*is backed up first, then Mnemo restarts/);
        expect(callsOf(calls, "restore_database_backup")).toEqual([]);

        await user.click(within(dialog).getByRole("button", { name: "Restore and restart" }));
        await waitFor(() =>
            expect(callsOf(calls, "restore_database_backup")).toEqual([{ name: "mnemo-migration-1.db" }])
        );
    });

    it("says why a backup cannot be restored and keeps the dialog open", async () => {
        mockCommands({
            list_database_backups: [daily],
            restore_database_backup: () => {
                throw commandError("invalidInput", "this backup is damaged and can't be restored");
            },
        });
        const { user } = renderScreen(<BackupsCard />);
        await user.click(await screen.findByRole("button", { name: /^Restore the backup of/ }));
        await user.click(await screen.findByRole("button", { name: "Restore and restart" }));
        expect(await screen.findByText("this backup is damaged and can't be restored")).toBeInTheDocument();
        expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    });
});
