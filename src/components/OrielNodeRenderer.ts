import type { Component, PropType, VNode, VNodeChild } from "vue";
import { defineComponent, h, inject, provide, shallowRef, watch } from "vue";
import { provideDirection } from "@/composables/orielDirection";
import { orielFieldOwnerKey } from "@/composables/orielFieldOwner";
import { orielFormKey } from "@/composables/orielForm";
import { orielNodeHoldKey } from "@/composables/orielNodeHold";
import { childKeys } from "@/lib/childKeys";
import { chunksReady, lazyState, preloadTree, type OrielLazyState } from "@/lib/lazyComponent";
import type { OrielNode } from "@/protocol";
import { isDev } from "@/protocol";
import type { OrielRegistry } from "@/registry";
import { defaultRegistry, registryKey } from "@/registry";

/**
 * Props the resolved component declares, or null when it declares none (functional or attrs-based
 * components). With a declaration, wire props outside it are dropped (renderers must ignore
 * unknown props), so they never fall through as DOM attributes; without one, all wire props pass
 * through.
 */
function declaredPropNames(component: Component): string[] | null {
    const props = (component as { props?: unknown }).props;

    if (props === null || props === undefined) {
        return null;
    }

    if (Array.isArray(props)) {
        return props as string[];
    }

    if (typeof props === "object") {
        return Object.keys(props);
    }

    return null;
}

/**
 * The production notice's copy and surface. Hard-coded English, unlike the orphan-errors notice,
 * whose copy rides `translations.orphanErrors` on the always-present Form node: this notice fires
 * precisely when a node's type is unknown, so no component carried a translated string. A consumer
 * needing it localised registers a component for the type, which is the fix anyway. The classes
 * are the orphan notice's, minus its list's flex column.
 */
const UNRENDERABLE_MESSAGE = "Part of this page could not be displayed.";

const UNRENDERABLE_CLASS =
    "rounded-md border border-destructive/50 bg-destructive/10 p-3 text-sm text-destructive";

function isRenderableNode(value: unknown): value is OrielNode {
    return (
        typeof value === "object"
        && value !== null
        && typeof (value as { type?: unknown }).type === "string"
    );
}


const OrielNodeRenderer = defineComponent({
    name: "OrielNodeRenderer",
    props: {
        node: { type: Object as PropType<OrielNode>, required: true },
    },
    setup(props) {
        const injected = inject(registryKey, undefined);

        const registry = () => injected?.value ?? defaultRegistry();
        // The chunks for every lazy type in the tree are requested as soon as the tree is known.
        // What comes back is the family chunks the drawn node carries: while one is in flight the
        // position keeps drawing what it drew (nothing, the first time), so a page never draws a
        // placeholder it is about to replace (ADR-0175).
        const preload = (node: OrielNode) => preloadTree(node, (type) => registry().resolve(type));

        const shown = shallowRef<OrielNode | null>(null);
        let needed = preload(props.node);
        let kept: OrielNode | null = null;
        let decide: ((next: OrielNode, previous: OrielNode) => boolean) | null = null;

        // The node this position draws now: the wanted one once its chunks are ready, else the last drawn.
        const present = (): OrielNode => (chunksReady(needed) ? (shown.value ?? props.node) : (kept ?? props.node));

        // Sync, so the choice is made before the new node draws; a later flush would paint the
        // rebuilt node for a frame, the flash the hold prevents.
        watch(
            () => props.node,
            (next, previous) => {
                const current = shown.value ?? previous;

                shown.value = decide !== null && decide(next, previous) ? current : null;
                needed = preload(shown.value ?? next);
            },
            { flush: "sync" },
        );

        // Provided by every position; only the component drawn directly here reads it, since each
        // component's nearest provider is its own position's renderer.
        provide(orielNodeHoldKey, {
            drawn: present,
            show: (node) => {
                shown.value = node;
                needed = preload(node ?? props.node);
            },
            keep: (next) => {
                decide = next;
            },
        });

        const parentField = inject(orielFieldOwnerKey, undefined);
        const form = inject(orielFormKey, undefined);

        provide(orielFieldOwnerKey, {
            owner: () => parentField?.slotOwner(),
            slotOwner: () => {
                const node = present();
                const name = node.props?.name;

                // A group hands its members its own owner, at any depth (v5 prepareActionGroup()).
                if (node.type === "action-group") {
                    return parentField?.slotOwner();
                }

                return registry().fieldDefault(node.type) !== undefined && typeof name === "string" ? { name, form } : undefined;
            },
        });

        provideDirection();

        // .value is read inside the render function so a swapped registry re-renders the tree.
        return () => {
            if (chunksReady(needed)) {
                kept = shown.value ?? props.node;

                return renderNode(kept, registry());
            }

            return kept === null ? null : renderNode(kept, registry());
        };
    },
});

function renderChildren(children: OrielNode[]): VNode[] {
    const drawn = children.filter((child) => {
        if (isRenderableNode(child)) {
            return true;
        }

        console.warn("[oriel] Ignoring a malformed child node in the tree.");

        return false;
    });
    const keys = childKeys(drawn);

    return drawn.map((child, index) => h(OrielNodeRenderer, { node: child, key: keys[index] }));
}

/**
 * What a lazy member draws until its chunk is loaded: the notice after a failure, else the
 * placeholder, which requests the chunk.
 */
export function drawUnloaded(lazy: OrielLazyState, node: OrielNode): VNodeChild {
    if (lazy.failed.value) {
        // The chunk failed (offline, or a deploy replaced it): the same notice as an unknown
        // type, in place of the control, and the rest of the page stands.
        return h("div", { role: "alert", class: UNRENDERABLE_CLASS, "data-slot": "oriel-unloadable-node" }, UNRENDERABLE_MESSAGE);
    }

    void lazy.load();

    return lazy.placeholder(node, () => (Array.isArray(node.children) ? renderChildren(node.children) : []));
}

function renderNode(node: OrielNode, registry: OrielRegistry): VNodeChild {
    if (!isRenderableNode(node)) {
        console.warn('[oriel] Ignoring a malformed node (expected an object with a string "type").');

        return null;
    }

    let component = registry.resolve(node.type);
    const lazy = lazyState(component);

    if (lazy !== undefined) {
        // Read inside the render function, so every position drawing the type redraws when it lands.
        const loaded = lazy.loaded.value;

        if (loaded === undefined) {
            return drawUnloaded(lazy, node);
        }

        component = loaded;
    }

    if (component === undefined) {
        // Development shows a visible fallback and production logs; production also shows a
        // notice, because a log is invisible to a reader and an unknown or misspelled type would
        // otherwise make the node disappear. Children are never rendered: they may be slot
        // fragments meaningless without the type's semantics.
        console.warn(`[oriel] Unknown component type "${node.type}".`);

        // Development names the type, which a developer needs. Production says something true and
        // names nothing: a wire type is a developer's identifier, often an application's own
        // namespace, and belongs in a reader's page no more than a stack trace. The console.warn
        // above carries it in both modes.
        return isDev()
            ? h(
                "div",
                { "data-oriel-unknown-type": node.type },
                `Unknown Oriel component: ${node.type}`,
            )
            : h(
                "div",
                {
                    // role=alert, as for the orphan-errors notice: the same class of failure said
                    // to the same reader, announced wherever it lands.
                    role: "alert",
                    class: UNRENDERABLE_CLASS,
                    "data-slot": "oriel-unrenderable-node",
                },
                UNRENDERABLE_MESSAGE,
            );
    }

    const declared = declaredPropNames(component);
    const wireProps =
        typeof node.props === "object" && node.props !== null && !Array.isArray(node.props)
            ? node.props
            : {};
    const componentProps: Record<string, unknown> = {};

    for (const [name, value] of Object.entries(wireProps)) {
        if (declared === null || declared.includes(name)) {
            componentProps[name] = value;
        }
    }

    // Structural components (OrielForm) that must read their own wire subtree opt in with a static
    // `orielReceivesNode` and receive the raw node. It is not a wire prop, so it is injected after
    // prop filtering.
    if ((component as { orielReceivesNode?: boolean }).orielReceivesNode === true) {
        componentProps.node = node;
    }

    const toChildVNodes = (children: OrielNode[]) => () => renderChildren(children);

    const slots: Record<string, () => VNodeChild> = {};

    if (Array.isArray(node.children) && node.children.length > 0) {
        slots.default = toChildVNodes(node.children);
    }

    for (const [name, children] of Object.entries(node.slots ?? {})) {
        // "default" is forbidden in the slots map (default content is always children); the
        // tolerant runtime skips it rather than let hostile input clobber the default slot.
        if (name === "default" || !Array.isArray(children) || children.length === 0) {
            continue;
        }

        slots[name] = toChildVNodes(children);
    }

    return h(component, componentProps, slots);
}

export default OrielNodeRenderer;
