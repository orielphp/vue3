import type { InjectionKey } from "vue";

/**
 * ADR-0113: an action nested inside a modal carries what the reader has typed in the modals it is
 * drawn inside, its chain. Each open modal is one link, pointing at the modal it was opened from.
 * The chain follows the opener rather than the stack, so a modal opened beside another through a
 * click-through modal is never in its chain.
 */
export interface OrielParentLink {
    // The action's key. A link without one is skipped: no request can name it.
    key: string | undefined;
    // The modal form's current values as its submit would post them, or an empty map with no form.
    state: () => Record<string, unknown>;
    setErrors: (errors: Record<string, string>) => void;
    clearErrors: () => void;
    fill: (values: Record<string, unknown>) => void;
    // False from the moment the modal starts closing, through its exit transition.
    isOpen: () => boolean;
    parent: OrielParentLink | undefined;
    // The region the modal was opened from, which a modal it opens keeps: the host sits outside
    // every region.
    region?: string;
    // The action's arguments, sealed by the server; its entry carries them on the request path.
    arguments?: string;
}

/** The link of the modal a component is drawn inside. */
export const orielParentKey: InjectionKey<OrielParentLink> = Symbol("oriel-parent");

/** The request body member the chain rides, `MountedAction::REQUEST_KEY`. */
export const PARENTS_KEY = "_oriel_parents";

export interface ParentEntry {
    key: string;
    state: Record<string, unknown>;
    arguments?: string;
}

/** Every keyed link from `link` up, nearest first: the list the server indexes its errors by. */
export function keyedLinks(link: OrielParentLink | undefined): OrielParentLink[] {
    const links: OrielParentLink[] = [];

    for (let current = link; current !== undefined; current = current.parent) {
        if (current.key !== undefined) {
            links.push(current);
        }
    }

    return links;
}

/**
 * The chain as it rides a request. Only the request path carries each parent's sealed arguments,
 * since its handler reads them; the page resolves them from its own schema (ADR-0117).
 */
export function parentPayload(links: OrielParentLink[], withArguments = false): ParentEntry[] {
    return links.map((link) => ({
        key: link.key as string,
        state: link.state(),
        ...(withArguments && link.arguments !== undefined ? { arguments: link.arguments } : {}),
    }));
}

const PARENT_ERROR = /^_oriel_parents\.(\d+)\.(.+)$/;

/**
 * Hands each `_oriel_parents.{i}.{field}` error to the i-th link's form, and returns the keys it
 * handed on, so the caller can drop them from its own errors. The summary under `_oriel_parents`
 * stays with the caller.
 */
export function routeParentErrors(errors: Record<string, string | undefined>, links: OrielParentLink[]): string[] {
    const perLink = new Map<number, Record<string, string>>();
    const routed: string[] = [];

    for (const [key, message] of Object.entries(errors)) {
        const match = PARENT_ERROR.exec(key);
        const link = match === null ? undefined : links[Number(match[1])];

        if (match === null || link === undefined || message === undefined) {
            continue;
        }

        const index = Number(match[1]);

        perLink.set(index, { ...(perLink.get(index) ?? {}), [match[2] as string]: message });
        routed.push(key);
    }

    for (const [index, linkErrors] of perLink) {
        links[index]?.setErrors(linkErrors);
    }

    return routed;
}

// The open modals' links, and the chain the last request carried, for the fill effect: it names
// its target by key, and a key is not unique across modals opened beside each other.
const open = new Set<OrielParentLink>();
let dispatched: OrielParentLink[] = [];

/** Called as a request leaves, with the chain it carries (none included): its answer may fill one. */
export function noteDispatch(links: OrielParentLink[]): void {
    dispatched = links;
}

export function registerOpenLink(link: OrielParentLink): () => void {
    open.add(link);

    return () => {
        open.delete(link);
    };
}

/** The fill-modal effect: fills the open modal with that key in the last request's chain. */
export function fillOpenModal(target: string | undefined, values: Record<string, unknown> | undefined): boolean {
    let filled = false;

    for (const link of dispatched) {
        if (target !== undefined && link.key === target && open.has(link)) {
            link.fill(values ?? {});
            filled = true;
        }
    }

    return filled;
}
