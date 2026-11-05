import type { MaybeElement } from "@vueuse/core";
import { useSortable } from "@vueuse/integrations/useSortable";
import type Sortable from "sortablejs";
import type { MaybeRefOrGetter } from "vue";

export interface RevertingSortableOptions<T> {
    handle?: string;
    draggable: string;
    animation?: number;
    watchElement?: boolean;
    disabled?: boolean;
    readOrder: (parent: HTMLElement) => T[];
    onReorder: (order: T[]) => void;
}

/**
 * A pointer reorder that leaves Vue's keyed render the source of truth: on a drop it reads the new
 * order from the DOM, puts Sortable's moved node back where it started, and only then hands the
 * order to state, which re-renders it.
 */
export function useRevertingSortable<T>(
    target: MaybeRefOrGetter<MaybeElement>,
    { readOrder, onReorder, animation = 150, ...options }: RevertingSortableOptions<T>,
): void {
    let origin: { item: HTMLElement; nextSibling: Node | null } | null = null;

    useSortable(target, [], {
        ...options,
        animation,
        onStart: (event: Sortable.SortableEvent) => {
            origin = { item: event.item, nextSibling: event.item.nextSibling };
        },
        onUpdate: (event: Sortable.SortableEvent) => {
            const order = readOrder(event.from);

            if (origin !== null) {
                event.from.insertBefore(origin.item, origin.nextSibling);
                origin = null;
            }

            onReorder(order);
        },
    });
}
