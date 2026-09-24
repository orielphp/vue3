import type { InjectionKey, Ref } from "vue";
import { getCurrentInstance, inject, ref } from "vue";
import { withPageQuery } from "@/lib/bulkActions";
import type { OrielNode } from "@/protocol";
import { orielRegionNameKey } from "./orielPage";
import type { SelectionPayload } from "./orielSelection";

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
    // A bulk form modal (ADR-0026) carries the selection payload getter, merged
    // into the submit body, and the live selection count for the :count token.
    selection?: () => SelectionPayload;
    count?: number;
    // ADR-0040 T2: run on the success branch of the modal's submit, which is how
    // deselectRecordsAfterCompletion() reaches a bulk FORM action's selection.
    completed?: () => void;
    // Extra body fields the OPENER needs on this modal's submit, merged through
    // the same form.transform() seam a bulk modal's selection uses. Today the
    // only one is the ADR-0046 create-option correlation token, which a select
    // mints when it opens the modal and the route echoes back.
    submitExtras?: Record<string, unknown>;
    // Marked when a close has been requested (a user dismissal, a successful
    // submit, or a server close effect). The entry stays on the stack through
    // its OrielModal's exit transition and close() removes it once the
    // transition completes, so every close animates identically (ADR-0018 unified close amendment).
    closing?: boolean;
    // The ADR-0039 region the opener sits in, if any, so a reactive modal's
    // re-evaluation can name the scope its action lives in (ADR-0102).
    region?: string;
}

// A single client-side stack, shared by every OrielModalHost and by the actions
// that open modals, the same module-level pattern OrielToaster uses for its seen
// set. In practice one host is mounted per app.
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
    ) => string;
    beginClose: (id?: string) => void;
    beginCloseAll: () => void;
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
    // Called on a successful submit BEFORE the close decision, so it runs under
    // keepOpen too (ADR-0040 T2, and the seam cancelParentActions rides).
    succeeded?: () => void;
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
 * The literal prefill data on a modal action (ADR-0065 D1), or undefined when
 * this action prefills by fetching or not at all.
 *
 * One wire key, three readings, discriminated by TYPE: `true` fetches the
 * action's own url, a string fetches that url, an object IS the data. That is why
 * this and resolvePrefillUrl() can never both answer for the same node, and why
 * "a literal beside a url" is not a state the client has to arbitrate: the server
 * held one value in one setter, so only one of the two can be present.
 */
export function resolvePrefillData(node: OrielNode): Record<string, unknown> | undefined {
    const prefill = modalPrefill(node);

    // Deliberately not `typeof === "object"`: an array is an object in JS, and a
    // prefill payload is a keyed bag of field values rather than a list.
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
 * The prefill url for a BULK form modal (ADR-0050 D1): the same opt-in marker,
 * with the ADR-0022 D5 selection envelope appended to the query string.
 *
 * This is the whole of the feature on the client. A bulk prefill has to tell the
 * server WHICH records to read, and a prefill is a GET (ADR-0018 D3), so the
 * envelope travels where a GET can carry it. Both modes ride: explicit sends
 * `mode=explicit` plus one `records[]` per key, and select-all-matching sends
 * `mode=all` plus one `deselected[]` per exception, which is the mode that makes
 * this feature possible at all, since it is a fixed handful of parameters no
 * matter how many rows are selected.
 *
 * The table's own query string rides along too, through the same
 * `withPageQuery()` merge the bulk POST uses (`fireOrielBulkAction`), so the
 * server resolves the selection against the search and filters the reader is
 * actually looking at. Existing parameters win over inherited ones, so a prefill
 * url that names something itself keeps it. The merge moved into the shared
 * helper on 2026-09-16: the loop that used to live here asked `has()` INSIDE
 * itself, which turns true after the first append, so a `multiple()` filter's
 * repeated parameters lost every value but the first and the modal prefilled
 * from a narrower set than the reader had chosen.
 *
 * Nothing here trusts the client. The list is a CLAIM: the server re-resolves it
 * through `Table::selectedKeys()`, which holds it to existence, the search, the
 * filters and the selectability predicate.
 *
 * The URL length ceiling is real and is not defended against here. In `all` mode
 * it is unreachable in practice; in explicit mode a reader who has hand-ticked
 * enough rows to overflow it gets a server rejection, which lands in the modal's
 * ordinary prefill-failure state with an ADR-0035-classified message, the same
 * state any other failed prefill reaches.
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

    // Relative when the base was relative, which every Oriel prefill url is. An
    // absolute url to another origin is returned whole rather than silently
    // rewritten onto this one.
    return url.origin === window.location.origin ? url.pathname + url.search : url.toString();
}

export function useOrielModals(): OrielModals {
    // Read once, in the opener's own setup, because that is where its region is
    // provided: the host that draws the modal sits outside every region.
    const region = getCurrentInstance() ? inject(orielRegionNameKey, undefined) : undefined;

    function open(
        node: OrielNode,
        prefillUrl?: string,
        bulk?: BulkModalContext,
        submitExtras?: Record<string, unknown>,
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
                region,
            },
        ];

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

    // Begins an animated close of one modal (a server close-modal effect,
    // ADR-0018 D1): marks it closing so its OrielModal runs the same exit
    // transition as a user dismissal, and close() removes it once the
    // transition completes, rather than splicing it out instantly (ADR-0018
    // unified close amendment). No id targets the top of the stack, matching close().
    function beginClose(id?: string): void {
        const targetId = id ?? stack.value.at(-1)?.id;

        if (targetId === undefined) {
            return;
        }

        stack.value = stack.value.map((modal) => (modal.id === targetId ? { ...modal, closing: true } : modal));
    }

    // Begins an animated close of every open modal (a server close-all-modals
    // effect): each entry is marked closing and plays its exit transition
    // before close() removes it, rather than emptying the stack instantly
    // (ADR-0018 unified close amendment).
    function beginCloseAll(): void {
        stack.value = stack.value.map((modal) => ({ ...modal, closing: true }));
    }

    // Empties the stack outright, with no transition: the programmatic hard
    // reset (a route change, a test teardown), distinct from the animated
    // beginCloseAll() a user or a server effect triggers.
    function closeAll(): void {
        stack.value = [];
    }

    return { stack, open, beginClose, beginCloseAll, close, closeAll };
}
