import { unrefElement } from "@vueuse/core";
import { useSortable } from "@vueuse/integrations/useSortable";
import type Sortable from "sortablejs";
import { nextTick, type Ref } from "vue";
import type { ManagerColumn, OrielColumnManager } from "@/composables/orielColumnManager";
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
    // (by its grip), we read the new order from the DOM, revert Sortable's move so Vue owns the DOM,
    // and apply the order to state, the fixed block staying put. The keyboard grab-and-move is the
    // deterministic path; this is the pointer enhancement.
    //
    // draggable is scoped to [data-oriel-reorderable], so a fixed column is neither drag source nor
    // drop target and only the contiguous reorderable run participates, matching the composable's
    // contiguous model.
    let dragOrigin: { item: HTMLElement; nextSibling: Node | null } | null = null;

    // watchElement: the header row is gone while a stacked table is below sm, and the row that comes
    // back on widening is a new element Sortable has never seen.
    useSortable(headerRowRef, [], {
        watchElement: true,
        handle: "[data-oriel-reorder-handle]",
        draggable: "[data-oriel-reorderable]",
        animation: 150,
        onStart: onColumnDragStart,
        onUpdate: onColumnDragUpdate,
    });

    // Records the dragged cell's DOM anchor so the move can be reverted without index arithmetic
    // against a child list that also holds the selection and row-action header cells.
    function onColumnDragStart(event: Sortable.SortableEvent): void {
        dragOrigin = { item: event.item, nextSibling: event.item.nextSibling };
    }

    function onColumnDragUpdate(event: Sortable.SortableEvent): void {
        const parent = event.from;
        const sequence = Array.from(parent.querySelectorAll<HTMLElement>("[data-oriel-reorderable]"))
            .map((element) => element.dataset.orielColKey)
            .filter((key): key is string => typeof key === "string");

        // Revert Sortable's DOM mutation to the captured origin so Vue's keyed render stays the source
        // of truth, then drive the reorder through state.
        if (dragOrigin !== null) {
            parent.insertBefore(dragOrigin.item, dragOrigin.nextSibling);
            dragOrigin = null;
        }

        manager.applyReorderableOrder(sequence);
    }

    function reorderAria(column: { key: string; label?: string }): string {
        return reorderAriaFor(column.label ?? column.key);
    }

    function reorderAriaFor(label: string): string {
        return tr("reorderColumn", "Reorder :label").replaceAll(":label", label);
    }

    // A group moves as one block, by the grip on its heading. Its row holds a cell for every
    // top-level stop, so the drag reads the new order of the stops from that row; the same
    // revert-then-drive-state shape as the column drag, and the manager ignores anything that is
    // not a permutation of the stops, so a group cannot be split or a column dropped by a stray
    // drop.
    let groupDragOrigin: { item: HTMLElement; nextSibling: Node | null } | null = null;

    useSortable(groupRowRef, [], {
        watchElement: true,
        handle: "[data-oriel-group-reorder-handle]",
        draggable: "[data-oriel-top-id]",
        animation: 150,
        onStart: (event: Sortable.SortableEvent) => {
            groupDragOrigin = { item: event.item, nextSibling: event.item.nextSibling };
        },
        onUpdate: (event: Sortable.SortableEvent) => {
            const parent = event.from;
            const ids = Array.from(parent.querySelectorAll<HTMLElement>("[data-oriel-top-id]"))
                .map((element) => element.dataset.orielTopId)
                .filter((id): id is string => typeof id === "string");

            if (groupDragOrigin !== null) {
                parent.insertBefore(groupDragOrigin.item, groupDragOrigin.nextSibling);
                groupDragOrigin = null;
            }

            manager.applyBlockOrder(ids);
        },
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
