<script setup lang="ts">
import { router } from "@inertiajs/vue3";
import { Search } from "@lucide/vue";
import { computed, onBeforeUnmount, onMounted, ref, useId, watch } from "vue";
import { Input } from "@/components/ui/input";
import { GLOBAL_SEARCH_DEBOUNCE_MS, useGlobalSearch, type GlobalSearchResult } from "@/composables/orielGlobalSearch";
import { cn } from "@/lib/utils";

/**
 * The global search palette (ADR-0052 D2).
 *
 * This is a HOST-MOUNTED component, the third after OrielToaster (ADR-0007) and
 * OrielModalHost: the application mounts it in its own persistent layout, not
 * inside the wire, because Oriel owns no app shell and a per-page search box
 * cannot outlive its page. Everything it needs therefore arrives as PROPS
 * rather than as wire chrome, and those props are as much a public contract as
 * a node's shape is. They are documented in `docs/` accordingly.
 *
 * The shape is v5's: an inline input with a results panel below it, NOT a
 * modal palette. The panel is a plain positioned element rather than the
 * vendored Popover, for the reason ADR-0031 D7 already recorded when it
 * hand-composed the filter combobox: nesting a portalled focus scope inside a
 * combobox fights over focus, and an aria-activedescendant combobox needs the
 * input to KEEP focus while the cursor moves.
 *
 * Accessibility is a deliberate divergence rather than a port. v5's
 * `global-search.blade.php` contains zero `aria` attributes and no `role`: no
 * combobox semantics, no live region, and result navigation done purely with
 * Alpine focus moves. Verified at v5.7.5 by grepping that template. Per the
 * project doctrine (parity is the floor), this implements the WAI-ARIA combobox
 * pattern properly: `role="combobox"` with `aria-expanded`/`aria-controls`/
 * `aria-activedescendant`, a `role="listbox"` panel whose groups are
 * `role="group"` labelled by their heading, and a polite live region that
 * announces the result count.
 */
const props = withDefaults(
    defineProps<{
        /** The endpoint OrielSearch::routes() registered. Required. */
        url: string;
        /** The input's accessible name, and its placeholder. */
        label?: string;
        placeholder?: string;
        /**
         * Opt-in open shortcut, e.g. ["meta+k", "ctrl+k"]. Default is NONE,
         * which is v5's own default (`globalSearchKeyBindings = []`, v5.7.5):
         * a host-mounted component must not claim a global shortcut an
         * application may already use.
         */
        keyBindings?: string[];
        debounceMs?: number;
        emptyMessage?: string;
        loadingMessage?: string;
        class?: string;
    }>(),
    {
        label: "Search",
        placeholder: "Search…",
        keyBindings: () => [],
        debounceMs: GLOBAL_SEARCH_DEBOUNCE_MS,
        emptyMessage: "No search results found.",
        loadingMessage: "Searching…",
        class: undefined,
    },
);

const query = ref("");
const open = ref(false);
const activeIndex = ref(-1);
// The ref lands on the vendored Input COMPONENT, whose root element is the
// <input> itself, so focusing goes through $el. Reading .focus() off the
// component instance silently does nothing until it throws, which is exactly
// what the opt-in shortcut test caught.
const input = ref<{ $el: HTMLInputElement } | null>(null);

const panelId = useId();
// The listbox is a SEPARATE element from the panel, and only exists when there
// are options in it. axe is right to insist: `role="listbox"` on the panel made
// the loading and empty states a listbox with no options, which is an
// aria-required-children violation, and the two states that most need to be
// readable were the two that were broken.
const listboxId = `${panelId}-listbox`;
const optionId = (index: number): string => `${panelId}-option-${index}`;

const { active, loading, groups, count } = useGlobalSearch({
    url: () => props.url,
    query,
    debounceMs: () => props.debounceMs,
});

// The flat walk order the keyboard model uses, which is the panel's visual
// order across group boundaries rather than per group.
const flat = computed<GlobalSearchResult[]>(() => groups.value.flatMap((group) => group.results));

const indexOf = (groupIndex: number, resultIndex: number): number =>
    groups.value.slice(0, groupIndex).reduce((total, group) => total + group.results.length, 0) + resultIndex;

const showPanel = computed(() => open.value && (active.value || loading.value));

// What the live region says. Loading is announced too, because a slow endpoint
// with no announcement is indistinguishable from a broken one.
const announcement = computed(() => {
    if (!active.value) {
        return "";
    }

    if (loading.value) {
        return props.loadingMessage;
    }

    return count.value === 0 ? props.emptyMessage : `${count.value} result${count.value === 1 ? "" : "s"}`;
});

// A new result set invalidates the cursor: keeping index 3 across a term change
// would leave aria-activedescendant pointing at an option that is now something
// else entirely.
watch(flat, () => {
    activeIndex.value = -1;
});

function move(delta: number): void {
    if (flat.value.length === 0) {
        return;
    }

    const next = activeIndex.value + delta;

    // Wraps, matching every other list in this codebase.
    activeIndex.value = next < 0 ? flat.value.length - 1 : next >= flat.value.length ? 0 : next;
}

function choose(result: GlobalSearchResult | undefined): void {
    if (result === undefined) {
        return;
    }

    close();
    query.value = "";
    router.visit(result.url);
}

function close(): void {
    open.value = false;
    activeIndex.value = -1;
}

function onKeydown(event: KeyboardEvent): void {
    if (event.key === "ArrowDown") {
        event.preventDefault();
        open.value = true;
        move(1);

        return;
    }

    if (event.key === "ArrowUp") {
        event.preventDefault();
        move(-1);

        return;
    }

    if (event.key === "Enter") {
        // Only when the reader has actually picked a row. With no cursor, Enter
        // is left alone so a surrounding form behaves normally.
        if (activeIndex.value >= 0) {
            event.preventDefault();
            choose(flat.value[activeIndex.value]);
        }

        return;
    }

    if (event.key === "Escape") {
        // First Escape closes the panel, a second clears the term: the same
        // two-step every combobox in this codebase uses.
        if (open.value && showPanel.value) {
            event.preventDefault();
            close();

            return;
        }

        query.value = "";
    }
}

function matchesBinding(event: KeyboardEvent, binding: string): boolean {
    const parts = binding.toLowerCase().split("+");
    const key = parts[parts.length - 1] ?? "";

    return (
        event.key.toLowerCase() === key &&
        parts.includes("meta") === event.metaKey &&
        parts.includes("ctrl") === event.ctrlKey &&
        parts.includes("shift") === event.shiftKey &&
        parts.includes("alt") === event.altKey
    );
}

function onGlobalKeydown(event: KeyboardEvent): void {
    if (!props.keyBindings.some((binding) => matchesBinding(event, binding))) {
        return;
    }

    event.preventDefault();
    input.value?.$el.focus();
    open.value = true;
}

onMounted(() => {
    if (props.keyBindings.length > 0) {
        document.addEventListener("keydown", onGlobalKeydown);
    }
});

onBeforeUnmount(() => {
    document.removeEventListener("keydown", onGlobalKeydown);
});
</script>

<template>
    <div :class="cn('relative w-full max-w-sm', props.class)" data-slot="global-search">
        <Search class="pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />

        <Input
            ref="input"
            v-model="query"
            type="search"
            role="combobox"
            class="ps-8"
            data-slot="global-search-input"
            :aria-label="props.label"
            :placeholder="props.placeholder"
            :aria-expanded="showPanel"
            :aria-controls="showPanel ? panelId : undefined"
            :aria-activedescendant="activeIndex >= 0 ? optionId(activeIndex) : undefined"
            aria-autocomplete="list"
            autocomplete="off"
            @focus="open = true"
            @keydown="onKeydown"
        />

        <!-- Announced out of band, so the count reaches a screen reader without
        moving focus off the input. v5 has no equivalent. -->
        <div class="sr-only" role="status" aria-live="polite" data-slot="global-search-status">{{ announcement }}</div>

        <div
            v-if="showPanel"
            :id="panelId"
            data-slot="global-search-results"
            class="absolute z-50 mt-1 max-h-80 w-full overflow-y-auto rounded-md border bg-popover p-1 text-popover-foreground shadow-md"
        >
            <p v-if="loading" class="px-2 py-3 text-center text-sm text-muted-foreground" data-slot="global-search-loading">
                {{ props.loadingMessage }}
            </p>

            <p v-else-if="count === 0" class="px-2 py-3 text-center text-sm text-muted-foreground" data-slot="global-search-empty">
                {{ props.emptyMessage }}
            </p>

            <div v-else :id="listboxId" role="listbox" :aria-label="props.label" data-slot="global-search-listbox">
                <div
                    v-for="(group, groupIndex) in groups"
                    :key="group.label"
                    role="group"
                    :aria-labelledby="`${panelId}-group-${groupIndex}`"
                    data-slot="global-search-group"
                >
                    <p
                        :id="`${panelId}-group-${groupIndex}`"
                        class="px-2 py-1.5 text-xs font-medium capitalize text-muted-foreground"
                        data-slot="global-search-group-label"
                    >
                        {{ group.label }}
                    </p>

                    <div
                        v-for="(result, resultIndex) in group.results"
                        :id="optionId(indexOf(groupIndex, resultIndex))"
                        :key="result.url"
                        role="option"
                        :aria-selected="activeIndex === indexOf(groupIndex, resultIndex)"
                        data-slot="global-search-result"
                        :class="
                            cn(
                                'cursor-pointer rounded-sm px-2 py-1.5 text-sm',
                                activeIndex === indexOf(groupIndex, resultIndex) && 'bg-accent text-accent-foreground',
                            )
                        "
                        @pointermove="activeIndex = indexOf(groupIndex, resultIndex)"
                        @click="choose(result)"
                    >
                        <span class="block truncate">{{ result.title }}</span>

                        <span
                            v-if="result.details"
                            class="block truncate text-xs text-muted-foreground"
                            data-slot="global-search-result-details"
                        >
                            <template v-for="(value, key) in result.details" :key="key">{{ key }}: {{ value }}&nbsp; </template>
                        </span>
                    </div>
                </div>
            </div>
        </div>
    </div>
</template>
