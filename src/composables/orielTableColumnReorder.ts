import { unrefElement } from "@vueuse/core";
import { nextTick, type Ref } from "vue";
import type { ManagerColumn, OrielColumnManager } from "@/composables/orielColumnManager";
import { useRevertingSortable } from "@/composables/orielRevertingSortable";
import type { TableTr } from "@/lib/tableTranslations";

/**
 * The table's column and group reorder: the pointer drags on the header and group rows, and the
 * keyboard handlers that keep focus on the grip a move relocates. Called where this code stood,
 * after the column state hydrates, since useSortable registers mount hooks.
 */
export function useOrielTableColumnReorder(
    manager: Pick<OrielColumnManager<ManagerColumn>, "applyReorderableOrder" | "applyBlockOrder" | "onReorderKeydown" | "onGroupReorderKeydown">,
    headerRowRef: Ref<HTMLElement | null>,
    groupRowRef: Ref<HTMLElement | null>,
    tr: TableTr,
) {
    // The pointer drag shares the keyboard path's reorder: SortableJS moves a reorderable header cell
    // (by its grip), and the new order read from the DOM is applied to state, the fixed block staying
    // put. The keyboard grab-and-move is the deterministic path; this is the pointer enhancement.
    //
    // draggable is scoped to [data-oriel-reorderable], so a fixed column is neither drag source nor
    // drop target and only the contiguous reorderable run participates, matching the composable's
    // contiguous model.
    //
    // watchElement: the header row is gone while a stacked table is below sm, and the row that comes
    // back on widening is a new element Sortable has never seen.
    useRevertingSortable(headerRowRef, {
        watchElement: true,
        handle: "[data-oriel-reorder-handle]",
        draggable: "[data-oriel-reorderable]",
        readOrder: (parent) =>
            Array.from(parent.querySelectorAll<HTMLElement>("[data-oriel-reorderable]"))
                .map((element) => element.dataset.orielColKey)
                .filter((key): key is string => typeof key === "string"),
        onReorder: (sequence) => manager.applyReorderableOrder(sequence),
    });

    function reorderAria(column: { key: string; label?: string }): string {
        return reorderAriaFor(column.label ?? column.key);
    }

    function reorderAriaFor(label: string): string {
        return tr("reorderColumn", "Reorder :label").replaceAll(":label", label);
    }

    // A group moves as one block, by the grip on its heading. Its row holds a cell for every
    // top-level stop, so the drag reads the new order of the stops from that row, and the manager
    // ignores anything that is not a permutation of the stops, so a group cannot be split or a
    // column dropped by a stray drop.
    useRevertingSortable(groupRowRef, {
        watchElement: true,
        handle: "[data-oriel-group-reorder-handle]",
        draggable: "[data-oriel-top-id]",
        readOrder: (parent) =>
            Array.from(parent.querySelectorAll<HTMLElement>("[data-oriel-top-id]"))
                .map((element) => element.dataset.orielTopId)
                .filter((id): id is string => typeof id === "string"),
        onReorder: (ids) => manager.applyBlockOrder(ids),
    });

    function handleGroupReorderKeydown(event: KeyboardEvent, index: number): void {
        manager.onGroupReorderKeydown(event, index);

        if (event.defaultPrevented) {
            void nextTick(() => {
                unrefElement(groupRowRef)
                    ?.querySelector<HTMLElement>(`[data-oriel-top-id="group:${index}"] [data-oriel-group-reorder-handle]`)
                    ?.focus();
            });
        }
    }

    // The keyboard reorder re-renders and relocates the grabbed header cell, dropping focus off its
    // grip mid-move. After any key the composable acted on (it preventDefaults those), re-acquire
    // focus on the acted column's grip once the render settles, keyed by column so focus follows the
    // moved node.
    function handleReorderKeydown(event: KeyboardEvent, key: string): void {
        manager.onReorderKeydown(event, key);

        if (event.defaultPrevented) {
            void nextTick(() => focusReorderHandle(key));
        }
    }

    function focusReorderHandle(key: string): void {
        // headerRowRef holds the TableRow component, so it is resolved to the <tr> (unrefElement, as
        // useSortable resolves it) before scoping the query to this table's header.
        const row = unrefElement(headerRowRef);
        const handle = row?.querySelector<HTMLElement>(
            `[data-oriel-col-key="${CSS.escape(key)}"] [data-oriel-reorder-handle]`,
        );

        handle?.focus();
    }

    return { reorderAria, reorderAriaFor, handleGroupReorderKeydown, handleReorderKeydown };
}
