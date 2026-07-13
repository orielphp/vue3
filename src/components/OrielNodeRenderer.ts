import type { Component, PropType, VNodeChild } from "vue";
import { defineComponent, h, inject } from "vue";
import type { OrielNode } from "../protocol";
import { isDev } from "../protocol";
import type { OrielRegistry } from "../registry";
import { defaultRegistry, registryKey } from "../registry";

/**
 * Props the resolved component declares. Wire props outside this set are
 * dropped per ADR-0002 (renderers MUST ignore unknown props); filtering
 * here keeps them from falling through as DOM attributes.
 */
function declaredPropNames(component: Component): string[] {
    const props = (component as { props?: unknown }).props;

    if (Array.isArray(props)) {
        return props as string[];
    }

    if (props !== null && typeof props === "object") {
        return Object.keys(props);
    }

    return [];
}

const OrielNodeRenderer = defineComponent({
    name: "OrielNodeRenderer",
    props: {
        node: { type: Object as PropType<OrielNode>, required: true },
    },
    setup(props) {
        const registry = inject(registryKey, undefined) ?? defaultRegistry();

        return () => renderNode(props.node, registry);
    },
});

function renderNode(node: OrielNode, registry: OrielRegistry): VNodeChild {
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
    const componentProps: Record<string, unknown> = {};

    for (const [name, value] of Object.entries(node.props ?? {})) {
        if (declared.includes(name)) {
            componentProps[name] = value;
        }
    }

    const toChildVNodes = (children: OrielNode[]) => () =>
        children.map((child) => h(OrielNodeRenderer, { node: child, key: child.key }));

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
