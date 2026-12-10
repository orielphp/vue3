import type { OrielLazyState } from "@/lib/lazyComponent";

/**
 * Starts the families the first response says its tree carries (`<meta name="oriel-families">`,
 * written by core's PreloadFamilies; ADR-0175 amendment, 2026-12-11). Called when the registry
 * first evaluates, before the application boots: the chunk is already downloaded by then (the same
 * response preloads it), and importing it while the application mounts means the page's first
 * render finds it ready, so the content draws in the paint that shows the shell. Without the tag
 * nothing starts and loading stays on demand.
 */
export function startAnnouncedFamilies(families: Record<string, OrielLazyState | undefined>): void {
    if (typeof document === "undefined") {
        return;
    }

    const announced = document.querySelector('meta[name="oriel-families"]')?.getAttribute("content")?.split(" ") ?? [];

    for (const name of announced) {
        void families[name]?.load();
    }
}
