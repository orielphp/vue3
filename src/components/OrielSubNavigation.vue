<script setup lang="ts">
import { Link } from "@inertiajs/vue3";
import { ChevronDown } from "@lucide/vue";
import { createReusableTemplate } from "@vueuse/core";
import { computed, useId } from "vue";
import { badgeOf, inlineBadgeClass, tooltipOf } from "@/components/shell/navigationBadge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { OrielNavigationItem } from "@/composables/orielNavigation";
import { resolveIcon } from "@/lib/iconRegistry";
import { navigableUrl } from "@/lib/navigableUrl";

/**
 * A page's sub navigation (v5's `getRecordSubNavigation()` and `getSubNavigation()`) around its
 * content: sibling pages as links, the current one `aria-current="page"`, the ones with a group
 * under its label. From `md`, `start` and `end` draw a column beside the content and `top` a row of
 * tabs above it, as v5's three `SubNavigationPosition` cases. Below `md` all three are v5's
 * dropdown: a button named for the current item, its menu the groups as headers over every link.
 */
interface SubNavigationItem extends OrielNavigationItem {
    group?: string;
}

const props = defineProps<{
    items?: SubNavigationItem[];
    position?: "start" | "end" | "top";
    label?: string;
}>();

const id = useId();
const [DefineContent, ReuseContent] = createReusableTemplate<{
    item: SubNavigationItem;
    iconClass?: string;
    menu: boolean;
}>();
const position = computed(() => props.position ?? "start");
const items = computed(() =>
    (props.items ?? []).map((item) => ({
        ...item,
        href: navigableUrl(item.url, `sub navigation item "${item.label}"`),
    })),
);
// The server orders the ungrouped items first and keeps a group's items together, so a run of one label is a group.
const sections = computed(() => {
    const runs: { label?: string; key: string; items: typeof items.value }[] = [];

    for (const item of items.value) {
        const last = runs.at(-1);

        if (last !== undefined && last.label === item.group) {
            last.items.push(item);
        } else {
            runs.push({
                label: item.group,
                key: `${runs.length}-${item.group ?? ""}`,
                items: [item],
            });
        }
    }

    return runs;
});
const current = computed(() => items.value.find((item) => item.active === true)?.label ?? props.label);
const nameOf = (item: SubNavigationItem) => (badgeOf(item) === undefined ? undefined : `${item.label}, ${badgeOf(item)}`);
const linkClass = (top: boolean) =>
    `hover:text-foreground hover:bg-muted focus-visible:ring-ring/50 flex items-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium outline-none focus-visible:ring-[3px] aria-[current=page]:text-foreground ${
        top ? "text-foreground/60 dark:text-muted-foreground aria-[current=page]:bg-background aria-[current=page]:shadow-sm" : "text-muted-foreground aria-[current=page]:bg-muted"
    }`;
</script>

<template>
    <DefineContent v-slot="{ item, iconClass, menu }">
        <component :is="resolveIcon(item.icon)" v-if="item.icon !== undefined && resolveIcon(item.icon) !== null" :class="iconClass" aria-hidden="true" />
        <span>{{ item.label }}</span>
        <TooltipProvider v-if="badgeOf(item) !== undefined">
            <Tooltip :disabled="tooltipOf(item) === undefined">
                <TooltipTrigger as-child>
                    <span :class="[inlineBadgeClass(item, menu), 'text-foreground']" data-slot="shell-item-badge">{{ badgeOf(item) }}</span>
                </TooltipTrigger>
                <TooltipContent v-if="tooltipOf(item) !== undefined">{{ tooltipOf(item) }}</TooltipContent>
            </Tooltip>
        </TooltipProvider>
    </DefineContent>

    <div data-slot="sub-navigation" :data-position="position" class="flex flex-col gap-6" :class="position === 'top' ? '' : 'md:flex-row md:items-start'">
        <!--
          The phone menu: below md, for every position, above everything, as v5 draws it above its
          page header. Its two hook points wrap the button.
        -->
        <div class="flex flex-col gap-2 md:hidden" data-region="mobile">
            <div v-if="$slots['mobile-before']" class="contents" data-region="mobile-before">
                <slot name="mobile-before" />
            </div>
            <DropdownMenu :modal="false">
                <DropdownMenuTrigger as-child>
                    <Button variant="outline" class="w-full justify-between" data-slot="sub-navigation-mobile-trigger">
                        <span class="truncate">{{ current }}</span>
                        <ChevronDown aria-hidden="true" />
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" class="min-w-56">
                    <template v-for="section in sections" :key="section.key">
                        <DropdownMenuLabel v-if="section.label !== undefined">{{ section.label }}</DropdownMenuLabel>
                        <DropdownMenuItem v-for="item in section.items" :key="item.url" as-child class="aria-[current=page]:bg-muted aria-[current=page]:font-medium">
                            <component
                                :is="item.href === undefined ? 'span' : Link"
                                :href="item.href"
                                :aria-current="item.active === true ? 'page' : undefined"
                                :aria-label="nameOf(item)"
                            >
                                <ReuseContent :item="item" :menu="true" />
                            </component>
                        </DropdownMenuItem>
                    </template>
                </DropdownMenuContent>
            </DropdownMenu>
            <div v-if="$slots['mobile-after']" class="contents" data-region="mobile-after">
                <slot name="mobile-after" />
            </div>
        </div>
        <!--
          The column the list sits in: v5's start, top and end hooks are siblings of the list, so
          they stack with it and take its width and order.
        -->
        <div
            class="hidden shrink-0 flex-col gap-2 md:flex"
            :class="position === 'top' ? '' : position === 'end' ? 'md:order-last md:w-56' : 'md:w-56'"
            data-slot="sub-navigation-aside"
        >
            <div v-if="$slots.before" class="contents" data-region="before">
                <slot name="before" />
            </div>
            <nav :aria-label="label" data-slot="sub-navigation-nav">
                <div v-if="$slots['sidebar-before']" class="mb-2" data-region="sidebar-before">
                    <slot name="sidebar-before" />
                </div>
                <ul class="flex gap-1" :class="position === 'top' ? 'bg-muted w-fit max-w-full flex-wrap rounded-lg p-1' : 'flex-col'">
                    <template v-for="section in sections" :key="section.key">
                        <template v-if="section.label === undefined">
                            <li v-for="item in section.items" :key="item.url">
                                <component
                                    :is="item.href === undefined ? 'span' : Link"
                                    :href="item.href"
                                    :aria-current="item.active === true ? 'page' : undefined"
                                    :aria-label="nameOf(item)"
                                    :class="linkClass(position === 'top')"
                                    data-slot="sub-navigation-item"
                                >
                                    <ReuseContent :item="item" icon-class="size-4 shrink-0" :menu="false" />
                                </component>
                            </li>
                        </template>
                        <li
                            v-else
                            :class="
                                position === 'top' ? 'flex items-center gap-1 not-first:border-s not-first:border-border not-first:ms-1 not-first:ps-2' : 'mt-2 flex flex-col gap-1'
                            "
                        >
                            <p
                                :id="`${id}-${section.key}`"
                                class="px-3 text-xs font-medium"
                                :class="position === 'top' ? 'text-foreground/60 dark:text-muted-foreground' : 'text-muted-foreground'"
                                data-slot="sub-navigation-group-label"
                            >
                                {{ section.label }}
                            </p>
                            <ul :aria-labelledby="`${id}-${section.key}`" class="flex gap-1" :class="position === 'top' ? '' : 'flex-col'">
                                <li v-for="item in section.items" :key="item.url">
                                    <component
                                        :is="item.href === undefined ? 'span' : Link"
                                        :href="item.href"
                                        :aria-current="item.active === true ? 'page' : undefined"
                                        :aria-label="nameOf(item)"
                                        :class="linkClass(position === 'top')"
                                        data-slot="sub-navigation-item"
                                    >
                                        <ReuseContent :item="item" icon-class="size-4 shrink-0" :menu="false" />
                                    </component>
                                </li>
                            </ul>
                        </li>
                    </template>
                </ul>
                <div v-if="$slots['sidebar-after']" class="mt-2" data-region="sidebar-after">
                    <slot name="sidebar-after" />
                </div>
            </nav>
            <div v-if="$slots.after" class="contents" data-region="after">
                <slot name="after" />
            </div>
        </div>
        <div class="flex min-w-0 flex-1 flex-col gap-6" data-slot="sub-navigation-content">
            <slot />
        </div>
    </div>
</template>
