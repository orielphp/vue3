import type { Component, ShallowRef, VNode, VNodeChild } from "vue";
import { defineComponent, h, markRaw, shallowRef } from "vue";
import type { OrielNode } from "@/protocol";

/**
 * What a lazy registry entry draws while its chunk is in flight: a box the size of the final one.
 * `children` draws the node's own children through the node renderer, for a container whose box is
 * its content.
 */
export type OrielLazyPlaceholder = (node: OrielNode, children: () => VNode[]) => VNodeChild;

/**
 * How long a tree that carries a family holds its draw for the family's chunk. Past it the tree
 * draws with the placeholders, so a slow network shows reserved boxes rather than nothing.
 */
export const LAZY_HOLD_BOUND_MS = 3000;

export interface OrielLazyState {
    /** Starts the import, or returns the one in flight; a failed import is retried by the next call. */
    load: () => Promise<void>;
    loaded: ShallowRef<Component | undefined>;
    failed: ShallowRef<boolean>;
    /** Set once a hold has waited LAZY_HOLD_BOUND_MS: nothing holds for this chunk again until a new attempt. */
    expired: ShallowRef<boolean>;
    placeholder: OrielLazyPlaceholder;
    /** False for a chunk too heavy to fetch before it is drawn (see preloadTree()). */
    preload: boolean;
    /** True for a family chunk: a tree that carries it holds its draw until the chunk lands (see chunksReady()). */
    hold: boolean;
}

const lazyStates = new WeakMap<object, OrielLazyState>();
const inFlight = new Set<Promise<void>>();

/** Settles once no lazy chunk is in flight, so a caller can act on the drawn components. */
export async function lazyLoadsSettled(): Promise<void> {
    while (inFlight.size > 0) {
        await Promise.all(inFlight);
    }
}

/**
 * A registry component whose code arrives in its own chunk. The returned value is an ordinary
 * component (drawn directly, it renders nothing until loaded and then the real one), but the node
 * renderer recognises it: it draws the placeholder while the chunk is in flight and, once loaded,
 * resolves to the real component, so prop filtering and `orielReceivesNode` see the real one and a
 * second use draws synchronously.
 */
export function lazyComponent(loader: () => Promise<{ default: Component }>, placeholder: OrielLazyPlaceholder, { preload = true, hold = false } = {}): Component {
    const loaded = shallowRef<Component | undefined>();
    const failed = shallowRef(false);
    const expired = shallowRef(false);
    let pending: Promise<void> | undefined;

    const load = (): Promise<void> => {
        if (loaded.value !== undefined) {
            return Promise.resolve();
        }

        if (pending === undefined) {
            failed.value = false;
            expired.value = false;
            pending = loader().then(
                (module) => {
                    loaded.value = markRaw(module.default);
                },
                (error: unknown) => {
                    // Cleared, so the next tree that carries the type asks again.
                    pending = undefined;
                    failed.value = true;
                    console.error("[oriel] A component's code could not be loaded.", error);
                },
            );

            const settling = pending;

            inFlight.add(settling);
            void settling.then(() => inFlight.delete(settling));

            if (hold) {
                const timer = setTimeout(() => {
                    expired.value = true;
                }, LAZY_HOLD_BOUND_MS);

                void settling.then(() => clearTimeout(timer));
            }
        }

        return pending;
    };

    const component = defineComponent({
        name: "OrielLazy",
        inheritAttrs: false,
        setup(_, { attrs, slots }) {
            void load();

            return () => (loaded.value === undefined ? null : h(loaded.value, attrs, slots));
        },
    });

    lazyStates.set(component, { load, loaded, failed, expired, placeholder, preload, hold });

    return component;
}

export function lazyState(component: Component | undefined): OrielLazyState | undefined {
    return component === undefined ? undefined : lazyStates.get(component);
}

/**
 * A family: components that share one chunk. The loader runs once however many members a tree
 * carries, and the chunk landing makes every member drawable at once, so a member nested in
 * another (a field in a form) draws with no second wait. Each member is an ordinary lazyComponent,
 * and a tree that carries one holds its draw until the chunk lands.
 */
export function lazyFamily<Members extends Record<string, Component>>(load: () => Promise<Members>) {
    let pending: Promise<Members> | undefined;
    const adopters: Array<(members: Members) => void> = [];

    const once = (): Promise<Members> => {
        pending ??= load().then(
            (members) => {
                for (const adopt of adopters) {
                    adopt(members);
                }

                return members;
            },
            (error: unknown) => {
                // Cleared, so the next member asked for tries the chunk again.
                pending = undefined;

                throw error;
            },
        );

        return pending;
    };

    return (key: keyof Members & string, placeholder: OrielLazyPlaceholder): Component => {
        const component = lazyComponent(() => once().then((members) => ({ default: members[key] as Component })), placeholder, { hold: true });
        const { loaded } = lazyState(component) as OrielLazyState;

        adopters.push((members) => {
            loaded.value ??= markRaw(members[key] as Component);
        });

        return component;
    };
}

/** True once every family chunk a tree carries has landed, failed (the failure notice draws) or waited its bound. */
export function chunksReady(states: OrielLazyState[]): boolean {
    return states.every((state) => state.loaded.value !== undefined || state.failed.value || state.expired.value);
}

const NONE: OrielLazyState[] = [];
const carried = new WeakMap<object, OrielLazyState[]>();

/**
 * Requests the chunk of every lazy type in a tree the moment the tree is known, so a node in a
 * closed modal, an inactive tab or a later wizard step is ready when it is drawn. A type that opts
 * out (the rich editor, whose chunk carries Tiptap) loads when it is drawn instead, so a page whose
 * editor sits in a modal nobody opened does not fetch it at paint. Each object is walked once, so
 * a subtree already seen costs nothing when its own renderer draws.
 *
 * Returns the family chunks the tree carries, for the caller to hold its draw on (chunksReady()).
 */
export function preloadTree(value: unknown, resolve: (type: string) => Component | undefined): OrielLazyState[] {
    if (typeof value !== "object" || value === null) {
        return NONE;
    }

    const known = carried.get(value);

    if (known !== undefined) {
        return known;
    }

    // Set before the walk, so a cycle ends.
    carried.set(value, NONE);

    const found = new Set<OrielLazyState>();

    if (!Array.isArray(value)) {
        const type = (value as { type?: unknown }).type;
        const state = typeof type === "string" ? lazyState(resolve(type)) : undefined;

        if (state?.preload === true) {
            void state.load();
        }

        if (state?.hold === true) {
            found.add(state);
        }
    }

    for (const child of Object.values(value)) {
        for (const state of preloadTree(child, resolve)) {
            found.add(state);
        }
    }

    const result = found.size === 0 ? NONE : [...found];

    carried.set(value, result);

    return result;
}
