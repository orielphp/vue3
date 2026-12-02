import { computed, ref, watch } from "vue";
import type { ComputedRef, Ref } from "vue";
import { postCellEdit } from "@/lib/cellEdit";
import { pushInlineBag } from "@/lib/inlineBag";

/**
 * One editable cell's state, optimistic with rollback: the cell shows the new value the instant
 * the reader acts, a non-navigating request goes out, and on failure the cell returns to its
 * previous value while a toast explains why. A divergence from v5 both ways: v5 shows no toast (it
 * hangs a tooltip off the input) and does not revert. Without per-cell error display, leaving a
 * rejected value in the cell as if accepted would be the worse lie.
 *
 * The sequence guard makes optimistic safe: every commit takes the next ticket, and a response
 * applies only if its ticket is still the latest, so two fast edits settle on the second whatever
 * order the responses land in.
 */

export interface CellEditEndpoint {
    url: string;
    method?: string;
    disabled?: boolean;
    /**
     * The `name` the drawn control carries, for native form participation. Both boolean primitives
     * are ARIA buttons that emit their hidden native input only when given one, so without a name
     * the control posts nothing.
     */
    name?: string;
}

export interface UseCellEdit<T> {
    /** What the control binds to: the optimistic value. */
    value: Ref<T>;
    /** True from commit until that commit's response settles. */
    pending: ComputedRef<boolean>;
    /** Commits a new value; safe to call repeatedly, since the guard sorts it out. */
    commit: (next: T) => void;
    /** Discards an uncommitted edit and restores the last settled value. */
    revert: () => void;
    /**
     * The whole cell the server answered with, once one has arrived. `value` is only the state; a
     * cell also carries what a server closure computed for it, and for a per-row select that
     * includes the options this row now offers, which a changed status can alter and the client
     * cannot derive. Undefined until a commit succeeds, and cleared by a real re-serialization,
     * which outranks it.
     */
    serverCell: Ref<unknown>;
}

export interface CellEditFailure {
    /** The server's message for this column, when the rejection was a 422. */
    message?: string;
    /** True when the response carried its own notifications. */
    spokenByServer: boolean;
    /**
     * True on a 401 or 419: the session or its CSRF token expired, so the application never saw
     * the edit, no validation ran, and repeating it cannot help until the page reloads.
     */
    expired: boolean;
    /**
     * True on a 429: the app's throttle refused the edit for arriving too often, so the cell rolls
     * back and the reader is told to wait rather than that the value was wrong.
     */
    throttled: boolean;
    /**
     * True on a 403: the application refused the edit. The server's own toast speaks for it, and a
     * bare refusal still owes the reader a reason.
     */
    forbidden: boolean;
}

export interface CellEditOptions<T> {
    /** Read at commit time: a later answer can lock or unlock the row this cell keeps drawing. */
    endpoint: () => CellEditEndpoint;
    rowKey: string;
    column: string;
    /** The authoritative value from the wire; re-seeds the cell when it changes. */
    serverValue: () => T;
    /** Reads the value out of the server's re-serialized cell. */
    readCell?: (cell: unknown) => T;
    /**
     * Called once per rejected edit, after the rollback, with the server's validation message when
     * there was one. The composable raises no toast itself, since an application sending its own
     * Notification would get two; the caller decides whether the inline bag already spoke.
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

    // The ticket the newest commit took, the newest one to have answered, and the newest to have
    // been accepted.
    let issued = 0;
    let applied = 0;
    let accepted = 0;
    const inFlight = ref(0);

    const pending = computed<boolean>(() => inFlight.value > 0);

    // A real navigation (a sort, a filter, a page change) re-serializes the table, and that value
    // outranks anything held here. Skipped while a request is in flight, so a partial reload
    // cannot yank the cell from under a pending edit.
    watch(
        () => options.serverValue(),
        (next) => {
            if (pending.value) {
                return;
            }

            settled.value = next;
            value.value = next;
            // A fresh serialization is authoritative over anything an earlier edit's response
            // left.
            serverCell.value = undefined;
        },
    );

    function revert(): void {
        value.value = settled.value;
    }

    function commit(next: T): void {
        const endpoint = options.endpoint();

        if (endpoint.disabled) {
            return;
        }

        if (next === value.value && next === settled.value) {
            return;
        }

        const ticket = ++issued;

        value.value = next;
        inFlight.value += 1;

        void postCellEdit(
            endpoint.url,
            endpoint.method ?? "post",
            { key: options.rowKey, column: options.column, value: next },
        ).then((response) => {
            inFlight.value -= 1;

            // A stale response never rolls the cell back, but its notifications still speak: the
            // server did do something.
            pushInlineBag(response.oriel);

            const stale = ticket <= applied;

            if (response.ok) {
                // An accepted edit is stored whatever order the answers land in, so a late one still
                // advances what a refusal rolls back to. The cell follows it unless a newer edit
                // is in the air, whose own answer has the last word.
                if (ticket > accepted) {
                    const read = options.readCell ?? defaultReadCell;
                    const authoritative = response.cell === undefined ? next : (read(response.cell) as T);

                    accepted = ticket;
                    settled.value = authoritative;

                    // The server's re-serialized cell wins over the optimistic value, which keeps a
                    // decorated column honest: a badge colour computed by a server closure cannot be
                    // derived on the client.
                    if (!stale || !pending.value) {
                        value.value = authoritative;

                        if (response.cell !== undefined) {
                            serverCell.value = response.cell;
                        }
                    }
                }

                applied = Math.max(applied, ticket);

                return;
            }

            if (stale) {
                return;
            }

            applied = ticket;

            // Back to what the record holds now, which an earlier edit's answer may have moved
            // since this one left.
            value.value = settled.value;

            options.onFailure?.({
                message: response.error,
                spokenByServer: (response.oriel?.notifications?.length ?? 0) > 0,
                expired: response.expired,
                throttled: response.throttled,
                forbidden: response.forbidden,
            });
        });
    }

    return { value, pending, commit, revert, serverCell };
}
