import { lazyState } from "@/lib/lazyComponent";
import type { OrielRegistry } from "@/registry";

/**
 * Requests the table and the form family when the browser is idle, so a table that arrives in a
 * deferred region, or a page an in app visit opens, finds its chunk already fetched (ADR-0175
 * amendment, 2026-12-10). A family already loaded or in flight is left alone, and a reader who
 * asked the browser to save data pays for nothing the page did not carry. Returns the cancel.
 */
export function fetchFamiliesWhenIdle(resolve: OrielRegistry["resolve"]): () => void {
    if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData === true) {
        return () => undefined;
    }

    const fetchFamilies = () => {
        for (const type of ["table", "form"]) {
            void lazyState(resolve(type))?.load();
        }
    };

    if (typeof requestIdleCallback === "function") {
        const handle = requestIdleCallback(fetchFamilies);

        return () => cancelIdleCallback(handle);
    }

    const timer = setTimeout(fetchFamilies, 1000);

    return () => clearTimeout(timer);
}
