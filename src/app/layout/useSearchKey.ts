import { type RefObject, useEffect, useRef } from "react";
import { flushSync } from "react-dom";
import { FOCUS_SEARCH_KEY } from "../../shared/ipc/bindings";
import { comboFromEvent, isOverlayOpen } from "../../shared/lib/keyboard";
import type { SidebarDrawer } from "./useSidebarDrawer";

/**
 * `Ctrl+K` goes to the search field, also while typing elsewhere, with its text selected to be replaced. Not over a
 * dialog or menu. The sidebar's drawer closes first: the field under it is out of reach (`inert`).
 */
export function useSearchKey(searchRef: RefObject<HTMLInputElement | null>, drawer: SidebarDrawer) {
    const latestDrawer = useRef(drawer);
    latestDrawer.current = drawer;

    useEffect(() => {
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.defaultPrevented || comboFromEvent(event) !== FOCUS_SEARCH_KEY || isOverlayOpen()) {
                return;
            }
            event.preventDefault();
            if (latestDrawer.current.open) {
                flushSync(() => latestDrawer.current.setOpen(false));
            }
            searchRef.current?.focus();
            searchRef.current?.select();
        };
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [searchRef]);
}
