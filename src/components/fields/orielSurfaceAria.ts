import { defineComponent, type PropType, watch } from "vue";

/**
 * Keeps `aria-describedby` and `aria-invalid` current on a surface a library draws (the rich
 * editor's contenteditable), where the template cannot bind them. The field frame mints the ids and
 * hands them out through its scoped slot; this reads them there and writes them onto the element.
 * Renders nothing.
 */
export const OrielSurfaceAria = defineComponent({
    name: "OrielSurfaceAria",
    props: {
        element: { type: Object as PropType<HTMLElement | undefined>, default: undefined },
        describedBy: { type: String, default: undefined },
        invalid: { type: Boolean, required: true },
    },
    setup(props) {
        watch(
            () => [props.element, props.describedBy, props.invalid] as const,
            ([element, describedBy, invalid]) => {
                if (element === undefined) {
                    return;
                }

                if (describedBy === undefined) {
                    element.removeAttribute("aria-describedby");
                } else {
                    element.setAttribute("aria-describedby", describedBy);
                }

                if (invalid) {
                    element.setAttribute("aria-invalid", "true");
                } else {
                    element.removeAttribute("aria-invalid");
                }
            },
            { immediate: true },
        );

        return () => null;
    },
});
