import { lazyState } from "@/lib/lazyComponent";
import type { OrielRegistry } from "@/registry";

/**
 * Requests the table and the form family when the browser is idle after the page's first paint, so
 * a table that arrives in a deferred region, or a page an in app visit opens, finds its chunk
 * already fetched (ADR-0175 amendment, 2026-12-10). A family already loaded or in flight is left alone, and a reader who
 * asked the browser to save data pays for nothing the page did not carry. A family whose load failed
 * is left to the next tree that needs it, so a chunk that never arrives costs one request. Returns
 * the cancel.
 */
export function fetchFamiliesWhenIdle(resolve: OrielRegistry["resolve"]): () => void {
    const saveData = typeof navigator !== "undefined" && (navigator as { connection?: { saveData?: boolean } }).connection?.saveData === true;

    if (saveData || typeof window === "undefined") {
        return () => undefined;
    }

    const fetchFamilies = () => {
        for (const type of ["table", "form"]) {
            const state = lazyState(resolve(type));

            if (state?.failed.value !== true) {
                void state?.load();
            }
        }
    };

    // Idle time can come before the frame that paints the page: a callback asked for in one frame
    // runs before that frame's paint, so the idle request waits for the second.
    let cancel: () => void = () => undefined;
    let frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
            if (typeof requestIdleCallback === "function") {
                const handle = requestIdleCallback(fetchFamilies);

                cancel = () => cancelIdleCallback(handle);
            } else {
                const timer = setTimeout(fetchFamilies, 1000);

                cancel = () => clearTimeout(timer);
            }
        });
    });

    return () => {
        cancelAnimationFrame(frame);
        cancel();
    };
}
