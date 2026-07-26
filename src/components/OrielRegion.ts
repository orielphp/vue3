import { defineComponent, h, inject, provide, type PropType } from "vue";
import { orielRegionNameKey, orielRegionsKey } from "@/composables/orielPage";
import { isDev, type OrielNode } from "@/protocol";
import OrielNodeRenderer from "./OrielNodeRenderer";

/**
 * ADR-0039: a region's render position.
 *
 * The wire node carries only a name. The content lives in the page's `regions`
 * prop under that name, because a prop is the only thing an Inertia partial
 * reload can address, and this component is the join between the two: it reads
 * the injected regions map and renders the nodes it finds there as its own
 * children.
 *
 * There is no second rendering path. The nodes go through the same
 * `OrielNodeRenderer` every child in the tree goes through, so a region's
 * content is rendered exactly as it would be if it had been inline in the
 * envelope. What differs is only where the nodes came from.
 *
 * It also provides its name downward, which is what makes a table inside it
 * scope its own state visits to this region rather than to the whole envelope.
 *
 * A fragment, not a wrapper element: a region is an addressing concept and must
 * not introduce a box that changes layout. A `Section` around it is the author's
 * choice, exactly as it is for a plain table.
 */
export default defineComponent({
    name: "OrielRegion",
    props: {
        name: { type: String as PropType<string>, required: true },
    },
    setup(props) {
        const regions = inject(orielRegionsKey, undefined);

        provide(orielRegionNameKey, props.name);

        return () => {
            const nodes: OrielNode[] | undefined = regions?.value[props.name];

            if (nodes === undefined) {
                // Tolerated rather than thrown, matching the ADR-0002 unknown-type
                // posture. The server refuses a placeholder it cannot fill, so
                // reaching this means either a hand-wired mount that provides no
                // regions map, or an effect that outlived the page shape which
                // raised it. Neither is worth a white screen.
                if (isDev()) {
                    console.warn(`[oriel] No content for the "${props.name}" region; rendering nothing.`);
                }

                return null;
            }

            return nodes.map((node) => h(OrielNodeRenderer, { node, key: node.key }));
        };
    },
});
