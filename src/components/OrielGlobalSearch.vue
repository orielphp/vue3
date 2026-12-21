<script setup lang="ts">
import { router } from "@inertiajs/vue3";
import { Search } from "@lucide/vue";
import { isRtl } from "@/composables/orielDirection";
import { computed, onBeforeUnmount, onMounted, ref, useId, watch } from "vue";
import { toast } from "vue-sonner";
import { Input } from "@/components/ui/input";
import {
    GLOBAL_SEARCH_DEBOUNCE_MS,
    searchShortcutYields,
    useGlobalSearch,
    type GlobalSearchResult,
    type GlobalSearchResultAction,
} from "@/composables/orielGlobalSearch";
import OrielBadge from "@/components/OrielBadge.vue";
import { orielErrorMessages, writeFailureMessage } from "@/composables/orielErrors";
import { matchesHotkey } from "@/composables/orielHotkeys";
import { textColor } from "@/lib/colorVariant";
import { actionSizeClass, iconSizeClass, weightClass } from "@/lib/displayTuners";
import { resolveIcon } from "@/lib/iconRegistry";
import { pushInlineBag } from "@/lib/inlineBag";
import { sendJson } from "@/lib/nonVisit";
import { decodeWrite } from "@/lib/nonVisitWrite";
import { cn } from "@/lib/utils";
import { ownEntry } from "@/lib/ownEntry";

/**
 * The global search palette. A host-mounted component, like OrielToaster and OrielModalHost: the
 * application mounts it in its persistent layout (OrielShell mounts it in its sidebar), because a
 * per-page search box cannot outlive its page. Everything arrives as props, which are a public
 * contract documented in `docs/`.
 *
 * The shape is v5's: an inline input with a results panel below, not a modal palette. The panel is
 * a plain positioned element rather than the vendored Popover: a portalled focus scope inside a
 * combobox fights over focus, and an aria-activedescendant combobox needs the input to keep focus
 * while the cursor moves.
 *
 * Accessibility is a deliberate divergence: v5's template has no `aria` attributes and no `role`.
 * This implements the WAI-ARIA combobox pattern: `role="combobox"` with `aria-expanded`,
 * `aria-controls` and `aria-activedescendant`, and a polite live region announcing the result
 * count.
 *
 * The popup is a grid, not a listbox: a result with actions carries focusable descendants, which
 * `role="option"` may not have (an anchor inside raises `nested-interactive` at serious).
 * `gridcell` permits them, so the panel follows APG's combobox-with-grid-popup pattern:
 * `role="grid"` with `aria-haspopup="grid"` on the field (a MUST in ARIA 1.2, since combobox
 * defaults to `listbox`), one `rowgroup` per resource labelled by its heading, one `row` per
 * result, and `gridcell`s for the result and each action.
 *
 * Up and down walk results across groups and wrap, Enter opens the active result, and Escape
 * closes then clears. Left and right walk the cells of an active row and are swallowed only while
 * a row is active, so otherwise they stay caret keys.
 */
const props = withDefaults(
    defineProps<{
        /** The endpoint OrielSearch::routes() registered. Required. */
        url: string;
        /** The input's accessible name, and its placeholder. */
        label?: string;
        placeholder?: string;
        /**
         * Opt-in open shortcut, e.g. ["meta+k", "ctrl+k"]. None by default, as in v5: a
         * host-mounted component must not claim a shortcut the application may use.
         */
        keyBindings?: string[];
        /**
         * The hint drawn inside the field's trailing edge, v5's `globalSearchFieldSuffix()`.
         * Decorative plain text; the shortcut is announced through `aria-keyshortcuts`.
         */
        suffix?: string;
        /**
         * Derives the suffix from the first key binding. An explicit `suffix` wins, as in v5, where
         * both write the same property and the last call survives.
         */
        keyBindingSuffix?: boolean;
        debounceMs?: number;
        emptyMessage?: string;
        loadingMessage?: string;
        /**
         * The field's visually hidden key instructions, v5's `global-search.field.instructions`
         * (5.x after 5.9.0), worded for this palette's keys: actions sit on Left and Right here, on
         * Tab in v5.
         */
        instructions?: string;
        /**
         * The results panel's minimum width, any CSS length. Unset, the panel takes the field's
         * width; OrielShell widens it past its sidebar column (ADR-0154 Q6).
         */
        resultsMinWidth?: string;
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
        instructions: "Press Down arrow to browse results. Use Up and Down arrows to move between results, Left and Right arrows to reach result actions, and Enter to open one. Press Escape to close results.",
        resultsMinWidth: undefined,
        class: undefined,
    },
);

const query = ref("");
const open = ref(false);
const activeIndex = ref(-1);
// The second axis. Cell 0 is the result; 1 to n are its action cells. Entering a row lands on cell
// 0: the element receiving focus should be a gridcell, so there is no row-itself state.
const activeCell = ref(0);
// The ref lands on the vendored Input component, whose root is the <input>, so focusing goes
// through $el.
const input = ref<{ $el: HTMLInputElement } | null>(null);
const root = ref<HTMLElement | null>(null);

const panelId = useId();
const instructionsId = useId();
// The listbox is a separate element from the panel and exists only when it has options:
// `role="listbox"` on the panel made the loading and empty states a listbox with no options, an
// aria-required-children violation.
const listboxId = `${panelId}-listbox`;
const optionId = (index: number): string => `${panelId}-option-${index}`;
const cellId = (row: number, cell: number): string => `${panelId}-cell-${row}-${cell}`;

const { active, loading, throttled, groups, count } = useGlobalSearch({
    url: () => props.url,
    query,
    debounceMs: () => props.debounceMs,
});

// The flat walk order the keyboard uses: the panel's visual order across group boundaries.
const flat = computed<GlobalSearchResult[]>(() => groups.value.flatMap((group) => group.results));

const indexOf = (groupIndex: number, resultIndex: number): number =>
    groups.value.slice(0, groupIndex).reduce((total, group) => total + group.results.length, 0) + resultIndex;

// Read only when drawn: the shared strings live on the page's oriel bag.
const throttledLabel = computed(() => orielErrorMessages().throttled);

const showPanel = computed(() => open.value && (active.value || loading.value));

/**
 * The activedescendant names a cell rather than a row, as the ARIA grid role asks ("the element
 * that receives focus SHOULD be a gridcell") and APG's grid-popup example does. It also announces
 * better: the title cell is "Novaline Rollout" where the row is "Novaline RolloutEditArchive",
 * since a row's name concatenates its action labels.
 */
const activeDescendant = computed<string | undefined>(() => {
    if (activeIndex.value < 0) {
        return undefined;
    }

    return cellId(activeIndex.value, activeCell.value);
});

/**
 * APG's `gridFocused` guard: left and right are swallowed only while a row is active, so a reader
 * who never walks into the popup keeps ordinary caret keys.
 */
const gridFocused = computed(() => activeIndex.value >= 0);

const actionsOf = (result: GlobalSearchResult | undefined): GlobalSearchResultAction[] => result?.actions ?? [];

/**
 * The active row's last cell index. Rows are ragged: two resources need not declare the same
 * number of actions, and no aria-colcount is emitted, so the grid claims no uniform width.
 */
const lastCell = computed(() => actionsOf(flat.value[activeIndex.value]).length);

// What the live region says. Loading is announced too, since a slow endpoint with no announcement
// is indistinguishable from a broken one.
const announcement = computed(() => {
    if (!active.value) {
        return "";
    }

    if (loading.value) {
        return props.loadingMessage;
    }

    if (count.value === 0 && throttled.value) {
        return throttledLabel.value;
    }

    return count.value === 0 ? props.emptyMessage : `${count.value} result${count.value === 1 ? "" : "s"}`;
});

// A new result set invalidates the cursor, which would otherwise point aria-activedescendant at an
// option that is now something else.
watch(flat, () => {
    activeIndex.value = -1;
    activeCell.value = 0;
});

function move(delta: number): void {
    if (flat.value.length === 0) {
        return;
    }

    const next = activeIndex.value + delta;

    // Wraps, matching every other list in this codebase.
    activeIndex.value = next < 0 ? flat.value.length - 1 : next >= flat.value.length ? 0 : next;
    // A row move re-enters at the title cell, so a ragged neighbour never leaves the cursor past
    // its last cell.
    activeCell.value = 0;
}

/**
 * The cell axis wraps inside one row rather than spilling into the next as APG's example does:
 * cell 0 is the result and the rest are things to do to it, so rolling into another record's
 * actions could archive the wrong row.
 */
function moveCell(delta: number): void {
    if (activeIndex.value < 0) {
        return;
    }

    const last = lastCell.value;
    const next = activeCell.value + delta;

    activeCell.value = next < 0 ? last : next > last ? 0 : next;
}

/**
 * Runs one action: a navigating action is an anchor and a mutating one a button, so Enter on a
 * cell does what clicking it does. The mutation rides `sendJson`, the one non-visit seam, so it
 * carries the XSRF header, and the response's `oriel` bag goes into the inline channel
 * OrielToaster and OrielModalHost consume.
 */
async function runAction(action: GlobalSearchResultAction): Promise<void> {
    if (action.disabled === true) {
        return;
    }

    if (typeof action.url === "string") {
        close();

        if (action.urlInNewTab === true) {
            window.open(action.url, "_blank", "noopener");

            return;
        }

        query.value = "";
        router.visit(action.url);

        return;
    }

    if (typeof action.action !== "string") {
        return;
    }

    close();

    const response = decodeWrite(await sendJson(action.method ?? "post", action.action));

    pushInlineBag(response.oriel);

    if (!response.ok) {
        const message = writeFailureMessage(response, orielErrorMessages());

        if (message !== undefined) {
            toast.error(message);
        }
    }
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
    activeCell.value = 0;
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

    // The cell axis, with APG's guard: the key is swallowed only while a row is active.
    if (event.key === "ArrowRight") {
        if (gridFocused.value) {
            event.preventDefault();
            moveCell(isRtl() ? -1 : 1);
        }

        return;
    }

    if (event.key === "ArrowLeft") {
        if (gridFocused.value) {
            event.preventDefault();
            moveCell(isRtl() ? 1 : -1);
        }

        return;
    }

    if (event.key === "Enter") {
        // Only when the reader picked a row; with no cursor, Enter is left alone so a surrounding
        // form behaves normally.
        if (activeIndex.value >= 0) {
            event.preventDefault();

            if (activeCell.value > 0) {
                const action = actionsOf(flat.value[activeIndex.value])[activeCell.value - 1];

                if (action !== undefined) {
                    void runAction(action);
                }

                return;
            }

            choose(flat.value[activeIndex.value]);
        }

        return;
    }

    if (event.key === "Escape") {
        // The first Escape closes the panel and a second clears the term, as every combobox here
        // does.
        if (open.value && showPanel.value) {
            event.preventDefault();
            close();

            return;
        }

        query.value = "";
    }
}

// The suffix's key-binding glyphs, and the one deliberate divergence from v5, which derives them
// server side from the User-Agent (`Platform::detect()`) and returns nothing for an unrecognised
// platform. The renderer asks the machine it runs on, which stays right behind a header-rewriting
// proxy, for an unmatched UA, and when one response is read on two machines.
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

function bindingLabel(binding: string): string {
    const mac = isMac();

    return binding
        .split("+")
        .map((part) => {
            const key = part.trim().toLowerCase();

            if (key === "shift") {
                return "⇧";
            }

            const named = ownEntry(mac ? MAC_GLYPHS : OTHER_NAMES, key);

            return named ?? key.toUpperCase();
        })
        // v5 keeps "+" between every part, so "mod+k" reads "⌘+K"; Mac convention, and v5's own
        // screenshots, use the compact "⌘K", so the separator is dropped when every modifier
        // rendered as a glyph.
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
 * The shortcut as ARIA states it, which is what a screen reader announces. v5 paints the suffix as
 * loose text with no relation to the input, so a reader who cannot see it is never told.
 * `aria-keyshortcuts` rides the input whenever bindings are declared, suffix or not.
 */
const ariaKeyShortcuts = computed<string | undefined>(() => {
    if (props.keyBindings.length === 0) {
        return undefined;
    }

    // `mod` is the platform's own key, decided as the drawn hint decides it.
    const canonical: Record<string, string> = {
        meta: "Meta",
        command: "Meta",
        mod: isMac() ? "Meta" : "Control",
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

function focus(): void {
    input.value?.$el.focus();
    open.value = true;
}

function onGlobalKeydown(event: KeyboardEvent): void {
    if (searchShortcutYields(event) || !props.keyBindings.some((binding) => matchesHotkey(binding, event))) {
        return;
    }

    event.preventDefault();
    focus();
}

// v5's click.away: a pointerdown outside the root closes the panel.
function onOutsidePointerdown(event: PointerEvent): void {
    if (!root.value?.contains(event.target as Node)) {
        close();
    }
}

// Tab (or a programmatic focus) moving to an element outside the root.
function onFocusout(event: FocusEvent): void {
    const next = event.relatedTarget;

    if (next instanceof Node && !root.value?.contains(next)) {
        close();
    }
}

onMounted(() => {
    document.addEventListener("pointerdown", onOutsidePointerdown);

    if (props.keyBindings.length > 0) {
        document.addEventListener("keydown", onGlobalKeydown);
    }
});

onBeforeUnmount(() => {
    document.removeEventListener("pointerdown", onOutsidePointerdown);
    document.removeEventListener("keydown", onGlobalKeydown);
});

defineExpose({ focus });
</script>

<template>
    <div ref="root" :class="cn('relative w-full max-w-sm', props.class)" data-slot="global-search" @focusout="onFocusout">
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
            :aria-activedescendant="activeDescendant"
            :aria-describedby="instructionsId"
            aria-haspopup="grid"
            aria-autocomplete="list"
            autocomplete="off"
            @focus="open = true"
            @keydown="onKeydown"
        />

        <!--
          aria-hidden because it repeats what aria-keyshortcuts says, and pointer-events-none so
          it never swallows a click meant for the field.
        -->
        <span
            v-if="resolvedSuffix !== undefined"
            class="pointer-events-none absolute end-2.5 top-1/2 -translate-y-1/2 select-none text-xs text-muted-foreground"
            data-slot="global-search-suffix"
            aria-hidden="true"
            >{{ resolvedSuffix }}</span>

        <!--
          Announced out of band, so the count reaches a screen reader without moving focus off the
          input. v5 has no equivalent.
        -->
        <p :id="instructionsId" class="sr-only" data-slot="global-search-instructions">{{ props.instructions }}</p>

        <div class="sr-only" role="status" aria-live="polite" data-slot="global-search-status">{{ announcement }}</div>

        <div
            v-if="showPanel"
            :id="panelId"
            data-slot="global-search-results"
            :style="props.resultsMinWidth === undefined ? undefined : { minWidth: props.resultsMinWidth }"
            class="absolute z-50 mt-1 max-h-80 w-full overflow-y-auto rounded-md border bg-popover p-1 text-popover-foreground shadow-md"
        >
            <p v-if="loading" class="px-2 py-3 text-center text-sm text-muted-foreground" data-slot="global-search-loading">
                {{ props.loadingMessage }}
            </p>

            <p v-else-if="count === 0 && throttled" class="px-2 py-3 text-center text-sm text-muted-foreground" data-slot="global-search-throttled">
                {{ throttledLabel }}
            </p>

            <p v-else-if="count === 0" class="px-2 py-3 text-center text-sm text-muted-foreground" data-slot="global-search-empty">
                {{ props.emptyMessage }}
            </p>

            <div v-else :id="listboxId" role="grid" :aria-label="props.label" data-slot="global-search-listbox">
                <div
                    v-for="(group, groupIndex) in groups"
                    :key="group.label"
                    role="rowgroup"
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
                        role="row"
                        :aria-selected="activeIndex === indexOf(groupIndex, resultIndex)"
                        data-slot="global-search-result"
                        :class="
                            cn(
                                'flex items-center gap-2 rounded-sm px-2 py-1.5 text-sm',
                                activeIndex === indexOf(groupIndex, resultIndex) && 'bg-accent text-accent-foreground',
                            )
                        "
                        @pointermove="activeIndex = indexOf(groupIndex, resultIndex)"
                    >
                        <div
                            :id="cellId(indexOf(groupIndex, resultIndex), 0)"
                            role="gridcell"
                            :class="
                                cn(
                                    'min-w-0 flex-1 cursor-pointer rounded-sm',
                                    activeIndex === indexOf(groupIndex, resultIndex) && activeCell === 0 && 'ring-2 ring-ring',
                                )
                            "
                            data-slot="global-search-result-title"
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

                        <!--
                          The action cells: a gridcell is the one popup position that may hold a
                          focusable descendant. Every control is tabindex="-1": DOM focus never
                          leaves the input in an aria-activedescendant combobox, and a tab stop
                          inside a transient popup would take focus off the field being typed in.
                        -->
                        <div
                            v-for="(action, actionIndex) in actionsOf(result)"
                            :id="cellId(indexOf(groupIndex, resultIndex), actionIndex + 1)"
                            :key="action.label"
                            role="gridcell"
                            data-slot="global-search-result-action"
                            :class="
                                cn(
                                    'shrink-0 rounded-sm',
                                    activeIndex === indexOf(groupIndex, resultIndex) &&
                                        activeCell === actionIndex + 1 &&
                                        'ring-2 ring-ring',
                                )
                            "
                        >
                            <!--
                              The element is derived from url or action, so an author cannot
                              contradict their own choice, as v5's `tag` prop can disagree with
                              the href beside it.
                            -->
                            <component
                                :is="action.url === undefined ? 'button' : 'a'"
                                :type="action.url === undefined ? 'button' : undefined"
                                :href="action.url"
                                :target="action.urlInNewTab === true ? '_blank' : undefined"
                                :rel="action.urlInNewTab === true ? 'noopener noreferrer' : undefined"
                                :disabled="action.url === undefined && action.disabled === true ? true : undefined"
                                :aria-disabled="action.disabled === true ? 'true' : undefined"
                                :title="action.tooltip"
                                tabindex="-1"
                                data-slot="global-search-result-action-control"
                                :class="
                                    cn(
                                        'flex items-center gap-1 rounded-sm px-2 py-0.5 underline-offset-4 hover:underline',
                                        action.iconPosition === 'after' && 'flex-row-reverse',
                                        action.disabled === true && 'pointer-events-none opacity-50',
                                        actionSizeClass(action.size ?? 'sm'),
                                        weightClass(action.weight),
                                        textColor(action.color, 'search result action'),
                                    )
                                "
                                @click.prevent="runAction(action)"
                            >
                                <component
                                    :is="resolveIcon(action.icon)"
                                    v-if="action.icon !== undefined && resolveIcon(action.icon) !== undefined"
                                    :class="cn('shrink-0', iconSizeClass(action.iconSize ?? 'sm'))"
                                    aria-hidden="true"
                                />

                                <!--
                                  hiddenLabel hides the label visually and never drops it: an
                                  icon-only control must still say what it does.
                                -->
                                <span :class="action.hiddenLabel === true ? 'sr-only' : undefined">{{ action.label }}</span>

                                <OrielBadge
                                    v-if="action.badge !== undefined"
                                    :color="action.badgeColor"
                                    :class="actionSizeClass(action.badgeSize)"
                                    >
{{ action.badge }}
</OrielBadge>
                            </component>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    </div>
</template>
