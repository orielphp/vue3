<script setup lang="ts">
import { router } from "@inertiajs/vue3";
import { Search } from "@lucide/vue";
import { computed, onBeforeUnmount, onMounted, ref, useId, watch } from "vue";
import { Input } from "@/components/ui/input";
import {
    GLOBAL_SEARCH_DEBOUNCE_MS,
    useGlobalSearch,
    type GlobalSearchResult,
    type GlobalSearchResultAction,
} from "@/composables/orielGlobalSearch";
import OrielBadge from "@/components/OrielBadge.vue";
import { textColor } from "@/lib/colorVariant";
import { actionSizeClass, iconSizeClass, weightClass } from "@/lib/displayTuners";
import { resolveIcon } from "@/lib/iconRegistry";
import { pushInlineBag } from "@/lib/inlineBag";
import { sendJson } from "@/lib/nonVisit";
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
 * Alpine focus moves. Re-verified at v5.8.1 by grepping that template, against
 * positive controls (`role=` appears in 10 v5 blade files, `aria` in 35). Per
 * the project doctrine (parity is the floor), this implements the WAI-ARIA
 * combobox pattern properly: `role="combobox"` with `aria-expanded`/
 * `aria-controls`/`aria-activedescendant`, and a polite live region announcing
 * the result count.
 *
 * THE POPUP IS A GRID, not a listbox (ADR-0078), and the reason is structural
 * rather than cosmetic. A result that carries actions carries focusable
 * descendants, and `role="option"` may not have any: an anchor inside one
 * raises `nested-interactive` at serious on every option, which was measured
 * with axe rather than reasoned about. `gridcell` is the one popup position
 * that permits them, so the panel follows APG's combobox-with-grid-popup
 * pattern: `role="grid"` with `aria-haspopup="grid"` on the field (ARIA 1.2
 * makes that a MUST, since combobox's implicit default is `listbox`), one
 * `rowgroup` per resource labelled by its heading, one `row` per result, and
 * `gridcell`s for the result and each of its actions.
 *
 * The keyboard model gains a second axis and gives up nothing. Up/down still
 * walk results across group boundaries and wrap, Enter still opens the active
 * result, and Escape still closes then clears. Left/right walk the cells of an
 * active row and are swallowed ONLY while a row is active, so with no cursor in
 * the popup they remain ordinary caret keys.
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
// The SECOND axis (ADR-0078). Cell 0 is the result itself; 1..n are its action
// cells. Entering a row lands on cell 0, which is the grid role's own guidance:
// the element that receives focus SHOULD be a gridcell, so there is no
// "the row itself" state to be in.
const activeCell = ref(0);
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
// Cell 0 is the result itself; 1..n are its action cells.
const cellId = (row: number, cell: number): string => `${panelId}-cell-${row}-${cell}`;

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

/**
 * The activedescendant chain. It names a CELL rather than a row, which is what
 * the ARIA grid role asks for ("authors SHOULD ensure the element that receives
 * focus is a gridcell, rowheader, or columnheader element") and what APG's own
 * grid-popup combobox example does on every move. It is also the better
 * announcement, measured rather than assumed: the title cell is named
 * "Novaline Rollout" where the row is named "Novaline RolloutEditArchive",
 * because a row's accessible name concatenates its action labels too.
 */
const activeDescendant = computed<string | undefined>(() => {
    if (activeIndex.value < 0) {
        return undefined;
    }

    return cellId(activeIndex.value, activeCell.value);
});

/**
 * APG's own `gridFocused` guard, and the answer to the question the parity row
 * left open. Left/right are swallowed ONLY while a row is active; with no row
 * active they are ordinary text-editing keys and the caret moves normally. So
 * the second axis is opt-in rather than imposed: a reader who never walks into
 * the popup never loses a key.
 */
const gridFocused = computed(() => activeIndex.value >= 0);

/** The actions on one result. Absent is the common case. */
const actionsOf = (result: GlobalSearchResult | undefined): GlobalSearchResultAction[] => result?.actions ?? [];

/**
 * The active row's own last cell index. Rows are RAGGED on purpose: two groups
 * come from two resources, which need not declare the same number of actions,
 * and no aria-colcount is emitted precisely so the grid is not claiming a
 * uniform width it does not have.
 */
const lastCell = computed(() => actionsOf(flat.value[activeIndex.value]).length);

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
    activeCell.value = 0;
});

function move(delta: number): void {
    if (flat.value.length === 0) {
        return;
    }

    const next = activeIndex.value + delta;

    // Wraps, matching every other list in this codebase.
    activeIndex.value = next < 0 ? flat.value.length - 1 : next >= flat.value.length ? 0 : next;
    // A row move always re-enters at the title cell, never mid-row, so a
    // ragged neighbour can never leave the cursor past its last cell.
    activeCell.value = 0;
}

/**
 * The cell axis. It wraps inside ONE row rather than spilling into the next the
 * way APG's example does, which is a deliberate divergence: APG's grid is a
 * table of data where every cell is peer content, whereas here cell 0 is the
 * result and the rest are things you can do to it. Rolling off the end into
 * another record's actions would be a way to archive the wrong row.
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
 * Running one action. A navigating action is an anchor and a mutating one is a
 * button, and this is the keyboard path to both, so Enter on a cell does
 * exactly what clicking that cell does.
 *
 * The mutation rides `sendJson`, the one non-visit seam, which is what makes it
 * carry the XSRF header: the ADR-0033 amendment recorded a bespoke fetch that
 * 419'd on every real click while both test layers passed, and nothing about
 * being outside the envelope changes that lesson. The response's `oriel` bag is
 * pushed into the inline channel, which `OrielToaster` and `OrielModalHost`
 * already consume as host-mounted siblings of this component.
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

    const result = await sendJson(action.method ?? "post", action.action);

    if (result.ok) {
        const body = result.data;

        pushInlineBag(
            body !== null && typeof body === "object" && "oriel" in body
                ? ((body as { oriel?: Parameters<typeof pushInlineBag>[0] }).oriel)
                : undefined,
        );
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

    // The cell axis. The guard is APG's own: the key is only swallowed while a
    // row is active, so a reader who never walked into the popup still gets
    // ordinary caret movement out of the same two keys.
    if (event.key === "ArrowRight") {
        if (gridFocused.value) {
            event.preventDefault();
            moveCell(1);
        }

        return;
    }

    if (event.key === "ArrowLeft") {
        if (gridFocused.value) {
            event.preventDefault();
            moveCell(-1);
        }

        return;
    }

    if (event.key === "Enter") {
        // Only when the reader has actually picked a row. With no cursor, Enter
        // is left alone so a surrounding form behaves normally.
        if (activeIndex.value >= 0) {
            event.preventDefault();

            if (activeCell.value > 0) {
                // An action cell activates its action instead of the result.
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
            :aria-activedescendant="activeDescendant"
            aria-haspopup="grid"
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

                        <!-- The action cells (ADR-0078). A gridcell is the one
                        popup position that may hold a focusable descendant,
                        which is exactly what the listbox popup could not: an
                        anchor inside a role="option" raises nested-interactive
                        at serious on every option, measured with axe.

                        Every control is tabindex="-1" deliberately. DOM focus
                        never leaves the input in an aria-activedescendant
                        combobox, so a tabbable control here would put a tab
                        stop inside a transient popup and take focus off the
                        field the reader is typing in. -->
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
                            <!-- The element is DERIVED from url XOR action, so
                            an author cannot contradict their own choice: v5
                            authors this as a `tag` prop, which can disagree
                            with the href beside it. -->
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

                                <!-- hiddenLabel hides the label VISUALLY and
                                never drops it: an icon-only control still has
                                to say what it does. -->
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
