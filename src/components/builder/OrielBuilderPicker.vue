<script setup lang="ts">
import { ListboxContent, ListboxFilter, ListboxItem, ListboxRoot } from "reka-ui";
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from "vue";
import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Plus } from "@lucide/vue";
import { resolveIcon } from "@/lib/iconRegistry";
import { cn } from "@/lib/utils";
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
const open = ref(false);
const labelId = useId();
const listbox = ref<{ highlightedElement: HTMLElement | null } | null>(null);

/** A filtered-out entry leaves reka's highlight on a detached node, which activedescendant would name. */
watch(visibleEntries, async () => {
    await nextTick();

    if (listbox.value?.highlightedElement?.isConnected === false) {
        listbox.value.highlightedElement = null;
    }
});

/** Every open starts unfiltered, as v5 clears on each open. */
watch(open, (isOpen) => {
    if (isOpen) {
        clearSearch();
    }
});

/** v5's handleEscape: a first Escape clears a search, the next one closes. */
function onEscape(event: KeyboardEvent): void {
    if (draft.value === "") {
        return;
    }

    event.preventDefault();
    clearSearch();
}

/** An entry is an action, not a selection, so nothing stays selected for the next open. */
function onPick(event: Event, template: OrielNode): void {
    event.preventDefault();
    open.value = false;
    emit("choose", template);
}
</script>

<template>
    <!--
      Searchable, the picker is a popover holding a filter and a listbox: a menu may own only menu
      items, so it cannot hold a text field. Focus stays in the filter and the arrow keys move the
      highlight, the listbox-in-popup pattern. Unsearchable, it is the menu.
    -->
    <Popover v-if="searchable" v-model:open="open">
        <PopoverTrigger as-child>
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
        </PopoverTrigger>

        <PopoverContent
            align="start"
            data-slot="oriel-builder-picker"
            :aria-labelledby="labelId"
            :class="cn('gap-1 p-1', widthClass)"
            @escape-key-down="onEscape"
        >
            <p :id="labelId" class="px-1.5 py-1 text-xs font-medium text-muted-foreground">{{ menuLabel }}</p>

            <ListboxRoot ref="listbox" highlight-on-hover>
                <!--
                  reka's own input, as OrielSelect renders ComboboxInput: the vendored Input keeps a
                  value of its own, which the filter's value overwrites on every render.
                -->
                <ListboxFilter
                    v-model="draft"
                    auto-focus
                    type="search"
                    :placeholder="searchPrompt"
                    :aria-label="searchPrompt"
                    class="h-8 w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
                    data-slot="oriel-builder-picker-search"
                />

                <!-- An empty listbox owns no option, which ARIA forbids, so it is not drawn. -->
                <ListboxContent v-if="visibleEntries.length > 0" :class="cn('mt-1', gridClass)" :aria-labelledby="labelId" data-slot="oriel-builder-picker-entries">
                    <ListboxItem
                        v-for="entry in visibleEntries"
                        :key="entry.blockType"
                        :value="entry.blockType"
                        :disabled="entryDisabled(entry)"
                        :data-block-type="entry.blockType"
                        :aria-disabled="entryDisabled(entry) ? 'true' : undefined"
                        class="relative flex cursor-default select-none items-center gap-1.5 rounded-md px-1.5 py-1 text-sm outline-hidden data-highlighted:bg-accent data-highlighted:text-accent-foreground data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0"
                        data-slot="oriel-builder-picker-entry"
                        @select="(event: Event) => onPick(event, entry.template)"
                    >
                        <component :is="resolveIcon(entry.icon)" v-if="entry.icon" class="size-4" aria-hidden="true" />
                        {{ entry.label }}
                    </ListboxItem>
                </ListboxContent>
            </ListboxRoot>

            <!-- Always mounted, so the announcement is a change to a region that already exists. -->
            <div
                role="status"
                aria-live="polite"
                :class="noResults ? 'px-1.5 py-1 text-sm text-muted-foreground' : ''"
                data-slot="oriel-builder-picker-no-results"
            >
                <template v-if="noResults">{{ noSearchResults }}</template>
            </div>
        </PopoverContent>
    </Popover>

    <!--
      Non-modal: reka's modal path calls useHideOthers, which aria-hides the focusable page behind
      the menu, on a form page the whole form, and fails axe's aria-hidden-focus. DismissableLayer
      still handles Escape and outside click.
    -->
    <DropdownMenu v-else :modal="false">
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
        <DropdownMenuContent align="start" data-slot="oriel-builder-picker" :class="widthClass">
            <DropdownMenuLabel>{{ menuLabel }}</DropdownMenuLabel>

            <div :class="gridClass" data-slot="oriel-builder-picker-entries">
                <DropdownMenuItem
                    v-for="entry in entries"
                    :key="entry.blockType"
                    :disabled="entryDisabled(entry)"
                    :data-block-type="entry.blockType"
                    @select="emit('choose', entry.template)"
                >
                    <component :is="resolveIcon(entry.icon)" v-if="entry.icon" class="size-4" aria-hidden="true" />
                    {{ entry.label }}
                </DropdownMenuItem>
            </div>
        </DropdownMenuContent>
    </DropdownMenu>
</template>
