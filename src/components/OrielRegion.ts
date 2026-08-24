import { computed, defineComponent, h, inject, provide, type PropType, type VNode } from "vue";
import { Deferred, usePage, WhenVisible } from "@inertiajs/vue3";
import { orielRegionNameKey, orielRegionPropPath, orielRegionsKey } from "@/composables/orielPage";
import { isDev, type OrielNode } from "@/protocol";
import OrielRegionError from "@/components/region/OrielRegionError.vue";
import OrielRegionSkeleton from "@/components/region/OrielRegionSkeleton.vue";
import OrielNodeRenderer from "./OrielNodeRenderer";

/**
 * ADR-0039: a region's render position. ADR-0070: and when its content is asked
 * for.
 *
 * The wire node carries a name, and since ADR-0070 may also carry a `deferred`
 * trigger and a `skeleton` hint. The content lives in the page's `regions` prop
 * under that name, because a prop is the only thing an Inertia partial reload
 * can address, and this component is the join between the two: it reads the
 * injected regions map and renders the nodes it finds there as its own children.
 *
 * There is no second rendering path. The nodes go through the same
 * `OrielNodeRenderer` every child in the tree goes through, so a region's
 * content is rendered exactly as it would be if it had been inline in the
 * envelope, deferred or not. What differs is only where the nodes came from and
 * when.
 *
 * It also provides its name downward, which is what makes a table inside it
 * scope its own state visits to this region rather than to the whole envelope.
 * That happens on the way IN rather than on arrival, so a table that lands late
 * finds the same injection a table that was there all along does.
 *
 * A fragment, not a wrapper element: a region is an addressing concept and must
 * not introduce a box that changes layout. The loading and error states DO wrap,
 * and are allowed to, because they exist only while there is no content to lay
 * out; Inertia's own `<Deferred>` and `WhenVisible` are fragments too once they
 * have resolved, so the settled DOM is unchanged by any of this.
 *
 * ## Why Inertia's components rather than our own state machine
 *
 * `<Deferred>` and `WhenVisible` are the shipped readers of the two prop types
 * `Page::regionProps()` writes, and D4a elected them as-shipped: `<Deferred>`
 * switches on `page.rescuedProps` for its rescue slot, and `WhenVisible` owns an
 * IntersectionObserver this would otherwise re-implement. The price, recorded
 * rather than hidden, is that only the load-triggered mode has a rescue slot.
 */
export default defineComponent({
    name: "OrielRegion",
    props: {
        name: { type: String as PropType<string>, required: true },
        /**
         * When the content is asked for, or undefined for a region that arrived
         * with the first paint. A STRING because the state is three-valued and
         * Vue coerces an absent boolean prop to `false`, which would silently
         * collapse "not deferred" into "deferred on load".
         */
        deferred: { type: String as PropType<"load" | "visible">, default: undefined },
        skeleton: {
            type: Object as PropType<{ height?: string; lines?: number }>,
            default: undefined,
        },
    },
    setup(props) {
        const regions = inject(orielRegionsKey, undefined);
        const page = usePage();

        provide(orielRegionNameKey, props.name);

        const path = computed<string>(() => orielRegionPropPath(props.name));

        // Server-resolved per locale and shared under `oriel.regions`, the same
        // shape and the same reason as the modal host's chrome: three strings
        // identical on every instance, riding `always()` so a partial cannot
        // filter them out — and a region's failure state is reached ON a partial.
        // The English literals are the tolerance fallback, as everywhere else.
        const chrome = computed(() => {
            const shared = page.props.oriel as
                | { regions?: { loading?: string; failed?: string; retry?: string } }
                | undefined;
            const strings = shared?.regions ?? {};

            return {
                loading: strings.loading ?? "Loading…",
                failed: strings.failed ?? "This section could not be loaded.",
                retry: strings.retry ?? "Try again",
            };
        });

        function content(): VNode[] | null {
            const nodes: OrielNode[] | undefined = regions?.value[props.name];

            if (nodes === undefined) {
                // Tolerated rather than thrown, matching the ADR-0002
                // unknown-type posture. The server refuses a placeholder it
                // cannot fill, so reaching this means a hand-wired mount that
                // provides no regions map, or an effect that outlived the page
                // shape which raised it. Neither is worth a white screen.
                //
                // Silent for a DEFERRED region, which reaches this legitimately:
                // its content is absent until its own request lands, and warning
                // about that on every first paint would train the reader to
                // ignore the warning that means something.
                if (isDev() && props.deferred === undefined) {
                    console.warn(`[oriel] No content for the "${props.name}" region; rendering nothing.`);
                }

                return null;
            }

            return nodes.map((node) => h(OrielNodeRenderer, { node, key: node.key }));
        }

        function skeleton(): VNode {
            return h(OrielRegionSkeleton, {
                height: props.skeleton?.height,
                lines: props.skeleton?.lines,
                label: chrome.value.loading,
            });
        }

        return () => {
            if (props.deferred === undefined) {
                return content();
            }

            if (props.deferred === "visible") {
                // `data` is what makes the observer request THIS region and
                // nothing else; without it WhenVisible would reload the page.
                // No rescue slot exists on this component, which is the D4a
                // asymmetry made visible in the code rather than only in prose.
                return h(
                    WhenVisible,
                    { data: path.value },
                    { default: content, fallback: skeleton },
                );
            }

            return h(
                Deferred,
                { data: path.value },
                {
                    default: content,
                    fallback: skeleton,
                    rescue: () =>
                        h(OrielRegionError, {
                            path: path.value,
                            message: chrome.value.failed,
                            retryLabel: chrome.value.retry,
                        }),
                },
            );
        };
    },
});
