<script setup lang="ts">
import { Link } from "@inertiajs/vue3";
import { computed } from "vue";
import { resolveIcon } from "@/lib/iconRegistry";
import { navigableUrl } from "@/lib/navigableUrl";

/**
 * A record page's sub navigation (v5's `getRecordSubNavigation()`) around the page's content: its
 * sibling pages as links, the current one `aria-current="page"`. `start` and `end` draw a column
 * beside the content from `lg`, stacked above it below; `top` draws a row of tabs above it, as
 * v5's three `SubNavigationPosition` cases.
 */
interface SubNavigationItem {
    label: string;
    url: string;
    icon?: string;
    active?: boolean;
}

const props = defineProps<{
    items?: SubNavigationItem[];
    position?: "start" | "end" | "top";
    label?: string;
}>();

const position = computed(() => props.position ?? "start");
const items = computed(() => (props.items ?? []).map((item) => ({ ...item, href: navigableUrl(item.url, `sub navigation item "${item.label}"`) })));
</script>

<template>
    <div
        data-slot="sub-navigation"
        :data-position="position"
        class="flex flex-col gap-6"
        :class="position === 'top' ? '' : 'lg:flex-row lg:items-start'"
    >
        <nav
            :aria-label="label"
            class="shrink-0"
            :class="position === 'top' ? '' : position === 'end' ? 'lg:order-last lg:w-56' : 'lg:w-56'"
            data-slot="sub-navigation-nav"
        >
            <ul
                class="flex gap-1"
                :class="position === 'top' ? 'bg-muted w-fit max-w-full flex-wrap rounded-lg p-1' : 'flex-wrap lg:flex-col'"
            >
                <li v-for="item in items" :key="item.url">
                    <component
                        :is="item.href === undefined ? 'span' : Link"
                        :href="item.href"
                        :aria-current="item.active === true ? 'page' : undefined"
                        class="hover:text-foreground hover:bg-muted focus-visible:ring-ring/50 flex items-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium outline-none focus-visible:ring-[3px] aria-[current=page]:text-foreground"
                        :class="position === 'top' ? 'text-foreground/60 dark:text-muted-foreground aria-[current=page]:bg-background aria-[current=page]:shadow-sm' : 'text-muted-foreground aria-[current=page]:bg-muted'"
                        data-slot="sub-navigation-item"
                    >
                        <component :is="resolveIcon(item.icon)" v-if="item.icon !== undefined && resolveIcon(item.icon) !== null" class="size-4 shrink-0" aria-hidden="true" />
                        <span>{{ item.label }}</span>
                    </component>
                </li>
            </ul>
        </nav>
        <div class="flex min-w-0 flex-1 flex-col gap-6" data-slot="sub-navigation-content">
            <slot />
        </div>
    </div>
</template>
