import { computed, defineComponent, Fragment, h, inject, onUnmounted, provide, ref, watch, type PropType, type Ref, type VNode } from "vue";
import { router, usePage, WhenVisible } from "@inertiajs/vue3";
import { orielRegionNameKey, orielRegionPropPath, orielRegionsKey } from "@/composables/orielPage";
import { ORIEL_BACKGROUND_HEADER, ORIEL_MOUNT_HEADER } from "@/composables/orielDeferred";
import { chunksReady, preloadTree } from "@/lib/lazyComponent";
import { orielShared } from "@/lib/orielShared";
import { isDev, type OrielNode } from "@/protocol";
import OrielRegionError from "@/components/region/OrielRegionError.vue";
import OrielRegionSkeleton, { type OrielRegionSkeletonShape } from "@/components/region/OrielRegionSkeleton.vue";
import { defaultRegistry, registryKey } from "@/registry";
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
 * and error states wrap, since they exist only while there is no content; `WhenVisible` is a
 * fragment once resolved, so the settled DOM is unchanged.
 *
 * `WhenVisible` owns an IntersectionObserver this would otherwise re-implement, so the visible mode
 * keeps it. It has no rescue slot, so both modes switch on `rescuedProps` here: both props are
 * rescued server side, so both modes fail the same way. The load mode's switch is three lines,
 * which is why `<Deferred>` is not used: its keyed fragments would remount drawn content when the
 * region swaps from the kept content to the new.
 *
 * A deferred region that has drawn content keeps it while a visit to the same page (same
 * component, same path) answers without the region's prop, as a filter change does, and swaps when
 * the new content arrives (ADR-0070 amendment, 2026-12-10). It is marked busy meanwhile. A reload
 * that fails shows the failure state; one the user cancelled, or a visit that does not ask for this
 * region again interrupted, leaves the kept content on screen.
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
        const injectedRegistry = inject(registryKey, undefined);
        const page = usePage();

        provide(orielRegionNameKey, props.name);

        const path = computed<string>(() => orielRegionPropPath(props.name));

        // The content last drawn, with the page it was drawn on. Inertia keeps this instance across
        // a preserveState visit, whichever page answers, so the page is compared before it is kept.
        let kept: { nodes: OrielNode[]; component: string; path: string } | undefined;
        // Whether this region has drawn content, and whether its reload ended without delivering.
        let hadContent = false;
        const failed = ref(false);
        // The family chunks the arrived content carries: it stays unarrived, so the skeleton or the
        // kept content stays, until they land (ADR-0175).
        let needed: ReturnType<typeof preloadTree> = [];
        const pagePath = (): string => new URL(page.url, window.location.href).pathname;

        if (props.deferred !== undefined) {
            // Sync, so the chunks the content needs are known before the render that draws it.
            watch(
                () => regions?.value[props.name],
                (nodes) => {
                    needed = nodes === undefined ? [] : preloadTree(nodes, (type) => (injectedRegistry?.value ?? defaultRegistry()).resolve(type));
                },
                { immediate: true, flush: "sync" },
            );
            watch(
                () => page.rescuedProps?.includes(path.value),
                (rescued) => {
                    if (rescued) {
                        kept = undefined;
                    }
                },
                { flush: "sync" },
            );

            // Inertia reports a request that ended without delivering the prop only through its
            // `finish` event: a dropped network, an error page and a cancelled request change no
            // prop and set no rescue. A request that names this region and was not cancelled by a
            // newer visit (which carries on) is the group's reload, so a region that had drawn
            // content stops showing it as current and draws the failure, with its retry.
            const asksForRegion = (visit: { only?: string[] }) => (visit.only ?? []).includes(path.value);
            const stops = [
                router.on("start", (event) => {
                    // A page visit (no `only`) refreshes every prop, so it starts the region over too.
                    if ((event.detail.visit.only ?? []).length === 0 || asksForRegion(event.detail.visit)) {
                        failed.value = false;
                    }
                }),
                router.on("finish", (event) => {
                    const visit = event.detail.visit;

                    if (visit.cancelled || visit.interrupted || !asksForRegion(visit) || regions?.value[props.name] !== undefined || !hadContent) {
                        return;
                    }

                    kept = undefined;
                    failed.value = true;
                }),
            ];

            onUnmounted(() => stops.forEach((stop) => stop()));
            watch(
                () => regions?.value[props.name],
                (nodes) => {
                    if (nodes !== undefined) {
                        failed.value = false;
                    }
                },
                { flush: "sync" },
            );
        }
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
            const strings = orielShared(page)?.regions ?? {};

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

        // One keyed fragment for arrived and kept content alike, so the swap patches in place.
        function drawn(nodes: OrielNode[]): VNode {
            return h(Fragment, { key: "content" }, nodes.map((node) => h(OrielNodeRenderer, { node, key: node.key })));
        }

        // The skeleton's own busy status, beside kept content rather than around it: a wrapper
        // would add a box to every settled region.
        function busy(): VNode {
            return h("div", { role: "status", "aria-busy": "true", class: "sr-only", "data-slot": "region-stale" }, chrome.value.loading);
        }

        // What a deferred region draws while its content is absent: the content kept from this
        // page, else the skeleton (the first load, another page, another path).
        function placeholder(): VNode | VNode[] {
            return kept !== undefined && kept.component === page.component && kept.path === pagePath()
                ? [drawn(kept.nodes), busy()]
                : skeleton();
        }

        // An array whenever content is drawn, so arrived and kept content share one parent shape.
        // Null until the content has arrived and its chunks have.
        function arrived(): VNode[] | null {
            const nodes = regions?.value[props.name];

            if (nodes === undefined || !chunksReady(needed)) {
                return null;
            }

            kept = { nodes, component: page.component, path: pagePath() };
            hadContent = true;

            return [drawn(nodes)];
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
                if (page.rescuedProps?.includes(path.value) || failed.value) {
                    return failure();
                }

                // `data` makes the observer request this region (or its band) only; without it
                // WhenVisible would reload the page. `params` marks the load a background read
                // (ADR-0163 amendment 6).
                const observer = { data: members?.value ?? path.value, params: { headers: { [ORIEL_BACKGROUND_HEADER]: "1", [ORIEL_MOUNT_HEADER]: "1" } } };

                if (members === undefined) {
                    return h(WhenVisible, observer, { default: () => arrived() ?? placeholder(), fallback: placeholder });
                }

                // A band's later members wait for its first member's answer. The first one's
                // observer rides beside the content until it arrives, never around it, so the
                // content is a keyed sibling of the same shape throughout and is patched, not
                // remounted.
                const shown = arrived() ?? placeholder();

                return members.value[0] === path.value && regions?.value[props.name] === undefined ? [h(WhenVisible, observer), ...[shown].flat()] : shown;
            }

            return page.rescuedProps?.includes(path.value) || failed.value ? failure() : (arrived() ?? placeholder());
        };
    },
});
