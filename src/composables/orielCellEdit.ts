import { computed, ref, watch } from "vue";
import type { ComputedRef, Ref } from "vue";
import { postCellEdit } from "@/lib/cellEdit";
import { pushInlineBag } from "@/lib/inlineBag";

/**
 * One editable cell's state (ADR-0033 D3, D5).
 *
 * The elected model is optimistic with rollback. The cell shows the new value
 * the instant the reader acts, a non-navigating request goes out, and on
 * failure the cell returns to the value it held before while a toast explains
 * why. That is a deliberate divergence from Filament v5 in both directions:
 * v5 shows no toast (it hangs an x-tooltip off the input) and v5 does NOT
 * revert (the rejected input stays in the field). Oriel cannot copy the
 * tooltip half, because per-cell error display depends on the per-item error
 * routing this project has deferred; and having chosen not to show the error
 * beside the field, leaving a rejected value sitting in the cell as though it
 * had been accepted would be the worse of the two lies.
 *
 * The sequence guard (D5) is what makes optimistic safe. Every commit takes
 * the next ticket; a response is applied only if its ticket is still the
 * latest. Two fast edits on one cell therefore settle on the second, never on
 * whichever response happened to land last.
 */

export interface CellEditEndpoint {
    url: string;
    method?: string;
    disabled?: boolean;
    /**
     * The `name` the drawn control carries, for native form participation
     * (ADR-0094). Both boolean primitives are ARIA-emulating buttons that emit
     * their hidden native input only when this is supplied, so an absent name is
     * a control that posts nothing — which is what every editable cell was
     * before this key existed.
     */
    name?: string;
}

export interface UseCellEdit<T> {
    /** What the control binds to: the optimistic value. */
    value: Ref<T>;
    /** True from commit until that commit's response settles. */
    pending: ComputedRef<boolean>;
    /** Commits a new value. Safe to call repeatedly; the guard sorts it out. */
    commit: (next: T) => void;
    /** Discards an uncommitted edit and restores the last settled value. */
    revert: () => void;
    /**
     * The whole cell the server answered with, once one has arrived (ADR-0061 V1).
     *
     * `value` is only the state; a cell also carries what a server closure
     * computed for it, and for a per-row select that includes THE OPTIONS THIS ROW
     * NOW OFFERS. A status that has just moved from planned to active offers a
     * different set than it did a moment ago, and the client cannot derive that,
     * which is the same argument D4 made for returning a cell rather than an
     * acknowledgement. Undefined until a commit succeeds, and cleared by a real
     * re-serialization, which outranks it.
     */
    serverCell: Ref<unknown>;
}

export interface CellEditFailure {
    /** The server's message for this column, when the rejection was a 422. */
    message?: string;
    /** True when the response carried its own notifications (ADR-0033 D4). */
    spokenByServer: boolean;
    /**
     * True on a 401 or 419. The session or its CSRF token expired, so the edit
     * was never seen by the application at all: no validation ran, no inline
     * bag came back, and repeating the edit cannot help until the page reloads.
     */
    expired: boolean;
    /**
     * True on a 429 (ADR-0035 Part B). The edit was refused for arriving too
     * often, which is the app's own throttle talking, so the cell rolls back and
     * the reader is told to wait rather than told the value was wrong.
     */
    throttled: boolean;
}

export interface CellEditOptions<T> {
    endpoint: CellEditEndpoint;
    rowKey: string;
    column: string;
    /** The authoritative value from the wire; re-seeds the cell when it changes. */
    serverValue: () => T;
    /** Reads the value out of the server's re-serialized cell (ADR-0033 D4). */
    readCell?: (cell: unknown) => T;
    /**
     * Called once per rejected edit, after the rollback, with the server's
     * validation message when there was one. The composable does not raise the
     * toast itself: an application that sends its own Notification from the
     * handler would otherwise get two, so the caller decides whether the
     * inline bag already spoke.
     */
    onFailure?: (failure: CellEditFailure) => void;
}

function defaultReadCell<T>(cell: unknown): T | undefined {
    if (typeof cell === "object" && cell !== null && "value" in cell) {
        return (cell as { value: T }).value;
    }

    return cell as T;
}

export function useCellEdit<T>(options: CellEditOptions<T>): UseCellEdit<T> {
    const settled = ref(options.serverValue()) as Ref<T>;
    const value = ref(options.serverValue()) as Ref<T>;
    const serverCell = ref<unknown>(undefined);

    // The ticket the newest commit took, and the newest one to have settled.
    let issued = 0;
    let applied = 0;
    const inFlight = ref(0);

    const pending = computed<boolean>(() => inFlight.value > 0);

    // A real navigation (a sort, a filter, a page change) re-serializes the
    // table, and that value outranks anything held here. Skipped while a
    // request is in flight so a partial reload cannot yank the cell out from
    // under an edit the reader is still waiting on.
    watch(
        () => options.serverValue(),
        (next) => {
            if (pending.value) {
                return;
            }

            settled.value = next;
            value.value = next;
            // A fresh serialization is authoritative over anything an earlier
            // edit's response left here.
            serverCell.value = undefined;
        },
    );

    function revert(): void {
        value.value = settled.value;
    }

    function commit(next: T): void {
        if (options.endpoint.disabled) {
            return;
        }

        if (next === value.value && next === settled.value) {
            return;
        }

        const ticket = ++issued;
        const previous = settled.value;

        value.value = next;
        inFlight.value += 1;

        void postCellEdit(
            options.endpoint.url,
            options.endpoint.method ?? "post",
            { key: options.rowKey, column: options.column, value: next },
        ).then((response) => {
            inFlight.value -= 1;

            // A stale response never touches the cell. Its notifications still
            // speak: the server did do something, and silence about it would
            // be a lie of a different kind.
            pushInlineBag(response.oriel);

            if (ticket <= applied) {
                return;
            }

            applied = ticket;

            if (!response.ok) {
                // Roll back to the value that was authoritative before THIS
                // commit, not to whatever the cell shows now.
                settled.value = previous;
                value.value = previous;

                options.onFailure?.({
                    message: response.error,
                    spokenByServer: (response.oriel?.notifications?.length ?? 0) > 0,
                    expired: response.expired === true,
                    throttled: response.throttled === true,
                });

                return;
            }

            // The server's re-serialized cell wins over the optimistic value.
            // This is what keeps a decorated column honest: a badge colour
            // computed by a server closure cannot be derived on the client, so
            // the authoritative cell replaces the guess (ADR-0033 D4).
            const read = options.readCell ?? defaultReadCell;
            const authoritative = response.cell === undefined ? next : (read(response.cell) as T);

            settled.value = authoritative;
            value.value = authoritative;

            if (response.cell !== undefined) {
                serverCell.value = response.cell;
            }
        });
    }

    return { value, pending, commit, revert, serverCell };
}
