import type { Ref } from "vue";
import { ref } from "vue";
import type { OrielNode } from "../protocol";

/**
 * One open modal on the host stack (ADR-0018 D4). `node` is an action node
 * whose children are the form and whose `action`/`method` submit it;
 * `prefillUrl`, when set, is fetched once on open to seed the form (a clicked
 * template action carries it, a server-opened chained modal does not, since its
 * field defaults were already built with the record in hand).
 */
export interface OrielModalInstance {
    id: string;
    node: OrielNode;
    prefillUrl?: string;
}

// A single client-side stack, shared by every OrielModalHost and by the actions
// that open modals, the same module-level pattern OrielToaster uses for its seen
// set. In practice one host is mounted per app.
const stack = ref<OrielModalInstance[]>([]);

let counter = 0;

export interface OrielModals {
    stack: Ref<OrielModalInstance[]>;
    open: (node: OrielNode, prefillUrl?: string) => string;
    close: (id?: string) => void;
    closeAll: () => void;
}

export function useOrielModals(): OrielModals {
    function open(node: OrielNode, prefillUrl?: string): string {
        const id = `oriel-modal-${(counter += 1)}`;

        stack.value = [...stack.value, { id, node, prefillUrl }];

        return id;
    }

    // No id closes the top of the stack (the common case: a submit closes the
    // modal it came from); an id closes that specific modal.
    function close(id?: string): void {
        if (id === undefined) {
            stack.value = stack.value.slice(0, -1);

            return;
        }

        stack.value = stack.value.filter((modal) => modal.id !== id);
    }

    function closeAll(): void {
        stack.value = [];
    }

    return { stack, open, close, closeAll };
}
