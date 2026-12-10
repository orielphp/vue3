import { Head, router, usePage } from "@inertiajs/vue3";
import { computed, defineComponent, h, inject, onUnmounted, provide, watch, type PropType } from "vue";
import { activateOrielDeferredRegistry, createOrielDeferredRegistry, markOrielVisit, orielDeferredKey } from "@/composables/orielDeferred";
import { orielEnvelopePropKey, orielRegionsKey } from "@/composables/orielPage";
import type { OrielEnvelope, OrielNode } from "@/protocol";
import { fetchFamiliesWhenIdle } from "@/lib/idleFamilies";
import { chunksReady, preloadTree } from "@/lib/lazyComponent";
import type { OrielRegistry } from "@/registry";
import { defaultRegistry, registryKey } from "@/registry";
import OrielRenderer from "./OrielRenderer";

/**
 * The ready Inertia page component. An application binds one thin wrapper page to this
 * component and forwards `envelope` (and an optional `title`) from its controller. It mounts
 * `Head` with the title beside `OrielRenderer`, and provides the envelope prop name so a nested
 * table's state composable scopes its partial reloads to it.
 *
 * It forwards the page's regions, optional and defaulting to an empty map, so a page declaring
 * none scopes every table to the envelope.
 *
 * It forwards a `registry` too: OrielRenderer provides `registryKey` unconditionally, shadowing
 * any ancestor's provide, so this prop is how an application's own node types reach the tree.
 * With none, the tree uses `defaultRegistry()`.
 *
 * Its first draw waits for the on demand chunks the envelope and the regions carry (ADR-0175): the
 * shell has drawn, and the content draws once. After that each position holds its own draw. Once it
 * can draw, the browser's idle time fetches the families the page did not carry (ADR-0175 amendment,
 * 2026-12-10).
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

        // The reactive seam for a region reload: a partial response replaces `regions.<name>`,
        // this computed re-evaluates, and only the OrielRegion reading that name re-renders. The
        // envelope prop is untouched, so the rest of the tree is not even re-created.
        provide(orielRegionsKey, computed(() => props.regions ?? {}));

        // The loaded set's memory, one per page mount: a visit to another page re-keys this
        // component, so no key outlives the page it named.
        const deferred = createOrielDeferredRegistry();

        provide(orielDeferredKey, deferred);
        onUnmounted(activateOrielDeferredRegistry(deferred));
        // In setup, not on mount: Inertia sends the page's deferred loads once its first render is done.
        onUnmounted(router.on("before", markOrielVisit));

        // Every page response is told to the registry, watched on the page's props object, which
        // Inertia replaces on every response even when it keeps a deep-equal prop's old value, so
        // a withheld node whose follow-up was cancelled learns to ask again.
        const page = usePage();

        watch(() => page.props, () => deferred.responded());

        const installed = inject(registryKey, undefined);
        const resolve = (type: string) => (props.registry ?? installed?.value ?? defaultRegistry()).resolve(type);
        const needed = [...preloadTree(props.envelope, resolve), ...preloadTree(props.regions, resolve)];
        let drawn = false;
        let cancelIdle: (() => void) | undefined;

        // Once the page can draw, so the request never competes with its first draw. Scheduled once
        // per page: a failed load flips the readiness again, and must not queue another round.
        watch(
            () => chunksReady(needed),
            (ready) => {
                if (ready && cancelIdle === undefined) {
                    cancelIdle = fetchFamiliesWhenIdle(resolve);
                }
            },
            { immediate: true },
        );
        onUnmounted(() => cancelIdle?.());

        return () => {
            drawn ||= chunksReady(needed);

            return [
                ...(props.title !== undefined ? [h(Head, { title: props.title })] : []),
                ...(drawn ? [h(OrielRenderer, { envelope: props.envelope, registry: props.registry })] : []),
            ];
        };
    },
});
