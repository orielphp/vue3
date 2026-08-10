<script setup lang="ts">
import type { Component } from "vue";
import { computed, ref } from "vue";
import { Button } from "@/components/ui/button";

/**
 * The toolbar BOTH editor fields render (ADR-0056 D4, generalised by ADR-0057).
 *
 * WHY IT MOVED. ADR-0056 wrote this for the markdown editor, and everything in it
 * except one map turned out to be about toolbars rather than about markdown: the
 * grouping, the roving-tabindex keyboard model, the target size, and the
 * server-resolved labels. The one coupled part was a hardcoded icon map, so that
 * became a prop and the component became shared. Filament v5 factors the same
 * surface out on the PHP side (`InteractsWithToolbarButtons`) and NOT on the
 * client side, where its two editors have entirely separate toolbar markup.
 *
 * ORIEL RENDERS THIS RATHER THAN THE LIBRARY'S OWN, and the reason is concrete
 * rather than stylistic: EasyMDE's toolbar emits FontAwesome icon classes and this
 * renderer ships no FontAwesome, while Tiptap ships no toolbar at all. Owning the
 * markup puts the axe gate and the target-size measurement on our side of the
 * line, which is also what standing rule 2 asks for.
 *
 * THE KEYBOARD MODEL IS THE ARIA TOOLBAR PATTERN, and here the divergence from v5
 * is at its widest. v5's rich editor gives every toolbar button a hard-coded
 * `tabindex="-1"` with no roving tabindex and no arrow-key handler anywhere in its
 * JS (verified at v5.7.6: `RichEditorTool.php:219`, and grepping the component for
 * `keydown|ArrowRight|roving` finds only the comment explaining why `role=toolbar`
 * is withheld). The net effect there is not "many tab stops" but ZERO: the toolbar
 * cannot be reached by Tab at all. Here it is one tab stop and the arrow keys rove
 * within it, so `role="toolbar"` is accurate rather than aspirational.
 *
 * TARGET SIZE is `size-7` (28px), above the 24x24 CSS px floor WCAG 2.2 SC 2.5.8
 * sets. axe does not check target size at all, so it is measured in the visual
 * pass rather than assumed from the class name.
 */
const props = defineProps<{
    /** Grouped exactly as the wire carries them; the grouping draws the separators. */
    groups: string[][];
    /** One icon per button name. Each editor owns its own vocabulary, so each owns its own map. */
    icons: Record<string, Component>;
    labels: Record<string, string>;
    toolbarLabel: string;
    disabled?: boolean;
    /**
     * Which buttons are currently ON, for editors that have a selection state.
     * The markdown editor passes nothing (a textarea has no "the cursor is inside
     * bold text"); the rich editor passes Tiptap's `isActive` per button.
     */
    active?: Record<string, boolean>;
}>();

const emit = defineEmits<{ (event: "action", button: string): void }>();

/** The flat order the arrow keys walk, which crosses group boundaries as one row. */
const flat = computed(() => props.groups.flat());

const activeIndex = ref(0);
const buttons = ref<Record<string, HTMLButtonElement | null>>({});

function setRef(button: string) {
    return (element: unknown) => {
        buttons.value[button] = (element as { $el?: HTMLButtonElement } | null)?.$el ?? (element as HTMLButtonElement | null);
    };
}

/** Roving tabindex: exactly one button is reachable by Tab, and it is the last one used. */
function tabIndexFor(button: string): number {
    return flat.value[activeIndex.value] === button ? 0 : -1;
}

function focusAt(index: number) {
    const total = flat.value.length;

    if (total === 0) {
        return;
    }

    // Wraps, which is what the ARIA toolbar pattern specifies for a single-row toolbar.
    activeIndex.value = (index + total) % total;

    const name = flat.value[activeIndex.value];
    if (name) {
        buttons.value[name]?.focus();
    }
}

function onKeydown(event: KeyboardEvent, button: string) {
    const index = flat.value.indexOf(button);

    switch (event.key) {
        case "ArrowRight":
        case "ArrowDown":
            event.preventDefault();
            focusAt(index + 1);
            break;
        case "ArrowLeft":
        case "ArrowUp":
            event.preventDefault();
            focusAt(index - 1);
            break;
        case "Home":
            event.preventDefault();
            focusAt(0);
            break;
        case "End":
            event.preventDefault();
            focusAt(flat.value.length - 1);
            break;
        default:
            break;
    }
}

/**
 * `mousedown.prevent` on every button, and it is a correctness fix rather than a
 * flourish. A pointer press moves focus out of the editing surface BEFORE the
 * click handler runs, and a WYSIWYG command applies to the selection that press
 * has just destroyed: selecting a word and clicking Bold left the word unbolded.
 * The browser layer is what caught it, because nothing below that layer has a
 * real selection to lose. Preventing the default keeps focus and selection where
 * they were; keyboard focus is unaffected, so the roving tabindex still works.
 */
function onActivate(button: string) {
    activeIndex.value = Math.max(0, flat.value.indexOf(button));
    emit("action", button);
}

/**
 * `aria-pressed` only for buttons whose editor reports a toggle state. A button
 * that cannot be "on" (undo, attachFiles, a table insert) must not carry the
 * attribute at all, because `aria-pressed="false"` announces a toggle that is off
 * rather than a command.
 */
function pressedFor(button: string): boolean | undefined {
    return props.active === undefined ? undefined : (props.active[button] ?? undefined);
}
</script>

<template>
    <div
        v-if="groups.length > 0"
        role="toolbar"
        :aria-label="toolbarLabel"
        aria-orientation="horizontal"
        class="flex flex-wrap items-center gap-0.5 rounded-t-md border border-b-0 border-input bg-muted/40 px-1.5 py-1.5"
    >
        <template v-for="(group, groupIndex) in groups" :key="groupIndex">
            <span
                v-if="groupIndex > 0"
                aria-hidden="true"
                class="mx-0.5 h-5 w-px shrink-0 bg-border"
            />
            <Button
                v-for="button in group"
                :key="button"
                :ref="setRef(button)"
                type="button"
                variant="ghost"
                size="icon"
                class="size-7 text-muted-foreground hover:text-foreground"
                :class="pressedFor(button) ? 'bg-accent text-foreground' : undefined"
                :disabled="disabled"
                :tabindex="tabIndexFor(button)"
                :aria-label="labels[button] ?? button"
                :aria-pressed="pressedFor(button)"
                :title="labels[button] ?? button"
                @mousedown.prevent
                @click="onActivate(button)"
                @keydown="onKeydown($event, button)"
            >
                <component :is="icons[button]" v-if="icons[button]" class="size-4" aria-hidden="true" />
            </Button>
        </template>
    </div>
</template>
