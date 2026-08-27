import { computed, type ComputedRef, ref, type Ref, watch } from "vue";
import { postRecordReorder } from "@/lib/recordReorder";
import { pushInlineBag } from "@/lib/inlineBag";
import type { TableTr } from "@/lib/tableTranslations";

/**
 * Record reordering (ADR-0055 D4/D5/D6), the client half.
 *
 * THREE INPUT PATHS, ONE MOVE. The pointer drag, the keyboard grab-and-move, and
 * the move up / move down buttons all end at `moveWithin()`, so there is exactly
 * one definition of what a move means and the three cannot drift. That is not
 * tidiness: the buttons exist because WCAG 2.2 SC 2.5.7 asks for a single-pointer
 * path with no dragging, and a second implementation of "one step up" would be a
 * second thing to get wrong on the surface a reader depends on most.
 *
 * The keyboard model (space or enter to lift, arrows to move, space or enter to
 * drop, escape to cancel) is DE FACTO CONVENTION rather than a standard, and the
 * distinction is recorded rather than glossed. The WAI-ARIA APG has no
 * drag-and-drop or reordering pattern at all, and `aria-grabbed` /
 * `aria-dropeffect` were deprecated in ARIA 1.1 having never been implemented by
 * any assistive technology. What the model matches is the convergent practice of
 * dnd-kit, react-beautiful-dnd and GitHub Primer, and, closer to home, the
 * ADR-0025 keyboard reorder this renderer already ships for COLUMNS.
 *
 * Optimistic with rollback, and ticketed, exactly as the ADR-0033 cell edit is:
 * the rows move the instant the reader acts, a non-navigating request goes out,
 * and a failure puts the order back where it was while a toast says why. Two fast
 * moves settle on the second, never on whichever response happened to land last.
 */

export interface RecordReorderEndpoint {
    url: string;
    method?: string;
    /** True when the reader has the mode switched on (the wire's `active`). */
    active?: boolean;
    /**
     * The mode toggle's icon per state, from `reorderRecordsTriggerAction()`
     * (ADR-0071 D2). Absent unless an author replaced one: the toolbar draws
     * v5's own default pair otherwise, so an unconditional key would say what
     * the renderer already knows.
     */
    icon?: string;
    activeIcon?: string;
}

export interface RecordReorderFailure {
    /** The server's message, when the refusal was a 422 that carried one. */
    message?: string;
    /** True when the response carried its own notifications, so the caller stays quiet. */
    spokenByServer: boolean;
    /** True on a 401 or 419: the claim never reached the application. */
    expired: boolean;
    /** True on a 429. */
    throttled: boolean;
}

export interface UseRecordReorder {
    /** The working order of row keys, which the body renders from. */
    order: Ref<string[]>;
    /** The key currently lifted by the keyboard, or null. */
    grabbedKey: Ref<string | null>;
    /** The live-region text. */
    announcement: Ref<string>;
    /** True from a commit until that commit's response settles. */
    pending: ComputedRef<boolean>;
    /** Whether a key may be moved at all (it is a known row and the mode is on). */
    isReorderable: (key: string) => boolean;
    /** One step, the shared move every input path ends at. Commits. */
    step: (key: string, direction: -1 | 1) => void;
    /** Applies a whole new order (the pointer drag result). Commits. */
    applyOrder: (sequence: string[]) => void;
    /** The keyboard state machine. Commits on drop. */
    onReorderKeydown: (event: KeyboardEvent, key: string) => void;
    /** 1-based position of a key in the working order, for an accessible name. */
    positionOf: (key: string) => number;
}

/**
 * The English tolerance copies, matching the server lang defaults (ADR-0014).
 * The resolver is handed these as fallbacks, so interpolation runs against the
 * active locale's copy when the wire carried one.
 */
const ANNOUNCEMENT_FALLBACK = {
    reorderRecordGrabbed:
        "Grabbed :label. Row :position of :total. Use the up and down arrow keys to move, space to drop, escape to cancel.",
    reorderRecordMoved: "Moved :label to row :position of :total.",
    reorderRecordDropped: "Dropped :label at row :position of :total.",
    reorderRecordCancelled: "Reordering cancelled. :label returned to row :position of :total.",
} as const;

function arraysEqual(a: readonly string[], b: readonly string[]): boolean {
    return a.length === b.length && a.every((value, index) => value === b[index]);
}

export interface RecordReorderOptions {
    /** The wire's reorder descriptor, or undefined on a table that declared none. */
    endpoint: () => RecordReorderEndpoint | undefined;
    /** The row keys in the order the SERVER just served them. */
    serverKeys: () => string[];
    /** A human identity for a row, used in the announcements and the aria labels. */
    labelFor: (key: string) => string;
    tr: TableTr;
    /** Called once per refused commit, after the rollback. */
    onFailure?: (failure: RecordReorderFailure) => void;
    /** Called once per accepted commit. */
    onSaved?: () => void;
}

export function useRecordReorder(options: RecordReorderOptions): UseRecordReorder {
    const order = ref<string[]>([...options.serverKeys()]);
    const grabbedKey = ref<string | null>(null);
    const announcement = ref("");

    // The order the server last served, which a failed commit rolls back to.
    let settled: string[] = [...options.serverKeys()];
    // The order at the moment of a keyboard grab, which Escape restores.
    let orderAtGrab: string[] | null = null;

    let issued = 0;
    let applied = 0;
    const inFlight = ref(0);

    const pending = computed<boolean>(() => inFlight.value > 0);

    // A real navigation (a page change, a filter, leaving the mode) re-serializes
    // the table, and that order outranks anything held here. Skipped while a
    // commit is in flight so a partial reload cannot yank the rows out from under
    // a move the reader is still waiting on.
    watch(
        () => options.serverKeys(),
        (next) => {
            if (pending.value) {
                return;
            }

            if (arraysEqual(next, order.value)) {
                settled = [...next];

                return;
            }

            settled = [...next];
            order.value = [...next];
        },
        { deep: true },
    );

    function isActive(): boolean {
        return options.endpoint()?.active === true;
    }

    function isReorderable(key: string): boolean {
        return isActive() && order.value.includes(key);
    }

    function positionOf(key: string): number {
        return order.value.indexOf(key) + 1;
    }

    function announce(key: keyof typeof ANNOUNCEMENT_FALLBACK, rowKey: string): void {
        announcement.value = options
            .tr(key, ANNOUNCEMENT_FALLBACK[key])
            .replaceAll(":label", options.labelFor(rowKey))
            .replaceAll(":position", String(positionOf(rowKey)))
            .replaceAll(":total", String(order.value.length));
    }

    /**
     * THE ONE MOVE. Every input path lands here: the drag reads a whole sequence
     * out of the DOM and calls applyOrder(), the arrow keys and the two buttons
     * call step(), and both end up splicing this one array.
     */
    function moveWithin(key: string, toIndex: number): boolean {
        const from = order.value.indexOf(key);

        if (from === -1 || toIndex < 0 || toIndex >= order.value.length || toIndex === from) {
            return false;
        }

        const next = [...order.value];
        next.splice(from, 1);
        next.splice(toIndex, 0, key);
        order.value = next;

        return true;
    }

    function commit(): void {
        const endpoint = options.endpoint();

        if (endpoint === undefined) {
            return;
        }

        const ticket = ++issued;
        const previous = [...settled];
        const claimed = [...order.value];

        inFlight.value += 1;

        void postRecordReorder(endpoint.url, endpoint.method ?? "post", { keys: claimed }).then((response) => {
            inFlight.value -= 1;

            // A stale response never touches the order, but its notifications
            // still speak: the server did do something, and silence about it
            // would be a lie of a different kind (the ADR-0033 precedent).
            pushInlineBag(response.oriel);

            if (ticket <= applied) {
                return;
            }

            applied = ticket;

            if (!response.ok) {
                // Back to the order that was authoritative before THIS commit,
                // not to whatever the rows show now.
                settled = previous;
                order.value = [...previous];

                options.onFailure?.({
                    message: response.error,
                    spokenByServer: (response.oriel?.notifications?.length ?? 0) > 0,
                    expired: response.expired === true,
                    throttled: response.throttled === true,
                });

                return;
            }

            settled = claimed;
            options.onSaved?.();
        });
    }

    function step(key: string, direction: -1 | 1): void {
        if (!isReorderable(key)) {
            return;
        }

        if (!moveWithin(key, order.value.indexOf(key) + direction)) {
            return;
        }

        announce("reorderRecordMoved", key);

        // A lifted row is still being positioned, so it commits once on drop
        // rather than on every arrow press. A button press is a complete
        // interaction and commits immediately.
        if (grabbedKey.value !== key) {
            commit();
        }
    }

    function applyOrder(sequence: string[]): void {
        if (!isActive()) {
            return;
        }

        // Anything that is not a permutation of the current rows is ignored, so a
        // stray drag can never drop or duplicate a row.
        if (sequence.length !== order.value.length || !order.value.every((key) => sequence.includes(key))) {
            return;
        }

        if (arraysEqual(sequence, order.value)) {
            return;
        }

        order.value = [...sequence];
        commit();
    }

    function grab(key: string): void {
        if (!isReorderable(key)) {
            return;
        }

        orderAtGrab = [...order.value];
        grabbedKey.value = key;
        announce("reorderRecordGrabbed", key);
    }

    function drop(): void {
        const key = grabbedKey.value;

        if (key === null) {
            return;
        }

        const moved = orderAtGrab !== null && !arraysEqual(orderAtGrab, order.value);

        grabbedKey.value = null;
        orderAtGrab = null;
        announce("reorderRecordDropped", key);

        // A lift that put the row back where it started is not a write. Saying
        // "Order saved" over a request that changed nothing would be noise, and
        // the server would refuse nothing either way.
        if (moved) {
            commit();
        }
    }

    function cancel(): void {
        const key = grabbedKey.value;

        if (key === null) {
            return;
        }

        if (orderAtGrab !== null) {
            order.value = [...orderAtGrab];
        }

        grabbedKey.value = null;
        orderAtGrab = null;
        announce("reorderRecordCancelled", key);
    }

    function onReorderKeydown(event: KeyboardEvent, key: string): void {
        if (event.key === " " || event.key === "Enter") {
            event.preventDefault();

            if (grabbedKey.value === key) {
                drop();
            } else if (grabbedKey.value === null) {
                grab(key);
            }

            return;
        }

        if (grabbedKey.value !== key) {
            return;
        }

        // Rows run top to bottom, so the axis is ArrowUp/ArrowDown, where the
        // ADR-0025 column reorder uses ArrowLeft/ArrowRight along its own.
        if (event.key === "ArrowUp") {
            event.preventDefault();
            step(key, -1);
        } else if (event.key === "ArrowDown") {
            event.preventDefault();
            step(key, 1);
        } else if (event.key === "Escape") {
            event.preventDefault();
            cancel();
        }
    }

    return {
        order,
        grabbedKey,
        announcement,
        pending,
        isReorderable,
        step,
        applyOrder,
        onReorderKeydown,
        positionOf,
    };
}
