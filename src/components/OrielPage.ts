import { Head } from "@inertiajs/vue3";
import { computed, defineComponent, h, provide, type PropType } from "vue";
import { orielEnvelopePropKey, orielRegionsKey } from "@/composables/orielPage";
import type { OrielEnvelope, OrielNode } from "@/protocol";
import OrielRenderer from "./OrielRenderer";

/**
 * The renderer's ready Inertia page component (ADR-0021 D3). An application
 * binds one thin wrapper page to this component name and forwards `envelope`
 * (and an optional `title`) straight from its controller. It mounts `Head`
 * with the page title alongside `OrielRenderer`, and provides the locked
 * envelope prop name ('envelope') so a nested table's state composable can
 * scope its partial reloads to it (D5) instead of hand-wiring the name.
 *
 * It also forwards the page's regions (ADR-0039). The prop is optional and
 * defaults to an empty map, which is what keeps every pre-existing page
 * unchanged: a page that declares no region sends no `regions` prop, nothing is
 * injected that matters, and every table keeps scoping to the envelope.
 */
export default defineComponent({
    name: "OrielPage",
    props: {
        envelope: { type: Object as PropType<OrielEnvelope>, required: true },
        title: { type: String, required: false, default: undefined },
        regions: {
            type: Object as PropType<Record<string, OrielNode[]>>,
            required: false,
            default: undefined,
        },
    },
    setup(props) {
        provide(orielEnvelopePropKey, "envelope");

        // The reactive seam for a region reload: a partial response replaces
        // `regions.<name>` on the page props, this computed re-evaluates, and
        // only the OrielRegion reading that name re-renders. The envelope prop
        // is untouched by such a response, so the rest of the tree is not even
        // re-created, let alone remounted.
        provide(orielRegionsKey, computed(() => props.regions ?? {}));

        return () => [
            ...(props.title !== undefined ? [h(Head, { title: props.title })] : []),
            h(OrielRenderer, { envelope: props.envelope }),
        ];
    },
});
