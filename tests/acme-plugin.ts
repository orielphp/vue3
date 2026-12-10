import { defineComponent, h } from "vue";
import type { OrielPlugin } from "@/index";
import { useOrielField } from "@/index";

// The example package: one display component, one icon and one custom field, the three things a
// package ships to the renderer. A real package exports this object from its npm entry.
const StatCard = defineComponent({
    props: { label: { type: String, default: "" }, value: { type: String, default: "" } },
    setup: (props) => () => h("article", { "data-slot": "acme-stat-card" }, [h("p", props.label), h("strong", props.value)]),
});

const Rating = defineComponent({
    props: {
        name: { type: String, default: undefined },
        default: { type: Number, default: undefined },
        max: { type: Number, default: 5 },
    },
    setup(props) {
        const { model } = useOrielField<number>(() => props.name, props.default ?? 0);

        return () => h("input", { "data-slot": "acme-rating", type: "number", max: props.max, value: model.value });
    },
});

export const AcmeLogo = defineComponent({ render: () => h("svg", { "data-slot": "acme-logo" }) });

export const acme: OrielPlugin = {
    name: "acme",
    components: {
        "acme:stat-card": StatCard,
        "acme:rating": {
            component: Rating,
            fieldDefault: (node) => (node.props?.default as number | undefined) ?? 0,
        },
    },
    icons: { "acme-logo": AcmeLogo },
};
