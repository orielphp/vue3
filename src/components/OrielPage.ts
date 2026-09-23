import { Head, usePage } from "@inertiajs/vue3";
import { computed, defineComponent, h, onUnmounted, provide, watch, type PropType } from "vue";
import { activateOrielDeferredRegistry, createOrielDeferredRegistry, orielDeferredKey } from "@/composables/orielDeferred";
import { orielEnvelopePropKey, orielRegionsKey } from "@/composables/orielPage";
import type { OrielEnvelope, OrielNode } from "@/protocol";
import type { OrielRegistry } from "@/registry";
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
 *
 * And it forwards a `registry` (ADR-0077 D5), which is the second and last
 * wiring step this component asks of a host. Until 2026-09-09 it did not, and
 * the omission made the component hatch UNREACHABLE from the page path this
 * component defines: OrielRenderer PROVIDES `registryKey` unconditionally, so a
 * host could not even reach it by providing from an ancestor, because that
 * provide is shadowed by the one inside the tree. An application declaring its
 * own node type got the shared default registry and its type rendered as
 * unregistered. Forwarding the prop is purely additive: a page that passes none
 * lands on `defaultRegistry()` exactly as before.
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
        registry: {
            type: Object as PropType<OrielRegistry>,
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

        // The loaded set's memory (ADR-0099 member 13), one per page mount: an
        // Inertia visit to another page re-keys this component, so no key
        // outlives the page it named.
        const deferred = createOrielDeferredRegistry();

        provide(orielDeferredKey, deferred);
        onUnmounted(activateOrielDeferredRegistry(deferred));

        // Every page response, told to the registry. Watched on the page's props
        // OBJECT, which Inertia replaces on every response even when it keeps a
        // deep-equal prop's old value, so a withheld node whose follow-up was
        // cancelled learns that it is time to ask again.
        const page = usePage();

        watch(() => page.props, () => deferred.responded());

        return () => [
            ...(props.title !== undefined ? [h(Head, { title: props.title })] : []),
            h(OrielRenderer, { envelope: props.envelope, registry: props.registry }),
        ];
    },
});
