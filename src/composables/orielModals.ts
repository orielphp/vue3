import type { InjectionKey, Ref } from "vue";
import { hasInjectionContext, inject, ref } from "vue";
import { withPageQuery } from "@/lib/bulkActions";
import type { OrielNode } from "@/protocol";
import { orielRegionNameKey } from "./orielPage";
import type { OrielParentLink } from "./orielParents";
import type { SelectionPayload } from "./orielSelection";

/**
 * One open modal on the host stack. `node` is an action node whose children are the form and whose
 * `action` and `method` submit it; `prefillUrl`, when set, is fetched once on open to seed the
 * form (a clicked template action carries it; a server-opened chained modal does not, its defaults
 * already built with the record).
 */
export interface OrielModalInstance {
    id: string;
    node: OrielNode;
    prefillUrl?: string;
    // A bulk form modal carries the selection payload getter, merged into the submit body, and the
    // live selection count for :count.
    selection?: () => SelectionPayload;
    count?: number;
    // Run on the success branch of the modal's submit, which is how
    // deselectRecordsAfterCompletion() reaches a bulk form action's selection.
    completed?: () => void;
    // Extra body fields the opener needs on this modal's submit, merged through the
    // form.transform() seam a bulk modal's selection uses; today the create-option correlation
    // token, minted by a select when it opens the modal and echoed by the route.
    submitExtras?: Record<string, unknown>;
    // Marked when a close is requested (a user dismissal, a successful submit, a server close
    // effect). The entry stays on the stack through its OrielModal's exit transition, and close()
    // removes it afterwards, so every close animates alike.
    closing?: boolean;
    // The region the opener sits in, if any, so a reactive modal's re-evaluation names its
    // action's scope.
    region?: string;
    // The modal the opener is drawn inside, whose chain this modal's requests carry.
    parent?: OrielParentLink;
    // The mount pass's answer the modal opens drawn from, so its form sends no open pass of its
    // own.
    mounted?: OrielNode;
    // The control that opened it, which focus returns to on close. reka captures what held focus
    // as the dialog mounts, and a trigger blurred by its own mount pass, or one a row click never
    // focused, held none.
    opener?: HTMLElement;
}

// A single client-side stack, shared by every OrielModalHost and the actions that open modals, the
// module-level pattern OrielToaster uses for its seen set. In practice one host is mounted per
// app.
const stack = ref<OrielModalInstance[]>([]);

let counter = 0;

export interface BulkModalContext {
    selection: () => SelectionPayload;
    count: number;
    completed?: () => void;
}

export interface OrielModals {
    stack: Ref<OrielModalInstance[]>;
    open: (
        node: OrielNode,
        prefillUrl?: string,
        bulk?: BulkModalContext,
        submitExtras?: Record<string, unknown>,
        parent?: OrielParentLink,
        mounted?: OrielNode,
        opener?: HTMLElement,
    ) => string;
    beginClose: (id?: string) => void;
    beginCloseAll: () => void;
    close: (id?: string) => void;
    closeAll: () => void;
}

/**
 * The lifecycle context a modal provides to the OrielForm owning its schema. `close` closes this
 * modal by id, so it survives a flashed openModal in the same response; `keepOpen` holds it open
 * after a successful submit; `processing` mirrors the form's in-flight state so the modal blocks a
 * dismiss mid-submit.
 */
export interface OrielModalContext {
    keepOpen: boolean;
    processing: Ref<boolean>;
    close: () => void;
    // Called on a successful submit before the close decision, so it runs under keepOpen too;
    // cancelParentActions rides this seam.
    succeeded?: () => void;
    // The form lends the modal its values, errors and fill, so an action nested inside can read
    // them as a parent.
    lend?: (form: OrielParentForm) => void;
}

export type OrielParentForm = Pick<OrielParentLink, "state" | "setErrors" | "clearErrors" | "fill">;

export const orielModalKey: InjectionKey<OrielModalContext> = Symbol("oriel-modal");

/**
 * Whether clicking the action opens the modal host rather than firing it: a form, a row's form
 * withheld until the row is named, content with no form, or a modal withheld until a mount pass
 * answers (a refused reader's, which the answer never opens). A confirmation opens its own dialog,
 * so callers ask about it first. Shared by the button and the group item.
 */
export function opensModal(node: OrielNode): boolean {
    return (node.children?.length ?? 0) > 0 || typeof node.props?.record === "string" || (node.slots?.["modal-content"]?.length ?? 0) > 0 || node.props?.opensAfterMount === true;
}

/**
 * The prefill url for a modal action. Opt-in: absent, the modal opens at once on the schema's
 * defaults; the bare marker fetches the action's own url (already row-substituted by the table); a
 * string fetches that url. Shared by the clicked and effect-opened paths.
 */
export function resolvePrefillUrl(node: OrielNode): string | undefined {
    const prefill = modalPrefill(node);

    if (prefill === true) {
        return (node.props as { action?: string } | undefined)?.action;
    }

    if (typeof prefill === "string") {
        return prefill;
    }

    return undefined;
}

/**
 * The literal prefill data on a modal action, or undefined when it prefills by fetching or not at
 * all. One wire key, three readings by type: `true` fetches the action's url, a string fetches
 * that url, an object is the data. So this and resolvePrefillUrl() never both answer for one node.
 */
export function resolvePrefillData(node: OrielNode): Record<string, unknown> | undefined {
    const prefill = modalPrefill(node);

    // Not a bare `typeof === "object"`: an array is an object in JS, and a prefill payload is a
    // keyed bag, not a list.
    if (prefill === null || typeof prefill !== "object" || Array.isArray(prefill)) {
        return undefined;
    }

    return prefill;
}

function modalPrefill(node: OrielNode): boolean | string | Record<string, unknown> | undefined {
    const props = node.props as { modal?: { prefill?: boolean | string | Record<string, unknown> } } | undefined;

    return props?.modal?.prefill;
}

/**
 * The prefill url for a bulk form modal: the same opt-in marker with the selection envelope in the
 * query string. A bulk prefill must tell the server which records to read, and a prefill is a GET,
 * so the envelope travels where a GET carries it: explicit sends `mode=explicit` and one
 * `records[]` per key, and select-all-matching sends `mode=all` and one `deselected[]` per
 * exception, a fixed handful of parameters however many rows are selected.
 *
 * The table's query string rides along through the `withPageQuery()` merge the bulk POST uses, so
 * the server resolves the selection against the search and filters the reader sees. Existing
 * parameters win over inherited ones, and repeated parameters (a `multiple()` filter's) are all
 * kept.
 *
 * The list is a claim: the server re-resolves it through `Table::selectedKeys()`. The URL length
 * ceiling is not defended against: unreachable in `all` mode, and in explicit mode an overflowing
 * selection gets a server rejection that lands in the modal's ordinary prefill-failure state.
 */
export function resolveBulkPrefillUrl(node: OrielNode, selection: SelectionPayload): string | undefined {
    const base = resolvePrefillUrl(node);

    if (base === undefined || typeof window === "undefined") {
        return base;
    }

    const url = new URL(withPageQuery(base), window.location.origin);

    url.searchParams.set("mode", selection.mode);

    const [envelopeKey, keys] =
        selection.mode === "explicit"
            ? (["records[]", selection.records] as const)
            : (["deselected[]", selection.deselected] as const);

    for (const key of keys) {
        url.searchParams.append(envelopeKey, key);
    }

    // Relative when the base was, as every Oriel prefill url is. An absolute url to another origin
    // is returned whole rather than silently rewritten onto this one.
    return url.origin === window.location.origin ? url.pathname + url.search : url.toString();
}

export function useOrielModals(): OrielModals {
    // Read once, in the opener's setup, where its region is provided: the host that draws the
    // modal sits outside every region.
    const region = hasInjectionContext() ? inject(orielRegionNameKey, undefined) : undefined;

    function open(
        node: OrielNode,
        prefillUrl?: string,
        bulk?: BulkModalContext,
        submitExtras?: Record<string, unknown>,
        parent?: OrielParentLink,
        mounted?: OrielNode,
        opener?: HTMLElement,
    ): string {
        const id = `oriel-modal-${(counter += 1)}`;

        stack.value = [
            ...stack.value,
            {
                id,
                node,
                prefillUrl,
                selection: bulk?.selection,
                count: bulk?.count,
                completed: bulk?.completed,
                submitExtras,
                region: region ?? parent?.region,
                parent,
                mounted,
                opener,
            },
        ];

        return id;
    }

    // No id closes the top of the stack (a submit closes the modal it came from); an id closes
    // that modal.
    function close(id?: string): void {
        if (id === undefined) {
            stack.value = stack.value.slice(0, -1);

            return;
        }

        stack.value = stack.value.filter((modal) => modal.id !== id);
    }

    // Begins an animated close of one modal (a server close-modal effect): marks it closing so its
    // OrielModal runs the same exit transition as a user dismissal, and close() removes it
    // afterwards. No id targets the top of the stack, as with close().
    function beginClose(id?: string): void {
        const targetId = id ?? stack.value.at(-1)?.id;

        if (targetId === undefined) {
            return;
        }

        stack.value = stack.value.map((modal) => (modal.id === targetId ? { ...modal, closing: true } : modal));
    }

    // Begins an animated close of every open modal (a server close-all effect): each plays its
    // exit transition before close() removes it.
    function beginCloseAll(): void {
        stack.value = stack.value.map((modal) => ({ ...modal, closing: true }));
    }

    // Empties the stack outright with no transition: the programmatic hard reset (a route change,
    // a test teardown), distinct from the animated beginCloseAll().
    function closeAll(): void {
        stack.value = [];
    }

    return { stack, open, beginClose, beginCloseAll, close, closeAll };
}
