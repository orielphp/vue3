<script lang="ts">
/** Passed through to OrielGlobalSearch. */
export interface OrielShellSearch {
    /** `['meta+k', 'ctrl+k']` when absent; `[]` claims none. */
    keyBindings?: string[];
    label?: string;
    placeholder?: string;
    debounceMs?: number;
    keyBindingSuffix?: boolean;
}

/** The shell's own accessible names and chrome strings, English by default. */
export interface OrielShellLabels {
    main: string;
    breadcrumb: string;
    skipToContent: string;
    switchToDark: string;
    switchToLight: string;
    closeSidebar: string;
    /** The sidebar trigger's name, upstream's hidden text by default. */
    toggleSidebar: string;
    search: string;
}
</script>

<script setup lang="ts">
import { usePage } from "@inertiajs/vue3";
import { usePreferredDark } from "@vueuse/core";
import { computed, onBeforeUnmount, onMounted } from "vue";
import { SidebarProvider } from "@/components/ui/sidebar";
import OrielModalHost from "@/components/OrielModalHost.vue";
import OrielToaster from "@/components/OrielToaster.vue";
import OrielShellChrome from "@/components/shell/OrielShellChrome.vue";
import { isTyping } from "@/composables/orielHotkeys";
import { activeNavigationUrl, useOrielNavigation, type OrielBreadcrumb, type OrielNavigationGroup } from "@/composables/orielNavigation";

/**
 * The default application shell (ADR-0154): the vendored shadcn-vue sidebar in its inset look, a
 * header row with the breadcrumb trail, global search in the sidebar, and the modal and toast hosts
 * mounted once. A host mounts it as its persistent layout with the Inertia page in the default
 * slot. Its props, slots and emits are a public contract (ADR-0052 D2); a host that wants other
 * chrome keeps the data through useOrielNavigation().
 */
defineOptions({ inheritAttrs: false });

const props = withDefaults(
    defineProps<{
        variant?: "inset" | "sidebar";
        brandName?: string;
        brandSubtitle?: string;
        homeUrl?: string;
        /** OrielSearch::routes()'s endpoint; absent draws no search. */
        searchUrl?: string;
        search?: OrielShellSearch;
        /** Bound with v-model:appearance; unbound draws no theme toggle. */
        appearance?: "light" | "dark" | "system";
        /** The host's reading of the sidebar_state cookie, for a server rendered first paint. */
        defaultOpen?: boolean;
        open?: boolean;
        navigation?: OrielNavigationGroup[];
        breadcrumbs?: OrielBreadcrumb[];
        mountHosts?: boolean;
        toaster?: { alignment?: "start" | "left" | "center" | "end" | "right"; verticalAlignment?: "start" | "center" | "end" };
        labels?: Partial<OrielShellLabels>;
    }>(),
    {
        variant: "inset",
        brandName: undefined,
        brandSubtitle: undefined,
        homeUrl: "/",
        searchUrl: undefined,
        search: () => ({}),
        appearance: undefined,
        // Unset rather than false, so the vendored provider reads its cookie and stays uncontrolled.
        defaultOpen: undefined,
        open: undefined,
        navigation: undefined,
        breadcrumbs: undefined,
        mountHosts: true,
        toaster: () => ({}),
        labels: () => ({}),
    },
);

const emit = defineEmits<{
    "update:appearance": [appearance: "light" | "dark"];
    "update:open": [open: boolean];
}>();

const slots = defineSlots<{
    default?: () => unknown;
    brand?: () => unknown;
    search?: () => unknown;
    user?: (props: { collapsed: boolean; isMobile: boolean }) => unknown;
    header?: () => unknown;
    breadcrumbs?: (props: { breadcrumbs: OrielBreadcrumb[] }) => unknown;
    bell?: () => unknown;
}>();

// Only the slots the host filled are forwarded, since the chrome draws its own default for an absent one.
const plainSlots = () => (["default", "brand", "search", "header", "bell"] as const).filter((name) => slots[name] !== undefined);

const page = usePage();
const pageNavigation = useOrielNavigation();
const prefersDark = usePreferredDark();

const groups = computed(() => props.navigation ?? pageNavigation.groups.value);
const activeUrl = computed(() => (props.navigation === undefined ? pageNavigation.activeUrl.value : activeNavigationUrl(props.navigation, page.url)));
const breadcrumbs = computed(() => props.breadcrumbs ?? pageNavigation.breadcrumbs.value);
const title = computed(() => (typeof page.props.title === "string" ? page.props.title : undefined));

// ADR-0154 Q8 (b): inside the shell the search claims Cmd and Ctrl plus K unless the host names
// its own bindings or clears them.
const search = computed(() => ({ keyBindingSuffix: true, ...props.search, keyBindings: props.search.keyBindings ?? ["meta+k", "ctrl+k"] }));

const labels = computed<OrielShellLabels>(() => ({
    main: "Main",
    breadcrumb: "Breadcrumb",
    skipToContent: "Skip to content",
    switchToDark: "Switch to dark theme",
    switchToLight: "Switch to light theme",
    closeSidebar: "Close sidebar",
    toggleSidebar: "Toggle Sidebar",
    search: "Search",
    ...props.labels,
}));

const theme = computed<"light" | "dark" | undefined>(() =>
    props.appearance === "system" ? (prefersDark.value ? "dark" : "light") : props.appearance,
);

/**
 * D8: the vendored provider toggles on Cmd or Ctrl plus B from a window listener. Stopping the
 * chord at the document while focus is in a field keeps it the field's (bold), with no vendored
 * edit; other document listeners still hear it.
 */
function yieldChordToFields(event: KeyboardEvent): void {
    if (event.key === "b" && (event.metaKey || event.ctrlKey) && isTyping(event.target)) {
        event.stopPropagation();
    }
}

onMounted(() => document.addEventListener("keydown", yieldChordToFields));
onBeforeUnmount(() => document.removeEventListener("keydown", yieldChordToFields));
</script>

<template>
    <SidebarProvider v-bind="$attrs" :default-open="defaultOpen" :open="open" @update:open="emit('update:open', $event)">
        <OrielShellChrome
            :variant="variant"
            :brand-name="brandName"
            :brand-subtitle="brandSubtitle"
            :home-url="homeUrl"
            :search-url="searchUrl"
            :search="search"
            :theme="theme"
            :groups="groups"
            :active-url="activeUrl"
            :breadcrumbs="breadcrumbs"
            :title="title"
            :labels="labels"
            @toggle-theme="emit('update:appearance', theme === 'dark' ? 'light' : 'dark')"
        >
            <template v-for="name in plainSlots()" #[name]>
                <slot :name="name" />
            </template>
            <template v-if="slots.user !== undefined" #user="scope">
                <slot name="user" v-bind="scope" />
            </template>
            <template v-if="slots.breadcrumbs !== undefined" #breadcrumbs="scope">
                <slot name="breadcrumbs" v-bind="scope" />
            </template>
        </OrielShellChrome>
    </SidebarProvider>

    <template v-if="mountHosts">
        <OrielModalHost />
        <OrielToaster v-bind="toaster" :theme="appearance === undefined ? 'system' : theme" />
    </template>
</template>
