import { unrefElement } from "@vueuse/core";
import { computed, nextTick, type ComputedRef, type Ref } from "vue";
import { toast } from "vue-sonner";
import { type RecordReorderEndpoint, useRecordReorder } from "@/composables/orielRecordReorder";
import { orielErrorMessages } from "@/composables/orielErrors";
import { useRevertingSortable } from "@/composables/orielRevertingSortable";
import type { TableTr } from "@/lib/tableTranslations";

/**
 * The table's record reorder mode: the mode flag, the working order, the body's pointer drag and
 * the keyboard and step handlers that keep focus on the moved row. Called where the mode flag
 * stood, ahead of the computeds that read it, so useSortable's mount hook keeps its place.
 */
export function useOrielTableRowReorder<R extends Record<string, unknown> & { _key: string }>(
    props: { reorder?: RecordReorderEndpoint },
    state: {
        displayRows: ComputedRef<R[]>;
        identityKey: ComputedRef<string | undefined>;
        tr: TableTr;
        setReordering: (active: boolean) => void;
    },
    bodyRef: Ref<HTMLElement | null>,
) {
    // The mode is a query-string flag read back off the wire, never client state: a URL-bound mode is
    // shareable and survives the back button, and the toggle writes it through the same navigate()
    // every sort, filter and page change uses.
    const reorderEndpoint = computed<RecordReorderEndpoint | undefined>(() => props.reorder);
    const isReordering = computed(() => props.reorder?.active === true);

    // The drag handle displaces the checkbox rather than sitting beside it, so the header, skeleton,
    // column-search row, summary footer and empty-state colspan keep counting the same number of
    // columns. The selection survives the mode toggle; only the bulk-action menu hides while it is on,
    // since a reorder is not a bulk operation on the selection.
    const hasReorderHandle = computed(() => isReordering.value);

    // A row's human identity for the announcements and the handle's name: the column the row anchor
    // descends to, so the name a screen reader hears for a row is the text a sighted reader sees. An
    // empty identity falls back to the key.
    function reorderLabelFor(key: string): string {
        const row = state.displayRows.value.find((candidate) => candidate._key === key);
        const value = state.identityKey.value === undefined ? undefined : row?.[state.identityKey.value];
        const text = typeof value === "object" && value !== null && "value" in value ? (value as { value: unknown }).value : value;

        return typeof text === "string" && text !== "" ? text : key;
    }

    const recordReorder = useRecordReorder({
        endpoint: () => reorderEndpoint.value,
        serverKeys: () => state.displayRows.value.map((row) => row._key),
        labelFor: reorderLabelFor,
        tr: state.tr,
        onFailure: (failure) => {
            if (failure.expired) {
                toast.error(state.tr("editExpired", "Your session has expired. Reload the page and try again."));

                return;
            }

            // The server's own Notification wins when it sent one, as for a cell edit: an app that
            // speaks for itself is not spoken over.
            if (failure.spokenByServer) {
                return;
            }

            // Read here, not at setup: only a refusal needs the shared strings.
            const errors = orielErrorMessages();

            if (failure.throttled) {
                toast.error(errors.throttled);

                return;
            }

            if (failure.forbidden) {
                toast.error(errors.forbidden);

                return;
            }

            toast.error(state.tr("reorderRecordFailed", "Could not save the new order."), { description: failure.message });
        },
    });

    // The rows in the order the reader put them, the working order while a commit is in flight and the
    // server's order otherwise. Tables that do not reorder render straight off the wire.
    const orderedRows = computed<R[]>(() => {
        if (!isReordering.value) {
            return state.displayRows.value;
        }

        const byKey = new Map(state.displayRows.value.map((row) => [row._key, row]));

        return recordReorder.order.value
            .map((key) => byKey.get(key))
            .filter((row): row is R => row !== undefined);
    });

    /**
     * Writes the mode flag through the shared state machine, so it is namespaced like every other
     * parameter.
     */
    function toggleReordering(): void {
        state.setReordering(!isReordering.value);
    }

    // The pointer path, through the same reverting Sortable the column drag uses: Sortable moves a
    // <tr>, and the key order read from the DOM is applied to state, which commits.
    useRevertingSortable(bodyRef, {
        handle: "[data-oriel-row-reorder-handle]",
        draggable: "[data-oriel-reorderable-row]",
        readOrder: (parent) =>
            Array.from(parent.querySelectorAll<HTMLElement>("[data-oriel-reorderable-row]"))
                .map((element) => element.dataset.orielRowKey)
                .filter((key): key is string => typeof key === "string"),
        onReorder: (sequence) => recordReorder.applyOrder(sequence),
    });

    /**
     * Focus follows the grip, for rows. A keyboard move re-renders the body and relocates the moved
     * <tr>, dropping focus off its handle; it is re-acquired on the row's own handle, keyed by row.
     */
    function handleRowReorderKeydown(event: KeyboardEvent, key: string): void {
        recordReorder.onReorderKeydown(event, key);

        if (event.defaultPrevented) {
            void nextTick(() => focusRowReorderHandle(key));
        }
    }

    function stepRow(key: string, direction: -1 | 1): void {
        recordReorder.step(key, direction);
        void nextTick(() => focusRowReorderHandle(key, direction));
    }

    function focusRowReorderHandle(key: string, direction?: -1 | 1): void {
        const body = unrefElement(bodyRef);
        const row = body?.querySelector<HTMLElement>(`[data-oriel-row-key="${CSS.escape(key)}"]`);
        const selector = direction === -1 ? "[data-oriel-row-reorder-up]" : direction === 1 ? "[data-oriel-row-reorder-down]" : "[data-oriel-row-reorder-handle]";

        // A row at an edge loses the button that moved it there (now disabled), so focus falls back to
        // the grip.
        const target = row?.querySelector<HTMLElement>(selector);
        const usable = target !== null && target !== undefined && !(target as HTMLButtonElement).disabled ? target : row?.querySelector<HTMLElement>("[data-oriel-row-reorder-handle]");

        usable?.focus();
    }

    /**
     * A per-row accessible name with the row's identity: a table of identical "Reorder" buttons is
     * unusable to a screen reader, as for the editable cell.
     */
    function rowReorderAria(key: "reorderRecord" | "reorderRecordUp" | "reorderRecordDown", fallback: string, rowKey: string): string {
        return state.tr(key, fallback).replaceAll(":label", reorderLabelFor(rowKey));
    }

    return { reorderEndpoint, isReordering, hasReorderHandle, recordReorder, orderedRows, toggleReordering, handleRowReorderKeydown, stepRow, rowReorderAria };
}
