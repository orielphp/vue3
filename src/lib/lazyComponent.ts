import type { Component, ShallowRef, VNodeChild } from "vue";
import { defineComponent, h, markRaw, shallowRef } from "vue";
import type { OrielNode } from "@/protocol";

/** What a lazy registry entry draws while its chunk is in flight: a box the size of the final one. */
export type OrielLazyPlaceholder = (node: OrielNode) => VNodeChild;

export interface OrielLazyState {
    /** Starts the import, or returns the one in flight; a failed import is retried by the next call. */
    load: () => Promise<void>;
    loaded: ShallowRef<Component | undefined>;
    failed: ShallowRef<boolean>;
    placeholder: OrielLazyPlaceholder;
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
export function lazyComponent(loader: () => Promise<{ default: Component }>, placeholder: OrielLazyPlaceholder): Component {
    const loaded = shallowRef<Component | undefined>();
    const failed = shallowRef(false);
    let pending: Promise<void> | undefined;

    const load = (): Promise<void> => {
        if (loaded.value !== undefined) {
            return Promise.resolve();
        }

        if (pending === undefined) {
            failed.value = false;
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

    lazyStates.set(component, { load, loaded, failed, placeholder });

    return component;
}

export function lazyState(component: Component | undefined): OrielLazyState | undefined {
    return component === undefined ? undefined : lazyStates.get(component);
}

const walked = new WeakSet<object>();

/**
 * Requests the chunk of every lazy type in a tree the moment the tree is known, so a node in a
 * closed modal, an inactive tab or a later wizard step is ready when it is drawn. Each object is
 * walked once, so a subtree already seen costs nothing when its own renderer draws.
 */
export function preloadTree(value: unknown, resolve: (type: string) => Component | undefined): void {
    if (typeof value !== "object" || value === null || walked.has(value)) {
        return;
    }

    walked.add(value);

    if (Array.isArray(value)) {
        for (const item of value) {
            preloadTree(item, resolve);
        }

        return;
    }

    const type = (value as { type?: unknown }).type;

    if (typeof type === "string") {
        void lazyState(resolve(type))?.load();
    }

    for (const child of Object.values(value)) {
        preloadTree(child, resolve);
    }
}
