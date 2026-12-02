import type { PropType, VNodeChild } from "vue";
import { defineComponent, h } from "vue";
import { columnOrderClasses, columnSpanClasses, columnStartClasses, gridColumnsClasses, rendersNoBox } from "@/lib/gridClasses";
import OrielNodeRenderer from "@/components/OrielNodeRenderer";
import { childKeys } from "@/lib/childKeys";
import type { OrielNode } from "@/protocol";

/**
 * The shared grid region of the grid, section content and fieldset content containers. Internal,
 * never registered or exported. It renders the container's children itself, wrapping each in a div
 * carrying that node's columnSpan classes, because the span belongs to the grid item and only the
 * raw node knows it.
 */
export default defineComponent({
    name: "OrielGridContext",
    props: {
        nodes: { type: Array as PropType<OrielNode[]>, required: true },
        columns: { type: [Number, Object] as PropType<number | Record<string, unknown>>, default: undefined },
        defaultColumns: { type: Number, required: true },
        /**
         * Rules between the items instead of gaps: the gap goes to zero and each item takes the
         * padding, so a divider runs the container's full width.
         */
        divided: { type: Boolean, default: false },
        /**
         * One bordered control instead of separate boxes: no gap, and each item draws its leading
         * and top rule, the grid pulled back a pixel so the outer ones sit under the group's clip.
         * A rule per item rather than a divide utility, because a grid that wraps unevenly would
         * otherwise leave a bare track.
         */
        fused: { type: Boolean, default: false },
    },
    setup(props) {
        return (): VNodeChild => {
            const keys = childKeys(props.nodes);

            return h(
                "div",
                {
                    "data-slot": props.fused ? "fused-grid" : undefined,
                    class: [
                        props.fused ? "grid gap-0 -ms-px -mt-px" : props.divided ? "grid gap-0 divide-y divide-border" : "grid gap-4",
                        ...gridColumnsClasses(props.columns, props.defaultColumns),
                    ],
                },
                props.nodes.map((child, index) => {
                    const key = keys[index];

                    // A child that renders no box (a hidden field) gets no item wrapper, which
                    // would itself be a grid item taking a track and a gap around nothing.
                    if (rendersNoBox(child.type)) {
                        return h(OrielNodeRenderer, { node: child, key });
                    }

                    // Span, start and order belong to the grid item rather than the child's root,
                    // which is why the wrapper exists.
                    const item = [
                        ...(props.fused ? ["min-w-0 border-s border-t border-border"] : []),
                        ...(props.divided ? ["py-4 first:pt-0 last:pb-0"] : []),
                        ...columnSpanClasses(child.props?.columnSpan),
                        ...columnStartClasses(child.props?.columnStart),
                        ...columnOrderClasses(child.props?.columnOrder),
                    ];

                    return h(
                        "div",
                        { key, class: item.length > 0 ? item : undefined },
                        [h(OrielNodeRenderer, { node: child, key })],
                    );
                }),
            );
        };
    },
});
