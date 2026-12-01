import { computed, defineComponent, h, inject, onUnmounted, provide, ref, type PropType, type Ref, type VNode } from "vue";
import { Deferred, usePage, WhenVisible } from "@inertiajs/vue3";
import { orielRegionNameKey, orielRegionPropPath, orielRegionsKey } from "@/composables/orielPage";
import { ORIEL_BACKGROUND_HEADER } from "@/composables/orielDeferred";
import { isDev, type OrielNode } from "@/protocol";
import OrielRegionError from "@/components/region/OrielRegionError.vue";
import OrielRegionSkeleton, { type OrielRegionSkeletonShape } from "@/components/region/OrielRegionSkeleton.vue";
import OrielNodeRenderer from "./OrielNodeRenderer";

/**
 * A region's render position, and when its content is asked for.
 *
 * The node carries a name, and may carry a `deferred` trigger and a `skeleton` hint. The content
 * lives in the page's `regions` prop under that name, because a prop is the only thing an Inertia
 * partial reload can address; this component reads the injected regions map and renders the nodes
 * it finds as its children, through the same `OrielNodeRenderer` as every other child, deferred or
 * not.
 *
 * It provides its name downward, so a table inside scopes its state visits to this region rather
 * than the envelope, on the way in, so a table that lands late finds the same injection.
 *
 * A fragment, not a wrapper: a region is an addressing concept and must not add a box. The loading
 * and error states wrap, since they exist only while there is no content; Inertia's `<Deferred>`
 * and `WhenVisible` are fragments once resolved, so the settled DOM is unchanged.
 *
 * Inertia's components rather than our own state machine: `<Deferred>` and `WhenVisible` are the
 * shipped readers of the two prop types `Page::regionProps()` writes. `<Deferred>` switches on
 * `page.rescuedProps` for its rescue slot, and `WhenVisible` owns an IntersectionObserver this
 * would otherwise re-implement. `WhenVisible` has no rescue slot, so the visible mode switches on
 * `rescuedProps` here: both props are rescued server side, so both modes fail the same way.
 */
/**
 * Each page's lazy widget bands, their region paths in document order while mounted. Per page, since
 * band and region names repeat across pages and an outgoing page's unmount hooks run after the
 * incoming page's regions have registered.
 */
const pages = new WeakMap<object, Map<string, Ref<string[]>>>();
const pageless = {};

export default defineComponent({
    name: "OrielRegion",
    props: {
        name: { type: String as PropType<string>, required: true },
        /**
         * When the content is asked for, or undefined for a region that arrived with the first
         * paint. A string because the state has three values and Vue coerces an absent boolean
         * prop to `false`, which would collapse "not deferred" into "deferred on load".
         */
        deferred: { type: String as PropType<"load" | "visible">, default: undefined },
        skeleton: {
            type: Object as PropType<OrielRegionSkeletonShape>,
            default: undefined,
        },
        /**
         * The lazy widget band a visible region belongs to. A band loads in one request when it
         * comes into view, as v5's lazy widgets wait for the viewport: its first region watches
         * the viewport and asks for every region of the band, the others wait for that answer.
         */
        band: { type: String as PropType<string>, default: undefined },
    },
    setup(props) {
        const regions = inject(orielRegionsKey, undefined);
        const page = usePage();

        provide(orielRegionNameKey, props.name);

        const path = computed<string>(() => orielRegionPropPath(props.name));
        const band = props.band;
        let members: Ref<string[]> | undefined;

        if (band !== undefined) {
            const scope = regions ?? pageless;
            const bands = pages.get(scope) ?? new Map<string, Ref<string[]>>();

            pages.set(scope, bands);
            members = bands.get(band) ?? ref<string[]>([]);
            bands.set(band, members);
            members.value = [...members.value, path.value];

            onUnmounted(() => {
                members!.value = members!.value.filter((member) => member !== path.value);

                if (members!.value.length === 0) {
                    bands.delete(band);
                }
            });
        }

        // Server-resolved per locale under `oriel.regions`, as the modal host's chrome is:
        // identical on every instance, riding `always()` so a partial cannot filter it out, since
        // a region's failure state is reached on a partial. The English literals are the fallback.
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
                // Tolerated rather than thrown: the server refuses a placeholder it cannot fill,
                // so reaching this means a hand-wired mount with no regions map, or an effect that
                // outlived its page shape. Silent for a deferred region, whose content is
                // legitimately absent until its request lands.
                if (isDev() && props.deferred === undefined) {
                    console.warn(`[oriel] No content for the "${props.name}" region; rendering nothing.`);
                }

                return null;
            }

            return nodes.map((node) => h(OrielNodeRenderer, { node, key: node.key }));
        }

        function skeleton(): VNode {
            return h(OrielRegionSkeleton, { ...props.skeleton, label: chrome.value.loading });
        }

        function failure(): VNode {
            return h(OrielRegionError, {
                path: path.value,
                message: chrome.value.failed,
                retryLabel: chrome.value.retry,
            });
        }

        return () => {
            if (props.deferred === undefined) {
                return content();
            }

            if (props.deferred === "visible") {
                if (page.rescuedProps?.includes(path.value)) {
                    return failure();
                }

                if (members !== undefined) {
                    if (regions?.value[props.name] !== undefined) {
                        return content();
                    }

                    if (members.value[0] !== path.value) {
                        return skeleton();
                    }
                }

                // `data` makes the observer request this region (or its band) only; without it
                // WhenVisible would reload the page. `params` marks the load a background read
                // (ADR-0163 amendment 6).
                return h(
                    WhenVisible,
                    { data: members?.value ?? path.value, params: { headers: { [ORIEL_BACKGROUND_HEADER]: "1" } } },
                    { default: content, fallback: skeleton },
                );
            }

            return h(
                Deferred,
                { data: path.value },
                { default: content, fallback: skeleton, rescue: failure },
            );
        };
    },
});
