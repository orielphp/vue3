import type { InjectionKey, Ref } from "vue";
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

/**
 * The lifecycle context a modal provides to the OrielForm that owns its schema
 * (ADR-0018 amendment A1/A5). `close` closes this modal by its own id, so a
 * default close survives a flashed openModal in the same response; `keepOpen`
 * holds it open after a successful submit; `processing` mirrors the form's
 * in-flight state so the modal blocks a dismiss while a submit is on the wire.
 */
export interface OrielModalContext {
    keepOpen: boolean;
    processing: Ref<boolean>;
    close: () => void;
}

export const orielModalKey: InjectionKey<OrielModalContext> = Symbol("oriel-modal");

/**
 * The prefill url for a modal action (ADR-0018 amendment A2). Prefill is opt in:
 * absent, the modal opens instantly on the schema's field defaults and fetches
 * nothing; the bare marker fetches the action's own url (already row-substituted
 * by the table); a string fetches that url. Shared by the clicked path and the
 * effect-opened path so both derive the fetch identically.
 */
export function resolvePrefillUrl(node: OrielNode): string | undefined {
    const props = node.props as { action?: string; modal?: { prefill?: boolean | string } } | undefined;
    const prefill = props?.modal?.prefill;

    if (prefill === true) {
        return props?.action;
    }

    if (typeof prefill === "string") {
        return prefill;
    }

    return undefined;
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
