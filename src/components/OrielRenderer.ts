import type { PropType } from "vue";
import { computed, defineComponent, h, inject, provide } from "vue";
import type { OrielEnvelope } from "@/protocol";
import { SUPPORTED_PROTOCOL, isDev } from "@/protocol";
import type { OrielRegistry } from "@/registry";
import { defaultRegistry, registryKey } from "@/registry";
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
        // An explicit prop, else the registry an `app.use(createOriel())` provided, else the core one.
        const installed = inject(registryKey, undefined);

        provide(registryKey, computed(() => props.registry ?? installed?.value ?? defaultRegistry()));

        return () => {
            if (props.envelope.protocol !== SUPPORTED_PROTOCOL) {
                // A higher protocol version fails hard in development and logs and renders nothing
                // in production; any other version is treated the same, since 1 is the only one.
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
