import type { PropType, VNodeChild } from "vue";
import { defineComponent, h } from "vue";
import { columnOrderClasses, columnSpanClasses, columnStartClasses, gridColumnsClasses, rendersNoBox } from "@/lib/gridClasses";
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
        /**
         * Rules between the items instead of gaps (ADR-0086). The gap goes to
         * zero and each item takes the padding, which is what makes a divider
         * run the container's full width rather than stopping at a gap.
         */
        divided: { type: Boolean, default: false },
    },
    setup(props) {
        return (): VNodeChild =>
            h(
                "div",
                {
                    class: [
                        props.divided ? "grid gap-0 divide-y divide-border" : "grid gap-4",
                        ...gridColumnsClasses(props.columns, props.defaultColumns),
                    ],
                },
                props.nodes.map((child) => {
                    // A child that renders no box (a hidden field, ADR-0049) is
                    // rendered without an item wrapper: the wrapper WOULD be a
                    // grid item, so it would take a track and add a gap around
                    // nothing. Placement classes are moot on it for the same
                    // reason there is no box to place.
                    if (rendersNoBox(child.type)) {
                        return h(OrielNodeRenderer, { node: child, key: child.key });
                    }

                    // Span, start, and order all belong to the grid item rather
                    // than to the child's own root, which is why the wrapper
                    // exists at all (ADR-0028 L2, extended by ADR-0032 F2).
                    const item = [
                        ...(props.divided ? ["py-4 first:pt-0 last:pb-0"] : []),
                        ...columnSpanClasses(child.props?.columnSpan),
                        ...columnStartClasses(child.props?.columnStart),
                        ...columnOrderClasses(child.props?.columnOrder),
                    ];

                    return h(
                        "div",
                        { key: child.key, class: item.length > 0 ? item : undefined },
                        [h(OrielNodeRenderer, { node: child, key: child.key })],
                    );
                }),
            );
    },
});
