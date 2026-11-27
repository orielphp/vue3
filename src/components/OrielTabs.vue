<script setup lang="ts">
import { TriangleAlert } from "@lucide/vue";
import { computed, inject, nextTick, ref, useId, watch } from "vue";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import OrielWithheldContent from "@/components/region/OrielWithheldContent.vue";
import OrielBadge from "@/components/OrielBadge.vue";
import OrielGridContext from "@/components/layout/OrielGridContext";
import type { ConcealableRegion } from "@/composables/orielConcealedErrors";
import { useConcealedErrors } from "@/composables/orielConcealedErrors";
import { resolveIcon } from "@/lib/iconRegistry";
import type { OrielNode } from "@/protocol";
import { defaultRegistry, registryKey } from "@/registry";

// Tabs walks its own wire subtree twice: once for each tab's props, and once for the
// concealed-error match, which needs the field names under each tab.
defineOptions({ inheritAttrs: false, orielReceivesNode: true });

interface TabBadge {
    label?: string;
    color?: string;
    icon?: string;
}

// contained and scrollable default to true and are minimised off the wire. Vue coerces an absent
// boolean prop to false, which would invert both, so withDefaults restates them.
const props = withDefaults(
    defineProps<{
        label?: string;
        activeTab?: number;
        contained?: boolean;
        vertical?: boolean;
        scrollable?: boolean;
        tabQueryStringKey?: string;
        translations?: Record<string, string>;
        node: OrielNode;
    }>(),
    { contained: true, scrollable: true, vertical: false },
);

const injectedRegistry = inject(registryKey, undefined);
const registry = () => injectedRegistry?.value ?? defaultRegistry();

const instance = useId();

// A tab's identity is its node key, derived by the builder from the label, so a keyless tab is a
// label-less one; it falls back to its position rather than collapsing every panel onto "".
const tabs = computed(() =>
    (props.node.children ?? []).map((child, index) => {
        const badge = child.props?.badge;

        return {
            id: child.key ?? `tab-${index + 1}`,
            label: typeof child.props?.label === "string" ? child.props.label : "",
            icon: typeof child.props?.icon === "string" ? resolveIcon(child.props.icon) : null,
            iconAfter: child.props?.iconPosition === "after",
            badge: (typeof badge === "object" && badge !== null ? badge : undefined) as TabBadge | undefined,
            columns: child.props?.columns as number | Record<string, unknown> | undefined,
            nodes: child.children ?? [],
            // The panel's content follows on view; a hidden panel never intersects, so it loads
            // when its tab is chosen.
            node: child,
            withheld: child.props?.withheld !== undefined,
        };
    }),
);

/**
 * The URL is read only for a tab the wire declares, so a stale or hand-edited parameter falls back
 * to activeTab.
 */
function tabFromUrl(): string | undefined {
    if (props.tabQueryStringKey === undefined || typeof window === "undefined") {
        return undefined;
    }

    const value = new URL(window.location.href).searchParams.get(props.tabQueryStringKey);

    return value !== null && tabs.value.some((tab) => tab.id === value) ? value : undefined;
}

function initialTab(): string {
    // activeTab is v5's 1-indexed position, defaulting to the first tab.
    const position = (props.activeTab ?? 1) - 1;

    return tabFromUrl() ?? tabs.value[position]?.id ?? tabs.value[0]?.id ?? "";
}

const active = ref(initialTab());

// Persisted with replaceState, not a visit: the URL should reproduce which tab is open, but
// changing tabs is not a navigation and must not push a history entry per click.
watch(active, (value) => {
    if (props.tabQueryStringKey === undefined || typeof window === "undefined") {
        return;
    }

    const url = new URL(window.location.href);
    url.searchParams.set(props.tabQueryStringKey, value);
    window.history.replaceState(null, "", url.toString());
});

// The list clips rather than wraps and hides its scrollbar, so nothing tells a keyboard user that
// the focused tab sits outside the box, and the browser does not scroll it in (WCAG 2.4.11). The
// adapter scrolls it with `nearest` on both axes, a no-op for a trigger already in view that never
// moves the page.
const listRef = ref<{ $el?: HTMLElement } | null>(null);

watch(active, (value) => {
    if (!props.scrollable) {
        return;
    }

    void nextTick(() => {
        const list = listRef.value?.$el;

        if (!list) {
            return;
        }

        const trigger = [...list.children].find((child) => child.getAttribute("data-oriel-tab-trigger") === value);

        trigger?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    });
});

const regions = (): ConcealableRegion[] => tabs.value.map((tab) => ({ id: tab.id, nodes: tab.nodes }));

const { hasErrors } = useConcealedErrors(regions, registry, (id) => {
    active.value = id;
});

// The error marker's icon is Oriel's own chrome, imported directly rather than through the
// author-facing registry, as the section's chevron is: a host's registerIcons() must not change
// what marks a failing tab.
const errorText = computed(() => props.translations?.hasErrors ?? "Contains errors");
const describedById = (id: string) => `${instance}-${id}-errors`;
</script>

<template>
    <!--
      unmountOnHide is off: reka unmounts an inactive panel by default, which would drop each
      field's local state on every switch and leave an erroring field with no rendered error. v5
      renders every panel and hides it, and so does this.
    -->
    <Tabs
        v-model="active"
        :orientation="vertical ? 'vertical' : 'horizontal'"
        :unmount-on-hide="false"
        :class="contained ? 'rounded-xl border bg-card p-4 text-card-foreground' : undefined"
    >
        <!--
          Four adapter-level overrides of vendored geometry for the scroll container `scrollable`
          opens.

          The underline: the vendored trigger carries a line-variant underline at
          `after:bottom-[-5px]`, a pixel outside the h-8 list. It is always `opacity-0` under
          `variant="default"`, the only variant Oriel renders, but it is real overflow and drew a
          scrollbar on a list that fits. Exposing a line variant later means revisiting this with
          the list's height.

          The axis: CSS promotes an untouched `visible` axis to `auto` once the other scrolls, so
          `overflow-x` alone made y scrollable too. Pinning y keeps only x scrollable.

          The chrome: the list is an h-8 strip, so a classic 15px scrollbar would crush the
          triggers; scrolling stays available by wheel, trackpad and arrow keys. `scrollbar-width`
          is written as an arbitrary property, since it is not a core utility on every Tailwind v4
          minor, and the webkit pseudo-element covers older Safari.

          The start edge: the vendored list centres its triggers, and a centred row that overflows
          spills past its start edge, where no scroll reaches (the first tab drew clipped at 390
          wide). Safe centring falls back to the start edge once the triggers overflow.
        -->
        <TabsList
            ref="listRef"
            :loop="true"
            :aria-label="label"
            :class="
                scrollable
                    ? 'max-w-full justify-center-safe overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&_[data-slot=tabs-trigger]]:after:hidden'
                    : 'flex-wrap'
            "
        >
            <TabsTrigger
                v-for="tab in tabs"
                :key="tab.id"
                :value="tab.id"
                :data-oriel-tab-trigger="tab.id"
                :aria-describedby="hasErrors(tab.id) ? describedById(tab.id) : undefined"
            >
                <component :is="tab.icon" v-if="tab.icon && !tab.iconAfter" aria-hidden="true" />
                {{ tab.label }}
                <OrielBadge v-if="tab.badge?.label" :color="tab.badge.color">
                    <component :is="resolveIcon(tab.badge.icon)" v-if="tab.badge.icon" aria-hidden="true" />
                    {{ tab.badge.label }}
                </OrielBadge>
                <component :is="tab.icon" v-if="tab.icon && tab.iconAfter" aria-hidden="true" />
                <!--
                  The error marker: an icon plus text, because WCAG 1.4.1 forbids colour alone,
                  and ARIA 1.2 deprecates aria-invalid on role="tab", so the text reaches
                  assistive technology through aria-describedby.
                -->
                <template v-if="hasErrors(tab.id)">
                    <TriangleAlert class="size-4 shrink-0 text-destructive" aria-hidden="true" data-oriel-tab-error />
                    <span :id="describedById(tab.id)" class="sr-only">{{ errorText }}</span>
                </template>
            </TabsTrigger>
        </TabsList>
        <TabsContent
            v-for="tab in tabs"
            :key="tab.id"
            :value="tab.id"
            :data-oriel-tab-panel="tab.id"
            class="pt-4"
        >
            <OrielWithheldContent v-if="tab.withheld" :node="tab.node" />
            <OrielGridContext v-else :nodes="tab.nodes" :columns="tab.columns" :default-columns="1" />
        </TabsContent>
    </Tabs>
</template>
