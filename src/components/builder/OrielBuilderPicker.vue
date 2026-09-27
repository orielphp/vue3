<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Plus } from "@lucide/vue";
import { resolveIcon } from "@/lib/iconRegistry";
import type { OrielNode } from "@/protocol";

/**
 * The builder's block picker, shared so the bottom add control and the between-item controls are
 * one menu. Its logic lives here: the per-entry cap, the picker's width and grid, the label and
 * the icon resolution. Internal, never registered or exported.
 *
 * It does not own where a chosen block lands: the caller passes a handler, so the same menu
 * appends at the end for one caller and splices after item N for another.
 */
const props = defineProps<{
    entries: ReadonlyArray<{
        template: OrielNode;
        blockType: string;
        label: string;
        /** The icon's name, resolved here where the menu paints. */
        icon: string | null;
        maxItems?: number;
    }>;
    /** Whether this entry may be chosen right now (the field's cap, the type's, or disabled). */
    entryDisabled: (entry: { blockType: string; maxItems?: number }) => boolean;
    /** Whether the trigger itself is inert. */
    triggerDisabled: boolean;
    /** The menu's own heading. */
    menuLabel: string;
    /** The trigger's visible word, when it shows one. */
    triggerLabel?: string;
    /**
     * The trigger's accessible name, separate from the visible word because the between-item
     * triggers show no word and still need naming, and N triggers reading "Add block" are a list a
     * screen reader cannot navigate. v5 gives every between-slot one shared label.
     */
    triggerAriaLabel?: string;
    /** Icon-only, for the between-item slots, which have no room for a word. */
    compact?: boolean;
    widthClass?: string;
    gridClass?: string | string[];
    triggerSlot: string;
    /** v5's searchable(): filters the entries by label, client side, as v5's Alpine filter does. */
    searchable?: boolean;
    searchPrompt?: string;
    noSearchResults?: string;
    searchDebounce?: number;
}>();

const emit = defineEmits<{ choose: [template: OrielNode] }>();

const draft = ref("");
const query = ref("");
const searchInput = ref<InstanceType<typeof Input> | null>(null);
let debounce: ReturnType<typeof setTimeout> | undefined;

watch(draft, (value) => {
    clearTimeout(debounce);

    if ((props.searchDebounce ?? 0) <= 0) {
        query.value = value;

        return;
    }

    debounce = setTimeout(() => (query.value = value), props.searchDebounce);
});

onBeforeUnmount(() => clearTimeout(debounce));

/** v5's match: the label, lowercased, as a substring, untrimmed. */
const visibleEntries = computed(() => {
    if (props.searchable !== true || query.value === "") {
        return props.entries;
    }

    const needle = query.value.toLowerCase();

    return props.entries.filter((entry) => entry.label.toLowerCase().includes(needle));
});

const noResults = computed(() => props.searchable === true && query.value !== "" && visibleEntries.value.length === 0);

function clearSearch(): void {
    clearTimeout(debounce);
    draft.value = "";
    query.value = "";
}

/** Every open starts unfiltered, as v5 clears on each open. */
function onOpenChange(open: boolean): void {
    if (open) {
        clearSearch();
    }
}

function focusSearch(event: Event): void {
    if (props.searchable !== true) {
        return;
    }

    event.preventDefault();
    (searchInput.value?.$el as HTMLInputElement | undefined)?.focus();
}

/** v5's handleEscape: a first Escape clears a search, the next one closes. */
function onEscape(event: KeyboardEvent): void {
    if (draft.value === "") {
        return;
    }

    event.preventDefault();
    clearSearch();
}
</script>

<template>
    <!--
      Non-modal: reka's modal path calls useHideOthers, which aria-hides the focusable page behind
      the menu, on a form page the whole form, and fails axe's aria-hidden-focus. DismissableLayer
      still handles Escape and outside click.
    -->
    <DropdownMenu :modal="false" @update:open="onOpenChange">
        <DropdownMenuTrigger as-child>
            <Button
                type="button"
                variant="outline"
                :size="compact ? 'icon' : 'sm'"
                :class="compact ? 'size-7 shrink-0' : 'w-fit'"
                :disabled="triggerDisabled"
                :aria-label="triggerAriaLabel"
                :data-slot="triggerSlot"
            >
                <Plus class="size-4" aria-hidden="true" />
                <template v-if="!compact">{{ triggerLabel ?? "Add block" }}</template>
            </Button>
        </DropdownMenuTrigger>

        <!--
          The width classes ride the content, the panel that paints, and the entry grid rides a
          wrapper holding only the entries, so the label above spans the menu whatever the track
          count. Both are inert until declared, keeping the vendored trigger-width menu otherwise.
        -->
        <DropdownMenuContent
            align="start"
            data-slot="oriel-builder-picker"
            :class="widthClass"
            @open-auto-focus="focusSearch"
            @escape-key-down="onEscape"
        >
            <DropdownMenuLabel>{{ menuLabel }}</DropdownMenuLabel>

            <!--
              Home and End stay the caret's: reka's menu would otherwise move focus to an entry.
              Hidden entries are removed rather than hidden, so the arrow keys skip them.
            -->
            <div v-if="searchable" class="px-1 pb-1">
                <Input
                    ref="searchInput"
                    v-model="draft"
                    type="search"
                    :placeholder="searchPrompt"
                    :aria-label="searchPrompt"
                    data-slot="oriel-builder-picker-search"
                    @keydown.enter.prevent
                    @keydown.home.stop
                    @keydown.end.stop
                />
            </div>

            <div :class="gridClass" data-slot="oriel-builder-picker-entries">
                <DropdownMenuItem
                    v-for="entry in visibleEntries"
                    :key="entry.blockType"
                    :disabled="entryDisabled(entry)"
                    :data-block-type="entry.blockType"
                    @select="emit('choose', entry.template)"
                >
                    <component :is="resolveIcon(entry.icon)" v-if="entry.icon" class="size-4" aria-hidden="true" />
                    {{ entry.label }}
                </DropdownMenuItem>
            </div>

            <!-- Always mounted, so the announcement is a change to a region that already exists. -->
            <div
                v-if="searchable"
                role="status"
                aria-live="polite"
                :class="noResults ? 'px-2 py-1.5 text-sm text-muted-foreground' : ''"
                data-slot="oriel-builder-picker-no-results"
            >
                <template v-if="noResults">{{ noSearchResults }}</template>
            </div>
        </DropdownMenuContent>
    </DropdownMenu>
</template>
