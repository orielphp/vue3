<script setup lang="ts">
import { LoaderCircle } from "@lucide/vue";
import { onMounted, ref } from "vue";
import OrielBadge from "@/components/OrielBadge.vue";
import type { TableTab, TableTabBadge } from "@/composables/orielTableState";
import { resolveIcon } from "@/lib/iconRegistry";
import { getJson } from "@/lib/nonVisit";
import { isDev } from "@/protocol";

/**
 * The list tab strip (ADR-0157): a labelled navigation of links, one per table state, the active
 * one marked current. Links, not a tablist: a tab here changes the URL and the rows, it owns no
 * panel, and a link opens in a new tab and keeps the browser's own keyboard model (Tab to move,
 * Enter to follow). v5.12 reaches the same conclusion with a `role="group"` of `aria-pressed`
 * buttons; a link also carries the address.
 */
const props = defineProps<{
    tabs: TableTab[];
    tabBadgesUrl?: string;
    label: string;
    href: (key: string) => string;
    select: (key: string) => void;
}>();

// The address reads the live URL, so the links take it once mounted, as the saved view shortcuts do.
const mounted = ref(false);

// The lazy badges, asked once after the strip draws, as v5 asks them once per page load.
const lazy = ref<Record<string, TableTabBadge>>({});
const lazyPending = ref(props.tabBadgesUrl !== undefined);

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown): boolean => value === undefined || typeof value === "string";

/** The answer's badges by tab key; a badge without a text label, or with a colour or icon that is not text, is dropped. */
function tabBadges(data: unknown): Record<string, TableTabBadge> | undefined {
    if (!isRecord(data)) {
        return undefined;
    }

    return Object.fromEntries(
        Object.entries(data).filter(([, badge]) => isRecord(badge) && typeof badge.label === "string" && isText(badge.color) && isText(badge.icon)),
    ) as Record<string, TableTabBadge>;
}

onMounted(() => {
    mounted.value = true;

    if (props.tabBadgesUrl === undefined) {
        return;
    }

    void getJson(props.tabBadgesUrl).then((result) => {
        lazyPending.value = false;

        const badges = result.ok ? tabBadges(result.data) : undefined;

        if (badges !== undefined) {
            lazy.value = badges;
        } else if (!result.ok && isDev()) {
            console.warn("[oriel] The lazy tab badges could not be loaded.", result.failure);
        }
    });
});

function badgeOf(tab: TableTab): TableTabBadge | undefined {
    return tab.badgeLazy === true ? lazy.value[tab.key] : tab.badge;
}

function onClick(event: MouseEvent, key: string): void {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
    }

    event.preventDefault();
    props.select(key);
}
</script>

<template>
    <nav :aria-label="label" class="mb-4 flex flex-wrap items-center gap-1" data-slot="table-tabs">
        <div v-if="$slots.start" class="contents" data-slot="table-region" data-region="tabs-start"><slot name="start" /></div>
        <a
            v-for="tab in tabs"
            :key="tab.key"
            :href="mounted ? href(tab.key) : undefined"
            :aria-current="tab.active === true ? 'true' : undefined"
            class="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring aria-[current=true]:bg-muted aria-[current=true]:text-foreground aria-[current=true]:ring-1 aria-[current=true]:ring-border"
            data-slot="table-tab"
            :data-tab-key="tab.key"
            @click="onClick($event, tab.key)"
        >
            <component :is="resolveIcon(tab.icon)" v-if="tab.icon && tab.iconPosition !== 'after'" class="size-4" aria-hidden="true" />
            <span>{{ tab.label }}</span>
            <component :is="resolveIcon(tab.icon)" v-if="tab.icon && tab.iconPosition === 'after'" class="size-4" aria-hidden="true" />
            <!-- Seated on the page background: the danger badge is a tint, and over the current or hovered tab's muted fill its text falls below 4.5 to 1. -->
            <span v-if="badgeOf(tab)?.label" class="inline-flex rounded-4xl bg-background" data-slot="table-tab-badge">
                <OrielBadge :color="badgeOf(tab)?.color">
                    <component :is="resolveIcon(badgeOf(tab)?.icon ?? '')" v-if="badgeOf(tab)?.icon" aria-hidden="true" />
                    {{ badgeOf(tab)?.label }}
                </OrielBadge>
            </span>
            <LoaderCircle v-else-if="tab.badgeLazy === true && lazyPending" class="size-3.5 animate-spin" aria-hidden="true" data-slot="table-tab-badge-placeholder" />
        </a>
        <div v-if="$slots.end" class="contents" data-slot="table-region" data-region="tabs-end"><slot name="end" /></div>
    </nav>
</template>
