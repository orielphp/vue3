import { Head } from "@inertiajs/vue3";
import { defineComponent, h, provide, type PropType } from "vue";
import { orielEnvelopePropKey } from "../composables/orielPage";
import type { OrielEnvelope } from "../protocol";
import OrielRenderer from "./OrielRenderer";

/**
 * The renderer's ready Inertia page component (ADR-0021 D3). An application
 * binds one thin wrapper page to this component name and forwards `envelope`
 * (and an optional `title`) straight from its controller. It mounts `Head`
 * with the page title alongside `OrielRenderer`, and provides the locked
 * envelope prop name ('envelope') so a nested table's state composable can
 * scope its partial reloads to it (D5) instead of hand-wiring the name.
 */
export default defineComponent({
    name: "OrielPage",
    props: {
        envelope: { type: Object as PropType<OrielEnvelope>, required: true },
        title: { type: String, required: false, default: undefined },
    },
    setup(props) {
        provide(orielEnvelopePropKey, "envelope");

        return () => [
            ...(props.title !== undefined ? [h(Head, { title: props.title })] : []),
            h(OrielRenderer, { envelope: props.envelope }),
        ];
    },
});
