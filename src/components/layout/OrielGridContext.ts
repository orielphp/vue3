import type { PropType, VNodeChild } from "vue";
import { defineComponent, h } from "vue";
import { columnSpanClasses, gridColumnsClasses } from "@/lib/gridClasses";
import OrielNodeRenderer from "@/components/OrielNodeRenderer";
import type { OrielNode } from "@/protocol";

/**
 * The shared grid region of the ADR-0028 containers (grid, section content,
 * fieldset content). Internal only: never registered, never exported. It
 * renders the container's child nodes itself, wrapping each in a div carrying
 * that node's columnSpan classes, because the span belongs to the grid item
 * and only the raw wire node knows its own span.
 */
export default defineComponent({
    name: "OrielGridContext",
    props: {
        nodes: { type: Array as PropType<OrielNode[]>, required: true },
        columns: { type: [Number, Object] as PropType<number | Record<string, unknown>>, default: undefined },
        defaultColumns: { type: Number, required: true },
    },
    setup(props) {
        return (): VNodeChild =>
            h(
                "div",
                { class: ["grid gap-4", ...gridColumnsClasses(props.columns, props.defaultColumns)] },
                props.nodes.map((child) => {
                    const span = columnSpanClasses(child.props?.columnSpan);

                    return h(
                        "div",
                        { key: child.key, class: span.length > 0 ? span : undefined },
                        [h(OrielNodeRenderer, { node: child, key: child.key })],
                    );
                }),
            );
    },
});
