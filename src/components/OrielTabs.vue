<script setup lang="ts">
import { TriangleAlert } from "@lucide/vue";
import { computed, inject, ref, useId, watch } from "vue";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import OrielBadge from "@/components/OrielBadge.vue";
import OrielGridContext from "@/components/layout/OrielGridContext";
import type { ConcealableRegion } from "@/composables/orielConcealedErrors";
import { useConcealedErrors } from "@/composables/orielConcealedErrors";
import { resolveIcon } from "@/lib/iconRegistry";
import type { OrielNode } from "@/protocol";
import { defaultRegistry, registryKey } from "@/registry";

// Tabs walks its own wire subtree twice over: once to read each tab's props off
// the raw nodes, and once for the T2 error match, which needs the field names
// underneath each tab. Both need the node, not rendered children.
defineOptions({ inheritAttrs: false, orielReceivesNode: true });

interface TabBadge {
    label?: string;
    color?: string;
    icon?: string;
}

// contained and scrollable both default to TRUE on the wire, so they are
// minimised off it when the author leaves them alone. Vue coerces an absent
// Boolean prop to false, which would invert both defaults, so the wire
// defaults are restated here rather than inferred from undefined.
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

// A tab's identity is its node key (ADR-0032 T1). The builder derives one from
// the label, so a keyless tab means a label-less tab; fall back to its position
// so the widget still functions rather than collapsing every panel onto "".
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
        };
    }),
);

/**
 * The URL is only read for a tab the wire actually declares, so a stale or
 * hand-edited parameter falls back to activeTab rather than opening nothing.
 */
function tabFromUrl(): string | undefined {
    if (props.tabQueryStringKey === undefined || typeof window === "undefined") {
        return undefined;
    }

    const value = new URL(window.location.href).searchParams.get(props.tabQueryStringKey);

    return value !== null && tabs.value.some((tab) => tab.id === value) ? value : undefined;
}

function initialTab(): string {
    // activeTab is Filament's 1-indexed position, defaulting to the first tab.
    const position = (props.activeTab ?? 1) - 1;

    return tabFromUrl() ?? tabs.value[position]?.id ?? tabs.value[0]?.id ?? "";
}

const active = ref(initialTab());

// Persistence is a replaceState, not a visit: which tab you are on is
// navigational state the URL should reproduce (ADR-0032 T3), but changing tabs
// is not a navigation and must not push a history entry per click.
watch(active, (value) => {
    if (props.tabQueryStringKey === undefined || typeof window === "undefined") {
        return;
    }

    const url = new URL(window.location.href);
    url.searchParams.set(props.tabQueryStringKey, value);
    window.history.replaceState(null, "", url.toString());
});

const regions = (): ConcealableRegion[] => tabs.value.map((tab) => ({ id: tab.id, nodes: tab.nodes }));

const { hasErrors } = useConcealedErrors(regions, registry, (id) => {
    active.value = id;
});

// The error marker's icon is Oriel's own chrome, so it is imported directly
// rather than resolved through the author-facing curated registry, the same way
// the section's collapse chevron is: a host's registerIcons() must not be able
// to change or remove what marks a failing tab.
const errorText = computed(() => props.translations?.hasErrors ?? "Contains errors");
const describedById = (id: string) => `${instance}-${id}-errors`;
</script>

<template>
    <!--
        unmountOnHide is off deliberately (ADR-0032 T1): reka unmounts an
        inactive panel by default, which would drop each field adapter's local
        state on every tab switch and leave an erroring field with no rendered
        error at all. Filament renders every panel and hides it, and so do we.
    -->
    <Tabs
        v-model="active"
        :orientation="vertical ? 'vertical' : 'horizontal'"
        :unmount-on-hide="false"
        :class="contained ? 'rounded-xl border bg-card p-4 text-card-foreground' : undefined"
    >
        <TabsList
            :loop="true"
            :aria-label="label"
            :class="scrollable ? 'max-w-full overflow-x-auto' : 'flex-wrap'"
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
                    The error marker: a non-colour visual (the icon) plus text,
                    because WCAG 1.4.1 forbids colour alone and ARIA 1.2
                    deprecates aria-invalid on role="tab", so the text reaches
                    assistive technology through aria-describedby rather than
                    through an invalid state (ADR-0032 T2).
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
            <OrielGridContext :nodes="tab.nodes" :columns="tab.columns" :default-columns="2" />
        </TabsContent>
    </Tabs>
</template>
