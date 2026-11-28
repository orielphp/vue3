import { watch, type WatchSource } from "vue";
import { opensModal, resolvePrefillUrl, useOrielModals } from "@/composables/orielModals";
import { findRowAction, type RowActionNode, substituteRowActionKey } from "@/lib/rowActions";

/** The table's `mountedRecordAction`: v5's `?tableAction=` and `?tableActionRecord=`, answered by the server. */
export interface MountedRecordAction {
    action: string;
    row: Record<string, unknown> & { _key: string; _actionUrls?: Record<string, string>; _actionProps?: Record<string, Record<string, unknown>> };
}

/** The query parameters the address names a row action by, v5's. */
export const MOUNTED_ACTION_PARAMETERS = ["tableAction", "tableActionRecord"] as const;

/**
 * Opens the row action the address names for its record, once per answer, as v5 mounts it on load
 * (core ADR-0168). The server has already refused a missing record, a hidden or disabled action and
 * one without a modal, so the open is the click's. Closing the modal takes the two parameters out
 * of the address with replaceState, not a visit, so a reload does not reopen it.
 */
export function useOrielTableMountedAction(
    mounted: WatchSource<MountedRecordAction | undefined>,
    actions: () => readonly RowActionNode[],
    outerRecord: () => string | undefined,
): void {
    const modals = useOrielModals();
    let opened: string | undefined;

    watch(
        mounted,
        (answer) => {
            const marker = answer === undefined ? undefined : `${answer.action}\u0000${answer.row._key}`;

            if (answer === undefined || marker === opened) {
                return;
            }

            opened = marker;

            const action = findRowAction(actions(), answer.action);
            const node = action === undefined ? undefined : substituteRowActionKey(action, answer.row._key, outerRecord(), answer.row._actionUrls, answer.row._actionProps);

            if (node === undefined || !opensModal(node) || node.props.opensAfterMount === true) {
                return;
            }

            const id = modals.open(node, resolvePrefillUrl(node));
            const stop = watch(
                () => modals.stack.value.some((modal) => modal.id === id),
                (open) => {
                    if (open) {
                        return;
                    }

                    stop();

                    const url = new URL(window.location.href);
                    MOUNTED_ACTION_PARAMETERS.forEach((name) => url.searchParams.delete(name));
                    window.history.replaceState(window.history.state, "", url.toString());
                },
            );
        },
        { immediate: true },
    );
}
