import type { PropType } from "vue";
import { computed, defineComponent, h, provide } from "vue";
import type { OrielEnvelope } from "../protocol";
import { SUPPORTED_PROTOCOL, isDev } from "../protocol";
import type { OrielRegistry } from "../registry";
import { defaultRegistry, registryKey } from "../registry";
import OrielNodeRenderer from "./OrielNodeRenderer";

/**
 * Envelope entry point: checks the declared protocol version, provides
 * the registry to the tree, renders the schema.
 */
export default defineComponent({
    name: "OrielRenderer",
    props: {
        envelope: { type: Object as PropType<OrielEnvelope>, required: true },
        registry: {
            type: Object as PropType<OrielRegistry>,
            required: false,
            default: undefined,
        },
    },
    setup(props) {
        provide(registryKey, computed(() => props.registry ?? defaultRegistry()));

        return () => {
            if (props.envelope.protocol !== SUPPORTED_PROTOCOL) {
                // ADR-0002 defines this for higher versions: fail hard in
                // development, log and render nothing in production. Any
                // other version is treated the same, since 1 is the only
                // version that has ever existed.
                const message = `[oriel] Unsupported protocol version ${props.envelope.protocol}; this renderer supports ${SUPPORTED_PROTOCOL}.`;

                if (isDev()) {
                    throw new Error(message);
                }

                console.error(message);

                return null;
            }

            return h(OrielNodeRenderer, { node: props.envelope.schema });
        };
    },
});
