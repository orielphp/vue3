import { getCurrentScope, onScopeDispose, reactive } from "vue";
import { RESPONSIVE_BREAKPOINTS, BREAKPOINT_MIN_WIDTH, type ResponsiveBreakpoint } from "@/lib/breakpoints";

/**
 * Which breakpoints the reader's viewport has reached, as one shared reactive map. Every table on a
 * page reads the same answer, and the media query listeners exist only while a consumer is mounted.
 *
 * Where the browser cannot answer (no `matchMedia`), the viewport is taken to be the widest, so a
 * table draws its full layout rather than guessing a narrow one.
 */
const reachedState = reactive<Record<ResponsiveBreakpoint, boolean>>({ sm: true, md: true, lg: true, xl: true, "2xl": true });

const listeners = new Map<ResponsiveBreakpoint, { list: MediaQueryList; handler: () => void }>();
let consumers = 0;

function canMatchMedia(): boolean {
    return typeof window !== "undefined" && typeof window.matchMedia === "function";
}

function subscribe(): void {
    if (consumers++ > 0 || !canMatchMedia()) {
        return;
    }

    for (const breakpoint of RESPONSIVE_BREAKPOINTS) {
        const list = window.matchMedia(`(min-width: ${BREAKPOINT_MIN_WIDTH[breakpoint]})`);
        const handler = (): void => {
            reachedState[breakpoint] = list.matches;
        };

        reachedState[breakpoint] = list.matches;
        list.addEventListener("change", handler);
        listeners.set(breakpoint, { list, handler });
    }
}

function unsubscribe(): void {
    if (--consumers > 0) {
        return;
    }

    for (const { list, handler } of listeners.values()) {
        list.removeEventListener("change", handler);
    }

    listeners.clear();
}

/**
 * Test seam: the listeners and their count are module state, which a test that mounts
 * without unmounting leaves behind.
 */
export function resetViewport(): void {
    for (const { list, handler } of listeners.values()) {
        list.removeEventListener("change", handler);
    }

    listeners.clear();
    consumers = 0;
}

export interface OrielViewport {
    /** Whether the viewport is at least as wide as the breakpoint, reactively. */
    reached: (breakpoint: ResponsiveBreakpoint) => boolean;
}

export function useViewport(): OrielViewport {
    subscribe();

    if (getCurrentScope() !== undefined) {
        onScopeDispose(unsubscribe);
    } else {
        unsubscribe();
    }

    return { reached: (breakpoint) => reachedState[breakpoint] };
}
