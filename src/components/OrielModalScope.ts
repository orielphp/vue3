import { defineComponent, provide } from "vue";
import { activeOrielDeferredRegistry, orielDeferredKey } from "@/composables/orielDeferred";
import { orielEnvelopePropKey, orielRegionNameKey } from "@/composables/orielPage";

/**
 * Gives a modal the scope the host-mounted stack sits outside of: the page's deferred registry and
 * the prop its follow-ups reload, so a table withheld inside a modal (a ModalTableSelect's) asks
 * for its records as it would on the page. Internal to OrielModalHost.
 */
export default defineComponent({
    name: "OrielModalScope",
    props: { region: { type: String, required: false, default: undefined } },
    setup(props, { slots }) {
        const registry = activeOrielDeferredRegistry();

        if (registry !== undefined) {
            provide(orielDeferredKey, registry);
        }

        provide(orielEnvelopePropKey, "envelope");

        if (props.region !== undefined) {
            provide(orielRegionNameKey, props.region);
        }

        return () => slots.default?.();
    },
});
