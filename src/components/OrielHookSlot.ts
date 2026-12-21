import { computed, defineComponent, h, inject, provide, type PropType } from "vue";
import { orielRegionNameKey, orielRegionsKey } from "@/composables/orielPage";
import { orielHookRegion, useOrielHooks, type OrielHookPoint } from "@/composables/orielHooks";
import { chunksReady, preloadTree } from "@/lib/lazyComponent";
import { defaultRegistry, registryKey } from "@/registry";
import OrielNodeRenderer from "./OrielNodeRenderer";

/**
 * One chrome render hook point: draws the nodes the server sent for it, and nothing, not even a
 * box, when none came. The shell mounts these where v5 draws its hooks; a host that draws its own
 * chrome mounts one at each point it keeps.
 *
 * It provides the region name and the page's regions as `OrielRegion` does, so an action in a hook
 * addresses its call through `?region=hook-<point>` and a modal it opens re-evaluates there. It
 * waits for the on demand chunks its nodes carry, as the page does, so a point never flashes
 * unresolved.
 */
export default defineComponent({
    name: "OrielHookSlot",
    props: { name: { type: String as PropType<OrielHookPoint>, required: true } },
    setup(props) {
        const hooks = useOrielHooks();
        const installed = inject(registryKey, undefined);
        const resolve = (type: string) => (installed?.value ?? defaultRegistry()).resolve(type);

        provide(orielRegionNameKey, orielHookRegion(props.name));
        provide(orielRegionsKey, hooks.regions);

        const nodes = computed(() => hooks.nodes(props.name));
        // The chunks of the nodes now held: a point whose nodes changed with the page asks again.
        const ready = computed(() => chunksReady(preloadTree(nodes.value, resolve)));

        return () => (nodes.value.length === 0 || !ready.value ? null : nodes.value.map((node) => h(OrielNodeRenderer, { node, key: node.key })));
    },
});
