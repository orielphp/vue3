import { getCurrentScope, type Ref, ref, watch, type WatchSource } from "vue";
import { opensModal, resolvePrefillUrl, useOrielModals } from "@/composables/orielModals";
import { useOrielMount } from "@/composables/orielMount";
import { findRowAction, type RowActionNode, substituteRowActionKey } from "@/lib/rowActions";

/** The table's `mountedRecordAction`: v5's `?tableAction=` and `?tableActionRecord=`, answered by the server. */
export interface MountedRecordAction {
    action: string;
    row: Record<string, unknown> & { _key: string; _actionUrls?: Record<string, string>; _actionProps?: Record<string, Record<string, unknown>> };
    /** The link's `tableActionArguments` merged over the declared ones, sealed to the action's request (core ADR-0168 amendment 3). */
    arguments?: string;
    /** The action drawn for this row with those arguments, so its modal's closures read them (core ADR-0170 amendment of 2026-11-30). */
    node?: RowActionNode;
}

/** The query parameters the address names a row action by, v5's. */
export const MOUNTED_ACTION_PARAMETERS = ["tableAction", "tableActionRecord"] as const;

/**
 * Opens the row action the address names for its record, once per answer, as v5 mounts it on load
 * (core ADR-0168). The server has already refused a missing record, a hidden or disabled action and
 * one without a modal, so the open is the click's, after its mount pass for an action that reads its
 * record on one (the core ViewAction). A confirmation is drawn inside its button, not on the modal
 * stack, so it is handed back as `confirming` for the table to draw opened. Closing either takes the
 * two parameters out of the address with replaceState, not a visit, so a reload does not reopen it.
 */
export function useOrielTableMountedAction(
    mounted: WatchSource<MountedRecordAction | undefined>,
    actions: () => readonly RowActionNode[],
    outerRecord: () => string | undefined,
    outerRows: () => readonly string[] = () => [],
): { confirming: Ref<RowActionNode | undefined>; confirmationClosed: () => void } {
    const confirming = ref<RowActionNode | undefined>(undefined);
    const modals = useOrielModals();
    const mount = useOrielMount();
    const processing = ref(false);
    // The table's scope, so a close watch made after setup still stops with the table.
    const scope = getCurrentScope();
    let opened: string | undefined;

    watch(
        mounted,
        (answer) => {
            const marker = answer === undefined ? undefined : `${answer.action}\u0000${answer.row._key}`;

            if (answer === undefined || marker === opened) {
                return;
            }

            opened = marker;

            // A node drawn for this row already resolved what the row's own members carry.
            const action = answer.node ?? findRowAction(actions(), answer.action);
            const substituted = action === undefined ? undefined : answer.node !== undefined ? substituteRowActionKey(action, answer.row._key, outerRecord(), undefined, undefined, outerRows()) : substituteRowActionKey(action, answer.row._key, outerRecord(), answer.row._actionUrls, answer.row._actionProps, outerRows());
            const node = substituted === undefined || answer.arguments === undefined ? substituted : { ...substituted, props: { ...substituted.props, arguments: answer.arguments } };

            if (node !== undefined && node.props.confirm === true) {
                confirming.value = node;

                return;
            }

            if (node === undefined || !opensModal(node)) {
                return;
            }

            if (node.props.opensAfterMount === true) {
                mount(node, processing, (mountAnswer) => clearOnClose(modals.open(node, undefined, undefined, undefined, undefined, mountAnswer)));

                return;
            }

            clearOnClose(modals.open(node, resolvePrefillUrl(node)));
        },
        { immediate: true },
    );

    function clearAddress(): void {
        const url = new URL(window.location.href);
        MOUNTED_ACTION_PARAMETERS.forEach((name) => url.searchParams.delete(name));
        [...url.searchParams.keys()].filter((name) => name.startsWith("tableActionArguments")).forEach((name) => url.searchParams.delete(name));
        window.history.replaceState(window.history.state, "", url.toString());
    }

    function clearOnClose(id: string): void {
        scope?.run(() => {
            const stop = watch(
                () => modals.stack.value.some((modal) => modal.id === id),
                (open) => {
                    if (open) {
                        return;
                    }

                    stop();
                    clearAddress();
                },
            );
        });
    }

    return {
        confirming,
        confirmationClosed: () => {
            confirming.value = undefined;
            clearAddress();
        },
    };
}
