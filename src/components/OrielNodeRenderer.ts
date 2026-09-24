import type { Component, PropType, VNodeChild } from "vue";
import { defineComponent, h, inject, provide, shallowRef, watch } from "vue";
import { orielNodeHoldKey } from "@/composables/orielNodeHold";
import type { OrielNode } from "@/protocol";
import { isDev } from "@/protocol";
import type { OrielRegistry } from "@/registry";
import { defaultRegistry, registryKey } from "@/registry";

/**
 * Props the resolved component declares, or null when it declares none
 * (functional or attrs-based components). With a declaration, wire props
 * outside it are dropped per ADR-0002 (renderers MUST ignore unknown
 * props) so they never fall through as DOM attributes; without one,
 * "unknown" is undecidable and all wire props pass through.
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
 * The production notice's copy and surface (ADR-0077 D4).
 *
 * HARD-CODED ENGLISH, unlike its sibling in the ADR-0074 family, and the
 * asymmetry is forced rather than chosen. The orphan notice's copy rides
 * `translations.orphanErrors` because a Form node is always on the wire to
 * carry it; this notice fires precisely when a node's TYPE is unknown, so
 * there is no component to have carried a translated string and no wire key
 * that could hold one without the server predicting its own renderer's gaps.
 * D4 scoped this member protocol-free for that reason. A consumer needing it
 * localised registers its own component for the type, which is the fix anyway.
 *
 * The classes are the orphan notice's own, minus the flex column it needs for
 * a list: one message, so one paragraph's worth of box.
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

        const shown = shallowRef<OrielNode | null>(null);
        let decide: ((next: OrielNode, previous: OrielNode) => boolean) | null = null;

        // Sync, so the choice is made before the new node draws: a later flush
        // would paint the rebuilt node for a frame, which is the flash the hold
        // exists to prevent.
        watch(
            () => props.node,
            (next, previous) => {
                const current = shown.value ?? previous;

                shown.value = decide !== null && decide(next, previous) ? current : null;
            },
            { flush: "sync" },
        );

        // Provided by every position; only the component drawn directly here
        // reads it, because the nearest provider of each component is its own
        // position's renderer.
        provide(orielNodeHoldKey, {
            drawn: () => shown.value ?? props.node,
            show: (node) => {
                shown.value = node;
            },
            keep: (next) => {
                decide = next;
            },
        });

        // .value is read inside the render function so a swapped registry
        // re-renders the tree.
        return () => renderNode(shown.value ?? props.node, injected?.value ?? defaultRegistry());
    },
});

function renderNode(node: OrielNode, registry: OrielRegistry): VNodeChild {
    if (!isRenderableNode(node)) {
        console.warn('[oriel] Ignoring a malformed node (expected an object with a string "type").');

        return null;
    }

    const component = registry.resolve(node.type);

    if (component === undefined) {
        // ADR-0002 gave development a visible fallback and production a log.
        // ADR-0077 D4 closed the other half of that: a log is invisible to a
        // READER, so an unregistered or misspelled type made the node
        // DISAPPEAR in production, which is ADR-0074's own motivating shape —
        // "the page drew nothing" — reached by a different route. ADR-0074's
        // instrument cannot see it, because that notice is scoped to
        // validation error keys against rendered field names.
        //
        // Children are still never rendered: they may be slot fragments that
        // are meaningless without the type's semantics.
        console.warn(`[oriel] Unknown component type "${node.type}".`);

        // WHAT EACH MODE SAYS, and the split is the existing isDev() one
        // rather than a new switch. Development keeps naming the type, which
        // is what it has always done and what a developer needs. Production
        // says something true to a reader and names nothing: a wire type is a
        // developer's identifier, often an application's own namespace, and
        // it belongs in a reader's page no more than a stack trace does. The
        // console.warn above carries it in BOTH modes, so nothing is lost for
        // whoever is debugging the incident.
        return isDev()
            ? h(
                "div",
                { "data-oriel-unknown-type": node.type },
                `Unknown Oriel component: ${node.type}`,
            )
            : h(
                "div",
                {
                    // role=alert, as ADR-0074 D6 chose for the orphan notice:
                    // this is the same class of failure said to the same
                    // reader, and it must announce wherever it lands in the
                    // tree, since a node can be anywhere.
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

    // Structural components (e.g. OrielForm) that must read their own wire
    // subtree opt in with a static `orielReceivesNode` and receive the raw
    // node. It is not a wire prop, so it is injected after prop filtering.
    if ((component as { orielReceivesNode?: boolean }).orielReceivesNode === true) {
        componentProps.node = node;
    }

    const toChildVNodes = (children: OrielNode[]) => () =>
        children
            .filter((child) => {
                if (isRenderableNode(child)) {
                    return true;
                }

                console.warn("[oriel] Ignoring a malformed child node in the tree.");

                return false;
            })
            .map((child) => h(OrielNodeRenderer, { node: child, key: child.key }));

    const slots: Record<string, () => VNodeChild> = {};

    if (Array.isArray(node.children) && node.children.length > 0) {
        slots.default = toChildVNodes(node.children);
    }

    for (const [name, children] of Object.entries(node.slots ?? {})) {
        // "default" is forbidden in the slots map (default content is
        // always children); tolerant runtime skips it rather than letting
        // hostile input clobber the default slot.
        if (name === "default" || !Array.isArray(children) || children.length === 0) {
            continue;
        }

        slots[name] = toChildVNodes(children);
    }

    return h(component, componentProps, slots);
}

export default OrielNodeRenderer;
