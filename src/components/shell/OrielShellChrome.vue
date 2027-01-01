<script setup lang="ts">
import { Link } from "@inertiajs/vue3";
import { ChevronDown, Search, X } from "@lucide/vue";
import { createReusableTemplate, until, useStorage } from "@vueuse/core";
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, useSlots } from "vue";
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Separator } from "@/components/ui/separator";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
    Sidebar,
    SidebarContent,
    SidebarFooter,
    SidebarGroup,
    SidebarGroupLabel,
    SidebarHeader,
    SidebarInset,
    SidebarMenu,
    SidebarMenuBadge,
    SidebarMenuButton,
    SidebarMenuItem,
    SidebarMenuSub,
    SidebarMenuSubButton,
    SidebarMenuSubItem,
    SidebarTrigger,
    useSidebar,
} from "@/components/ui/sidebar";
import OrielHookSlot from "@/components/OrielHookSlot";
import { searchShortcutYields } from "@/composables/orielGlobalSearch";
import { useInlineSides } from "@/composables/orielDirection";
import { matchesHotkey } from "@/composables/orielHotkeys";
import { holdsActiveChild, isNavigationItemActive, type OrielBreadcrumb, type OrielNavigationGroup, type OrielNavigationItem } from "@/composables/orielNavigation";
import { calloutSurface } from "@/lib/colorVariant";
import { resolveIcon } from "@/lib/iconRegistry";
import { maxWidthClass } from "@/lib/maxWidth";
import { navigableUrl } from "@/lib/navigableUrl";
import type { OrielShellLabels, OrielShellSearch } from "@/components/OrielShell.vue";
import OrielShellSearchField from "@/components/shell/OrielShellSearchField.vue";
import OrielShellTopNavigation from "@/components/shell/OrielShellTopNavigation.vue";
import { badgeOf, inlineBadgeClass, tooltipOf } from "@/components/shell/navigationBadge";
import { externalAttrs, iconComponent } from "@/components/shell/navigationItem";
import OrielShellNotifications from "@/components/shell/OrielShellNotifications.vue";
import OrielShellThemeSwitcher from "@/components/shell/OrielShellThemeSwitcher.vue";
import OrielShellUserMenu, { type OrielShellUser } from "@/components/shell/OrielShellUserMenu.vue";

/**
 * OrielShell's drawing, inside the vendored SidebarProvider so it can read the sidebar's context
 * (state, the phone sheet). Internal: never registered or exported (ADR-0016).
 */
const props = defineProps<{
    variant: "inset" | "sidebar";
    topNavigation: boolean;
    fullyCollapsible: boolean;
    brandName?: string;
    brandSubtitle?: string;
    homeUrl: string;
    searchUrl?: string;
    search: OrielShellSearch & { keyBindings: string[] };
    appearance?: "light" | "dark" | "system";
    user?: OrielShellUser;
    groups: OrielNavigationGroup[];
    activeUrl: string | null;
    breadcrumbs: OrielBreadcrumb[];
    title?: string;
    maxContentWidth: string;
    labels: OrielShellLabels;
}>();

const emit = defineEmits<{ appearance: [appearance: "light" | "dark" | "system"] }>();

const slots = useSlots();
const { state, open, isMobile, openMobile, setOpen, setOpenMobile } = useSidebar();

const { start } = useInlineSides();
const [DefineBrand, ReuseBrand] = createReusableTemplate();
const [DefineGroupItems, ReuseGroupItems] = createReusableTemplate<{ group: OrielNavigationGroup; index: number }>({ inheritAttrs: false });
const [DefineTrail, ReuseTrail] = createReusableTemplate();
const [DefineActions, ReuseActions] = createReusableTemplate();
const [DefineContent, ReuseContent] = createReusableTemplate();
const [DefineStart, ReuseStart] = createReusableTemplate();
const [DefineEnd, ReuseEnd] = createReusableTemplate();

// What the reader toggled, by group label. A group missing here follows the server's `collapsed`
// flag. localStorage is read when this component is set up, and the host draws in the browser only,
// so a closed group never paints open first.
const toggled = useStorage<Record<string, boolean>>("oriel.shell.collapsedGroups", {});
const railed = computed(() => state.value === "collapsed" && !isMobile.value);
// The rail has no room for a group header, so every item stays reachable there whatever was folded.
const foldable = (group: OrielNavigationGroup) => group.label !== undefined && group.collapsible !== false && !railed.value;
const isFolded = (group: OrielNavigationGroup) => toggled.value[group.label ?? ""] ?? group.collapsed === true;
const setGroupOpen = (group: OrielNavigationGroup, open: boolean) => {
    toggled.value = { ...toggled.value, [group.label ?? ""]: !open };
};

const sidebarId = useId();
const mainId = useId();

const field = ref<InstanceType<typeof OrielShellSearchField> | null>(null);

// The shell draws its own field, rail button and phone button only when the host left search to it.
const ownsSearch = () => props.searchUrl !== undefined && slots.search === undefined;

const itemHref = (item: OrielNavigationItem) => navigableUrl(item.url, `navigation item "${item.label}"`);
// A parent holding the current child is not itself current, as in v5.
const isCurrent = (item: OrielNavigationItem) => isNavigationItemActive(item, props.activeUrl) && !holdsActiveChild(item, props.activeUrl);
// A parent shows its children while it or one of them is the current page, as v5 does.
const opened = (item: OrielNavigationItem) => item.children !== undefined && (isNavigationItemActive(item, props.activeUrl) || holdsActiveChild(item, props.activeUrl));
const linkOf = (item: OrielNavigationItem) => (itemHref(item) === undefined ? "span" : item.external === true ? "a" : Link);
const crumbHref = (crumb: OrielBreadcrumb) => navigableUrl(crumb.url, `breadcrumb "${crumb.label}"`);

// The vendored badge's top-1.5 centres it in a 32px item; top-3 centres it in the sheet's 44px one.
const badgeClass = (item: OrielNavigationItem): string =>
    calloutSurface(item.badge?.color) === ""
        ? "max-md:peer-data-[size=default]/menu-button:top-3 bg-sidebar-foreground/9 peer-data-active/menu-button:bg-background peer-data-active/menu-button:ring-1 peer-data-active/menu-button:ring-sidebar-border"
        : `max-md:peer-data-[size=default]/menu-button:top-3 ring-1 ${calloutSurface(item.badge?.color)}`;

/** The field is not mounted in the rail or the closed sheet, so open the sidebar, wait, then focus it. */
async function openSearch(): Promise<void> {
    if (isMobile.value) {
        setOpenMobile(true);
    } else {
        setOpen(true);
    }

    await until(field).toBeTruthy();
    await nextTick();
    field.value?.focus();
}

// The field answers its own key bindings while mounted; this answers them while it is not.
function onSearchChord(event: KeyboardEvent): void {
    if (!ownsSearch() || field.value !== null || searchShortcutYields(event) || !props.search.keyBindings.some((binding) => matchesHotkey(binding, event))) {
        return;
    }

    event.preventDefault();
    void openSearch();
}

onMounted(() => document.addEventListener("keydown", onSearchChord));
onBeforeUnmount(() => document.removeEventListener("keydown", onSearchChord));

function skipToContent(event: MouseEvent): void {
    event.preventDefault();
    document.getElementById(mainId)?.focus();
}

function followed(): void {
    if (isMobile.value) {
        setOpenMobile(false);
    }
}
</script>

<template>
    <DefineBrand>
        <slot name="brand">
            <span class="flex aspect-square size-8 shrink-0 items-center justify-center rounded-lg bg-primary font-semibold text-primary-foreground" aria-hidden="true">{{ brandName?.charAt(0) }}</span>
            <span class="grid flex-1 text-start leading-tight">
                <span class="truncate font-semibold text-foreground">{{ brandName }}</span>
                <span v-if="brandSubtitle !== undefined" class="truncate text-xs text-muted-foreground group-hover/menu-button:text-sidebar-accent-foreground">{{ brandSubtitle }}</span>
            </span>
        </slot>
    </DefineBrand>

    <DefineGroupItems v-slot="{ group, index }">
        <SidebarMenu class="gap-1">
            <SidebarMenuItem v-for="(item, itemIndex) in group.items" :key="`${item.label}|${item.url}`">
                <SidebarMenuButton as-child :is-active="isCurrent(item)" :tooltip="item.label" :class="badgeOf(item) === undefined ? 'max-md:h-11' : 'pe-8 max-md:h-11'">
                    <component
                        :is="linkOf(item)"
                        :href="itemHref(item)"
                        v-bind="externalAttrs(item)"
                        :aria-current="isCurrent(item) ? 'page' : undefined"
                        :aria-label="badgeOf(item) === undefined ? undefined : `${item.label}, ${badgeOf(item)}`"
                        :aria-describedby="tooltipOf(item) === undefined ? undefined : `${sidebarId}-tip-${index}-${itemIndex}`"
                        :data-has-active-child="holdsActiveChild(item, activeUrl) ? 'true' : undefined"
                        class="data-[has-active-child=true]:font-medium"
                        data-slot="shell-item"
                        @click="followed"
                    >
                        <component :is="iconComponent(item, isCurrent(item))" v-if="iconComponent(item, isCurrent(item)) !== null" aria-hidden="true" />
                        <span
                            v-else
                            class="invisible flex size-4 shrink-0 items-center justify-center text-xs font-medium group-data-[collapsible=icon]:visible"
                            aria-hidden="true"
                            data-slot="shell-item-letter"
                        >
                            {{ item.label.charAt(0) }}
                        </span>
                        <span>{{ item.label }}</span>
                        <!--
                            The vendored badge ignores the pointer, so the hover trigger is this span over the
                            link's reserved trailing space: inside the link, a click on it still follows the
                            link and the item keeps its hover. Stopping pointermove keeps the rail tooltip's
                            trigger, the link, from opening and closing this one.
                        -->
                        <Tooltip v-if="tooltipOf(item) !== undefined">
                            <TooltipTrigger as="span" class="absolute inset-y-0 end-0 w-8 group-data-[collapsible=icon]:hidden" data-slot="shell-item-badge-tooltip" @pointermove.stop />
                            <TooltipContent>{{ tooltipOf(item) }}</TooltipContent>
                        </Tooltip>
                    </component>
                </SidebarMenuButton>
                <SidebarMenuBadge v-if="badgeOf(item) !== undefined" :class="badgeClass(item)" data-slot="shell-item-badge">{{ badgeOf(item) }}</SidebarMenuBadge>
                <span v-if="tooltipOf(item) !== undefined" :id="`${sidebarId}-tip-${index}-${itemIndex}`" hidden>{{ tooltipOf(item) }}</span>
                <SidebarMenuSub v-if="opened(item)">
                    <SidebarMenuSubItem v-for="(child, childIndex) in item.children" :key="`${child.label}|${child.url}`">
                        <SidebarMenuSubButton as-child :is-active="isCurrent(child)" class="max-md:h-10">
                            <component
                                :is="linkOf(child)"
                                :href="itemHref(child)"
                                v-bind="externalAttrs(child)"
                                :aria-current="isCurrent(child) ? 'page' : undefined"
                                :aria-label="badgeOf(child) === undefined ? undefined : `${child.label}, ${badgeOf(child)}`"
                                :aria-describedby="tooltipOf(child) === undefined ? undefined : `${sidebarId}-tip-${index}-${itemIndex}-${childIndex}`"
                                data-slot="shell-item"
                                @click="followed"
                            >
                                <component :is="iconComponent(child, isCurrent(child))" v-if="iconComponent(child, isCurrent(child)) !== null" aria-hidden="true" />
                                <span>{{ child.label }}</span>
                                <Tooltip v-if="badgeOf(child) !== undefined" :disabled="tooltipOf(child) === undefined">
                                    <TooltipTrigger as-child>
                                        <span :class="inlineBadgeClass(child, true)" data-slot="shell-item-badge">{{ badgeOf(child) }}</span>
                                    </TooltipTrigger>
                                    <TooltipContent v-if="tooltipOf(child) !== undefined">{{ tooltipOf(child) }}</TooltipContent>
                                </Tooltip>
                            </component>
                        </SidebarMenuSubButton>
                        <span v-if="tooltipOf(child) !== undefined" :id="`${sidebarId}-tip-${index}-${itemIndex}-${childIndex}`" hidden>{{ tooltipOf(child) }}</span>
                    </SidebarMenuSubItem>
                </SidebarMenuSub>
            </SidebarMenuItem>
        </SidebarMenu>
    </DefineGroupItems>

    <DefineTrail>
        <slot name="breadcrumbs" :breadcrumbs="breadcrumbs">
            <Breadcrumb v-if="breadcrumbs.length > 0" :aria-label="labels.breadcrumb" class="min-w-0">
                <BreadcrumbList>
                    <template v-for="(crumb, index) in breadcrumbs" :key="index">
                        <BreadcrumbSeparator v-if="index > 0" />
                        <BreadcrumbItem>
                            <BreadcrumbPage v-if="index === breadcrumbs.length - 1" class="font-medium">{{ crumb.label }}</BreadcrumbPage>
                            <BreadcrumbLink v-else-if="crumbHref(crumb) !== undefined" as-child>
                                <Link :href="crumbHref(crumb)">{{ crumb.label }}</Link>
                            </BreadcrumbLink>
                            <span v-else>{{ crumb.label }}</span>
                        </BreadcrumbItem>
                    </template>
                </BreadcrumbList>
            </Breadcrumb>
        </slot>
    </DefineTrail>

    <DefineActions>
        <Button v-if="isMobile && ownsSearch()" variant="ghost" size="icon" class="size-11" :aria-label="labels.search" data-slot="shell-phone-search" @click="openSearch">
            <Search />
        </Button>
        <slot name="bell">
            <OrielShellNotifications :labels="labels" />
        </slot>
        <OrielShellThemeSwitcher v-if="appearance !== undefined" :appearance="appearance" :labels="labels" @select="emit('appearance', $event)" />
        <OrielShellUserMenu v-if="user !== undefined" :user="user" :labels="labels" />
    </DefineActions>

    <DefineStart>
        <OrielHookSlot name="body-start" contained />
        <OrielHookSlot name="layout-start" contained />
    </DefineStart>

    <DefineEnd>
        <OrielHookSlot name="layout-end" contained />
        <OrielHookSlot name="body-end" contained />
    </DefineEnd>

    <DefineContent>
        <OrielHookSlot name="content-before" contained />
        <div class="flex-1 p-6" data-slot="shell-content">
            <div class="mx-auto w-full" :class="maxWidthClass(maxContentWidth)" data-slot="shell-content-limit">
                <div v-if="topNavigation && !isMobile && (breadcrumbs.length > 0 || slots.breadcrumbs !== undefined)" class="mb-4" data-slot="shell-trail">
                    <ReuseTrail />
                </div>
                <OrielHookSlot name="content-start" />
                <slot />
                <OrielHookSlot name="content-end" />
            </div>
        </div>
        <OrielHookSlot name="content-after" contained />
        <OrielHookSlot name="footer" contained />
    </DefineContent>

    <a
        :href="`#${mainId}`"
        class="sr-only z-50 rounded-md bg-background px-3 py-2 text-sm font-medium text-foreground shadow-sm focus:not-sr-only focus:fixed focus:start-2 focus:top-2"
        data-slot="shell-skip-link"
        @click="skipToContent"
    >
        {{ labels.skipToContent }}
    </a>

    <Sidebar v-if="!topNavigation || isMobile" :id="isMobile ? undefined : sidebarId" :role="isMobile ? undefined : 'complementary'" :variant="variant" :side="isMobile ? start : 'left'" :collapsible="fullyCollapsible ? 'offcanvas' : 'icon'">
        <OrielHookSlot name="sidebar-start" contained class="px-2 group-data-[collapsible=icon]:hidden" />
        <SidebarHeader>
            <OrielHookSlot name="sidebar-logo-before" contained class="px-0 py-0 group-data-[collapsible=icon]:hidden" />
            <SidebarMenu>
                <SidebarMenuItem class="flex items-center gap-1">
                    <SidebarMenuButton v-if="brandName !== undefined || slots.brand !== undefined" as-child size="lg" class="gap-3">
                        <component :is="navigableUrl(homeUrl, 'homeUrl') === undefined ? 'span' : Link" :href="navigableUrl(homeUrl, 'homeUrl')" data-slot="shell-brand" @click="followed">
                            <ReuseBrand />
                        </component>
                    </SidebarMenuButton>
                    <Button v-if="isMobile" variant="ghost" size="icon" class="size-11 shrink-0" :aria-label="labels.closeSidebar" data-slot="shell-close" @click="setOpenMobile(false)">
                        <X />
                    </Button>
                </SidebarMenuItem>
            </SidebarMenu>
            <OrielHookSlot name="sidebar-logo-after" contained class="px-0 py-0 group-data-[collapsible=icon]:hidden" />

            <slot v-if="slots.search !== undefined" name="search" />
            <OrielShellSearchField
                v-else-if="searchUrl !== undefined && (state === 'expanded' || isMobile)"
                ref="field"
                :url="searchUrl"
                :search="search"
                layout="column"
                :results-min-width="isMobile ? undefined : 'calc(var(--spacing) * 96)'"
                field-class="max-w-none [&_input]:h-9 [&_input]:border-sidebar-border [&_input]:bg-background"
            />
            <SidebarMenu v-else-if="searchUrl !== undefined">
                <SidebarMenuItem>
                    <SidebarMenuButton :tooltip="labels.search" data-slot="shell-rail-search" @click="openSearch">
                        <Search />
                        <span>{{ labels.search }}</span>
                    </SidebarMenuButton>
                </SidebarMenuItem>
            </SidebarMenu>
        </SidebarHeader>

        <SidebarContent>
            <nav :aria-label="labels.main" class="mt-2 flex flex-col gap-4" data-slot="shell-navigation">
                <OrielHookSlot name="sidebar-nav-start" contained class="px-2 group-data-[collapsible=icon]:hidden" />
                <SidebarGroup v-for="(group, index) in groups" :key="group.label ?? `ungrouped-${index}`" class="py-0" v-bind="group.extraSidebarAttributes">
                    <SidebarGroupLabel v-if="group.label !== undefined && !foldable(group)" class="gap-2 text-muted-foreground">
                        <component :is="resolveIcon(group.icon)" v-if="group.icon !== undefined && resolveIcon(group.icon) !== null" aria-hidden="true" />
                        <span class="min-w-0 truncate">{{ group.label }}</span>
                    </SidebarGroupLabel>
                    <Collapsible v-if="foldable(group)" :open="!isFolded(group)" class="group/collapsible" @update:open="setGroupOpen(group, $event)">
                        <SidebarGroupLabel as-child class="text-muted-foreground">
                            <CollapsibleTrigger class="w-full gap-2 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground">
                                <component :is="resolveIcon(group.icon)" v-if="group.icon !== undefined && resolveIcon(group.icon) !== null" aria-hidden="true" />
                                <span class="min-w-0 flex-1 truncate text-start">{{ group.label }}</span>
                                <ChevronDown class="transition-transform group-data-[state=open]/collapsible:rotate-180" aria-hidden="true" />
                            </CollapsibleTrigger>
                        </SidebarGroupLabel>
                        <CollapsibleContent>
                            <ReuseGroupItems :group="group" :index="index" />
                        </CollapsibleContent>
                    </Collapsible>
                    <ReuseGroupItems v-else :group="group" :index="index" />
                </SidebarGroup>
                <OrielHookSlot name="sidebar-nav-end" contained class="px-2 group-data-[collapsible=icon]:hidden" />
            </nav>
        </SidebarContent>

        <SidebarFooter v-if="slots.user !== undefined">
            <slot name="user" :collapsed="state === 'collapsed' && !isMobile" :is-mobile="isMobile" />
        </SidebarFooter>
        <OrielHookSlot name="sidebar-footer" contained class="px-2 group-data-[collapsible=icon]:hidden" />
    </Sidebar>

    <div v-if="topNavigation" class="flex min-w-0 flex-1 flex-col">
        <ReuseStart />
        <OrielHookSlot name="topbar-before" contained />
        <header class="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-2 border-b border-border bg-background px-4" data-slot="shell-topbar">
            <slot name="header">
                <OrielHookSlot name="topbar-start" />
                <SidebarTrigger
                    v-if="isMobile"
                    class="size-11 aria-expanded:bg-transparent aria-expanded:hover:bg-muted"
                    :aria-expanded="openMobile"
                    :aria-label="labels.toggleSidebar"
                />
                <span v-if="isMobile" class="min-w-0 truncate font-medium text-foreground" data-slot="shell-title">{{ title }}</span>
                <template v-else>
                    <OrielHookSlot name="topbar-logo-before" />
                    <component
                        :is="navigableUrl(homeUrl, 'homeUrl') === undefined ? 'span' : Link"
                        v-if="brandName !== undefined || slots.brand !== undefined"
                        :href="navigableUrl(homeUrl, 'homeUrl')"
                        class="flex shrink-0 items-center gap-3 rounded-md pe-2 outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                        data-slot="shell-brand"
                    >
                        <ReuseBrand />
                    </component>
                    <OrielHookSlot name="topbar-logo-after" />
                    <OrielShellTopNavigation :groups="groups" :active-url="activeUrl" :label="labels.main" />
                </template>

                <div class="ms-auto flex shrink-0 items-center gap-2">
                    <template v-if="!isMobile">
                        <slot v-if="slots.search !== undefined" name="search" />
                        <OrielShellSearchField v-else-if="searchUrl !== undefined" ref="field" :url="searchUrl" :search="search" layout="row" container-class="shrink-0" field-class="w-64 max-w-none flex-none [&_input]:h-9" />
                        <slot name="user" :collapsed="true" :is-mobile="false" />
                    </template>
                    <ReuseActions />
                </div>
                <OrielHookSlot name="topbar-end" />
            </slot>
        </header>
        <OrielHookSlot name="topbar-after" contained />

        <SidebarInset :id="mainId" tabindex="-1" class="min-w-0 outline-none">
            <ReuseContent />
        </SidebarInset>
        <ReuseEnd />
    </div>

    <SidebarInset
        v-else
        :id="mainId"
        tabindex="-1"
        class="min-w-0 outline-none md:peer-data-[variant=inset]:border md:peer-data-[variant=inset]:border-border"
    >
        <ReuseStart />
        <OrielHookSlot name="topbar-before" contained />
        <header class="flex h-14 shrink-0 items-center gap-2 border-b border-border px-4" data-slot="shell-header">
            <slot name="header">
                <OrielHookSlot name="topbar-start" />
                <SidebarTrigger
                    class="size-8 aria-expanded:bg-transparent aria-expanded:hover:bg-muted max-md:size-11"
                    :aria-expanded="isMobile ? openMobile : open"
                    :aria-controls="isMobile ? undefined : sidebarId"
                    :aria-label="labels.toggleSidebar"
                />
                <Separator v-if="breadcrumbs.length > 0 || slots.breadcrumbs !== undefined" orientation="vertical" class="data-[orientation=vertical]:h-4 data-[orientation=vertical]:self-center max-md:hidden" />

                <span v-if="isMobile" class="min-w-0 truncate font-medium text-foreground" data-slot="shell-title">{{ title }}</span>
                <ReuseTrail v-else />

                <div class="ms-auto flex shrink-0 items-center gap-2">
                    <ReuseActions />
                </div>
                <OrielHookSlot name="topbar-end" />
            </slot>
        </header>
        <OrielHookSlot name="topbar-after" contained />

        <ReuseContent />
        <ReuseEnd />
    </SidebarInset>
</template>
