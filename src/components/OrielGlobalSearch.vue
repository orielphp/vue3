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
        /**
         * The hint drawn inside the trailing edge of the field (v5's
         * `globalSearchFieldSuffix()`). Plain text; it is decorative, and the
         * shortcut it names is announced through `aria-keyshortcuts` instead.
         */
        suffix?: string;
        /**
         * Derive the suffix from the first key binding instead of naming it
         * (v5's `globalSearchFieldKeyBindingSuffix()`). An explicit `suffix`
         * wins, mirroring v5, where both methods write the same property and
         * the last call on the chain is the one that survives.
         */
        keyBindingSuffix?: boolean;
        debounceMs?: number;
        emptyMessage?: string;
        loadingMessage?: string;
        class?: string;
    }>(),
    {
        label: "Search",
        placeholder: "Search…",
        keyBindings: () => [],
        suffix: undefined,
        keyBindingSuffix: false,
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

// The suffix's key-binding derivation (ADR-0071), and the ONE place this
// diverges from v5 on purpose. v5 derives the glyphs server side from
// `Platform::detect()`, which is three `str_contains` checks against the
// request's User-Agent (`Support/Enums/Platform.php`), and returns NOTHING at
// all for `Platform::Other`. A renderer can just ask the machine it is running
// on, which is right behind a proxy that rewrites the header, right for a UA
// string none of those three substrings match, and right when the same
// server-rendered response is read on two different machines.
const MAC_GLYPHS: Record<string, string> = {
    alt: "⌥",
    option: "⌥",
    meta: "⌘",
    command: "⌘",
    mod: "⌘",
    ctrl: "⌃",
    control: "⌃",
};

const OTHER_NAMES: Record<string, string> = {
    option: "Alt",
    alt: "Alt",
    command: "Meta",
    meta: "Meta",
    mod: "Ctrl",
    ctrl: "Ctrl",
    control: "Ctrl",
};

function isMac(): boolean {
    if (typeof navigator === "undefined") {
        return false;
    }

    const platform =
        (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ??
        navigator.platform ??
        "";

    return /mac/i.test(platform);
}

/** One binding rendered the way a reader on THIS machine writes it. */
function bindingLabel(binding: string): string {
    const mac = isMac();

    return binding
        .split("+")
        .map((part) => {
            const key = part.trim().toLowerCase();

            if (key === "shift") {
                return "⇧";
            }

            const named = mac ? MAC_GLYPHS[key] : OTHER_NAMES[key];

            return named ?? key.toUpperCase();
        })
        // v5 keeps the "+" between every part, including between a glyph and
        // the key, so "mod+k" reads "⌘+K" rather than the compact "⌘K". Mac
        // convention is the compact form and v5's own docs show the compact
        // form in their screenshot, so the separator is dropped where every
        // modifier rendered as a glyph.
        .join(mac ? "" : "+");
}

const resolvedSuffix = computed<string | undefined>(() => {
    if (props.suffix !== undefined) {
        return props.suffix;
    }

    if (!props.keyBindingSuffix) {
        return undefined;
    }

    const first = props.keyBindings[0];

    return first === undefined ? undefined : bindingLabel(first);
});

/**
 * The shortcut as ARIA states it, which is what a screen reader announces. v5
 * paints the suffix as loose visible text with no relationship to the input at
 * all (no `aria-hidden`, no `aria-describedby`, and the field's own accessible
 * name comes from a separate sr-only label), so a reader who cannot see it is
 * never told the shortcut exists. `aria-keyshortcuts` is the attribute for
 * exactly this, so it rides the input whenever bindings are declared, whether
 * or not a suffix is drawn.
 */
const ariaKeyShortcuts = computed<string | undefined>(() => {
    if (props.keyBindings.length === 0) {
        return undefined;
    }

    const canonical: Record<string, string> = {
        meta: "Meta",
        command: "Meta",
        mod: "Meta",
        ctrl: "Control",
        control: "Control",
        alt: "Alt",
        option: "Alt",
        shift: "Shift",
    };

    return props.keyBindings
        .map((binding) =>
            binding
                .split("+")
                .map((part) => {
                    const key = part.trim().toLowerCase();

                    return canonical[key] ?? key.toUpperCase();
                })
                .join("+"),
        )
        .join(" ");
});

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
            :class="resolvedSuffix === undefined ? 'ps-8' : 'ps-8 pe-16'"
            data-slot="global-search-input"
            :aria-label="props.label"
            :aria-keyshortcuts="ariaKeyShortcuts"
            :placeholder="props.placeholder"
            :aria-expanded="showPanel"
            :aria-controls="showPanel ? panelId : undefined"
            :aria-activedescendant="activeIndex >= 0 ? optionId(activeIndex) : undefined"
            aria-autocomplete="list"
            autocomplete="off"
            @focus="open = true"
            @keydown="onKeydown"
        />

        <!-- The trailing hint (ADR-0071). aria-hidden because it is a second
        rendering of what aria-keyshortcuts on the input already says, and
        pointer-events-none so it can never swallow a click meant for the
        field. -->
        <span
            v-if="resolvedSuffix !== undefined"
            class="pointer-events-none absolute end-2.5 top-1/2 -translate-y-1/2 select-none text-xs text-muted-foreground"
            data-slot="global-search-suffix"
            aria-hidden="true"
            >{{ resolvedSuffix }}</span>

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
