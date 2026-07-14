import type { Component, PropType, VNodeChild } from "vue";
import { defineComponent, h, inject } from "vue";
import type { OrielNode } from "../protocol";
import { isDev } from "../protocol";
import type { OrielRegistry } from "../registry";
import { defaultRegistry, registryKey } from "../registry";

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

        // .value is read inside the render function so a swapped registry
        // re-renders the tree.
        return () => renderNode(props.node, injected?.value ?? defaultRegistry());
    },
});

function renderNode(node: OrielNode, registry: OrielRegistry): VNodeChild {
    if (!isRenderableNode(node)) {
        console.warn('[oriel] Ignoring a malformed node (expected an object with a string "type").');

        return null;
    }

    const component = registry.resolve(node.type);

    if (component === undefined) {
        // ADR-0002: visible fallback in development, log in production.
        // Children are never rendered: they may be slot fragments that are
        // meaningless without the type's semantics.
        console.warn(`[oriel] Unknown component type "${node.type}".`);

        return isDev()
            ? h(
                "div",
                { "data-oriel-unknown-type": node.type },
                `Unknown Oriel component: ${node.type}`,
            )
            : null;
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
