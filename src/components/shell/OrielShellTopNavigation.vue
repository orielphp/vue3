<script setup lang="ts">
import { Link } from "@inertiajs/vue3";
import { ChevronDown } from "@lucide/vue";
import { createReusableTemplate } from "@vueuse/core";
import { useId } from "vue";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { holdsActiveChild, isNavigationItemActive, type OrielNavigationGroup, type OrielNavigationItem } from "@/composables/orielNavigation";
import { navigableUrl } from "@/lib/navigableUrl";
import { badgeOf, inlineBadgeClass, tooltipOf } from "@/components/shell/navigationBadge";
import { externalAttrs, iconComponent } from "@/components/shell/navigationItem";

/**
 * The navigation in the top bar (v5's `topNavigation()`): an ungrouped item is a link, a labelled
 * group is a menu button holding its items, and the same badges and current mark the sidebar draws.
 * Internal: never registered or exported (ADR-0016).
 */
const props = defineProps<{ groups: OrielNavigationGroup[]; activeUrl: string | null; label: string }>();

const id = useId();
const [DefineItem, ReuseItem] = createReusableTemplate<{ item: OrielNavigationItem; menu: boolean }>();
const [DefineEntry, ReuseEntry] = createReusableTemplate<{ item: OrielNavigationItem }>();

const itemHref = (item: OrielNavigationItem) => navigableUrl(item.url, `navigation item "${item.label}"`);
const holdsCurrent = (item: OrielNavigationItem) => isNavigationItemActive(item, props.activeUrl) || holdsActiveChild(item, props.activeUrl);
// A parent holding the current child is not itself current, as in v5.
const isCurrent = (item: OrielNavigationItem) => isNavigationItemActive(item, props.activeUrl) && !holdsActiveChild(item, props.activeUrl);
const holdsActive = (group: OrielNavigationGroup) => group.items.some(holdsCurrent);
const linkOf = (item: OrielNavigationItem) => (itemHref(item) === undefined ? "span" : item.external === true ? "a" : Link);
const tipId = (item: OrielNavigationItem) => `${id}-tip-${encodeURIComponent(`${item.label}|${item.url}`)}`;
</script>

<template>
    <DefineItem v-slot="{ item, menu }">
        <component :is="iconComponent(item, isCurrent(item))" v-if="iconComponent(item, isCurrent(item)) !== null" aria-hidden="true" />
        <span>{{ item.label }}</span>
        <Tooltip v-if="badgeOf(item) !== undefined" :disabled="tooltipOf(item) === undefined">
            <TooltipTrigger as-child>
                <span :class="inlineBadgeClass(item, menu)" data-slot="shell-item-badge">{{ badgeOf(item) }}</span>
            </TooltipTrigger>
            <TooltipContent v-if="tooltipOf(item) !== undefined">{{ tooltipOf(item) }}</TooltipContent>
        </Tooltip>
        <span v-if="tooltipOf(item) !== undefined" :id="tipId(item)" hidden>{{ tooltipOf(item) }}</span>
    </DefineItem>

    <DefineEntry v-slot="{ item }">
        <DropdownMenuItem as-child class="aria-[current=page]:bg-muted aria-[current=page]:font-medium">
            <component
                :is="linkOf(item)"
                :href="itemHref(item)"
                v-bind="externalAttrs(item)"
                :aria-current="isCurrent(item) ? 'page' : undefined"
                :aria-label="badgeOf(item) === undefined ? undefined : `${item.label}, ${badgeOf(item)}`"
                :aria-describedby="tooltipOf(item) === undefined ? undefined : tipId(item)"
                data-slot="shell-item"
            >
                <ReuseItem :item="item" :menu="true" />
            </component>
        </DropdownMenuItem>
    </DefineEntry>

    <nav :aria-label="label" class="min-w-0 flex-1 overflow-x-auto p-1" data-slot="shell-topbar-navigation">
        <ul class="flex items-center gap-1 [&>li]:shrink-0">
            <template v-for="(group, index) in groups" :key="group.label ?? `ungrouped-${index}`">
                <li v-if="group.label !== undefined" v-bind="group.extraTopbarAttributes">
                    <DropdownMenu>
                        <DropdownMenuTrigger as-child>
                            <Button variant="ghost" class="h-9 gap-1.5 px-3 data-[active=true]:bg-muted data-[active=true]:font-medium" :data-active="holdsActive(group) ? 'true' : undefined" data-slot="shell-topbar-group">
                                {{ group.label }}
                                <ChevronDown aria-hidden="true" />
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="start" class="w-auto min-w-48" data-slot="shell-topbar-menu">
                            <template v-for="(item, position) in group.items" :key="`${item.label}|${item.url}`">
                                <DropdownMenuSeparator v-if="item.children !== undefined && position > 0" />
                                <ReuseEntry :item="item" />
                                <ReuseEntry v-for="child in item.children ?? []" :key="`${child.label}|${child.url}`" :item="child" />
                                <DropdownMenuSeparator v-if="item.children !== undefined && position < group.items.length - 1" />
                            </template>
                        </DropdownMenuContent>
                    </DropdownMenu>
                </li>
                <li v-for="item in group.label === undefined ? group.items : []" :key="`${item.label}|${item.url}`">
                    <DropdownMenu v-if="item.children !== undefined">
                        <DropdownMenuTrigger as-child>
                            <Button variant="ghost" class="h-9 gap-1.5 px-3 data-[active=true]:bg-muted data-[active=true]:font-medium" :data-active="holdsCurrent(item) ? 'true' : undefined" data-slot="shell-topbar-parent">
                                <component :is="iconComponent(item, isCurrent(item))" v-if="iconComponent(item, isCurrent(item)) !== null" aria-hidden="true" />
                                {{ item.label }}
                                <ChevronDown aria-hidden="true" />
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="start" class="w-auto min-w-48" data-slot="shell-topbar-menu">
                            <ReuseEntry :item="item" />
                            <ReuseEntry v-for="child in item.children" :key="`${child.label}|${child.url}`" :item="child" />
                        </DropdownMenuContent>
                    </DropdownMenu>
                    <Button
                        v-else
                        as-child
                        variant="ghost"
                        class="h-9 gap-1.5 px-3 aria-[current=page]:bg-muted aria-[current=page]:font-medium"
                    >
                        <component
                            :is="linkOf(item)"
                            :href="itemHref(item)"
                            v-bind="externalAttrs(item)"
                            :aria-current="isCurrent(item) ? 'page' : undefined"
                            :aria-label="badgeOf(item) === undefined ? undefined : `${item.label}, ${badgeOf(item)}`"
                            :aria-describedby="tooltipOf(item) === undefined ? undefined : tipId(item)"
                            data-slot="shell-item"
                        >
                            <ReuseItem :item="item" :menu="false" />
                        </component>
                    </Button>
                </li>
            </template>
        </ul>
    </nav>
</template>
