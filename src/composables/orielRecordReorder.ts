import { computed, type ComputedRef, ref, type Ref, watch } from "vue";
import { withPageQuery } from "@/lib/bulkActions";
import { postRecordReorder } from "@/lib/recordReorder";
import { pushInlineBag } from "@/lib/inlineBag";
import type { TableTr } from "@/lib/tableTranslations";

/**
 * Record reordering, the client half. The pointer drag, the keyboard grab-and-move and the move up
 * and move down buttons all end at `moveWithin()`, so there is one definition of a move. The
 * buttons are the single-pointer path WCAG 2.2 SC 2.5.7 asks for.
 *
 * The keyboard model (space or enter to lift, arrows to move, space or enter to drop, escape to
 * cancel) is convention, not a standard: the WAI-ARIA APG has no reordering pattern, and
 * `aria-grabbed` was deprecated without ever being implemented. It matches dnd-kit, GitHub Primer
 * and this renderer's column reorder.
 *
 * Optimistic with rollback, and ticketed: the rows move at once, a failure restores the order with
 * a toast, and two fast moves settle on the second.
 */

export interface RecordReorderEndpoint {
    url: string;
    method?: string;
    /** True when the reader has the mode switched on (the wire's `active`). */
    active?: boolean;
    /**
     * The mode toggle's icon per state. Absent unless an author replaced one; the toolbar draws
     * v5's default pair otherwise.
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
    /** True on a 403: the application refused the claim. */
    forbidden: boolean;
}

export interface UseRecordReorder {
    /** The working order of row keys, which the body renders from. */
    order: Ref<string[]>;
    /** The key currently lifted by the keyboard, or null. */
    grabbedKey: Ref<string | null>;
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
 * English fallbacks matching the server lang defaults. The resolver interpolates against the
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
    let accepted = 0;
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
     * The one move every input path lands on: the drag calls applyOrder() with a sequence read
     * from the DOM, and the arrow keys and the buttons call step().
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
        const claimed = [...order.value];

        inFlight.value += 1;

        void postRecordReorder(withPageQuery(endpoint.url), endpoint.method ?? "post", { keys: claimed }).then((response) => {
            inFlight.value -= 1;

            // A stale response never rolls the order back, but its notifications still speak: the
            // server did act.
            pushInlineBag(response.oriel);

            const stale = ticket <= applied;

            if (response.ok) {
                // An accepted move is stored whatever order the answers land in, so a late one still
                // advances what a refusal rolls back to. The rows follow it unless a newer move is
                // in the air, whose own answer has the last word.
                if (ticket > accepted) {
                    accepted = ticket;
                    settled = claimed;

                    if (stale && !pending.value) {
                        order.value = [...claimed];
                    }
                }

                applied = Math.max(applied, ticket);

                if (!stale) {
                    options.onSaved?.();
                }

                return;
            }

            if (stale) {
                return;
            }

            applied = ticket;

            // Back to the order the server holds now, which an earlier move's answer may have
            // changed since this one left.
            order.value = [...settled];

            options.onFailure?.({
                message: response.error,
                spokenByServer: (response.oriel?.notifications?.length ?? 0) > 0,
                expired: response.expired,
                throttled: response.throttled,
                forbidden: response.forbidden,
            });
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

        // A lift that put the row back where it started is not a write.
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

        // Rows run top to bottom, so the axis is ArrowUp/ArrowDown; the column reorder uses
        // ArrowLeft/ArrowRight.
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
