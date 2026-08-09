<script setup lang="ts">
import {
    Bold,
    Code,
    Heading,
    Italic,
    Link,
    List,
    ListOrdered,
    Paperclip,
    Quote,
    Redo2,
    Strikethrough,
    Table,
    Undo2,
} from "@lucide/vue";
import type { Component } from "vue";
import { computed, ref } from "vue";
import { Button } from "@/components/ui/button";

/**
 * The markdown editor's toolbar (ADR-0056 D4).
 *
 * ORIEL RENDERS THIS RATHER THAN EasyMDE, and the reason is concrete rather than
 * stylistic: EasyMDE's own toolbar emits FontAwesome icon classes (26 of them),
 * and this renderer ships no FontAwesome, so its buttons would paint as empty
 * boxes. Rebuilding them would mean overriding every icon and every rule in a
 * third party's stylesheet, without owning the markup underneath. Owning the
 * markup instead puts the axe gate and the target-size measurement on our side of
 * the line, which is also what standing rule 2 asks for: the wire semantics live
 * in the Oriel adapter and the library stays a mechanism.
 *
 * THE KEYBOARD MODEL IS THE ARIA TOOLBAR PATTERN, which is a divergence from v5
 * in the direction the doctrine points. v5's toolbar is a row of individually
 * focusable buttons, so reaching the editing surface from the label costs
 * thirteen Tab presses. Here the toolbar is ONE tab stop and the arrow keys rove
 * within it, so Tab moves label -> toolbar -> editor -> preview.
 *
 * TARGET SIZE is `size-7` (28px), above the 24x24 CSS px floor WCAG 2.2 SC 2.5.8
 * sets. axe does not check target size at all, so this is measured in the visual
 * pass rather than assumed from the class name.
 */
const props = defineProps<{
    /** Grouped exactly as the wire carries them; the grouping draws the separators. */
    groups: string[][];
    disabled?: boolean;
    labels: Record<string, string>;
    toolbarLabel: string;
}>();

const emit = defineEmits<{ (event: "action", button: string): void }>();

const ICONS: Record<string, Component> = {
    bold: Bold,
    italic: Italic,
    strike: Strikethrough,
    link: Link,
    heading: Heading,
    blockquote: Quote,
    codeBlock: Code,
    bulletList: List,
    orderedList: ListOrdered,
    table: Table,
    attachFiles: Paperclip,
    undo: Undo2,
    redo: Redo2,
};

/** The flat order the arrow keys walk, which crosses group boundaries as one row. */
const flat = computed(() => props.groups.flat());

const active = ref(0);
const buttons = ref<Record<string, HTMLButtonElement | null>>({});

function setRef(button: string) {
    return (element: unknown) => {
        buttons.value[button] = (element as { $el?: HTMLButtonElement } | null)?.$el ?? (element as HTMLButtonElement | null);
    };
}

/** Roving tabindex: exactly one button is reachable by Tab, and it is the last one used. */
function tabIndexFor(button: string): number {
    return flat.value[active.value] === button ? 0 : -1;
}

function focusAt(index: number) {
    const total = flat.value.length;

    if (total === 0) {
        return;
    }

    // Wraps, which is what the ARIA toolbar pattern specifies for a single-row toolbar.
    active.value = (index + total) % total;

    const name = flat.value[active.value];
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

function onActivate(button: string) {
    active.value = Math.max(0, flat.value.indexOf(button));
    emit("action", button);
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
                :disabled="disabled"
                :tabindex="tabIndexFor(button)"
                :aria-label="labels[button] ?? button"
                :title="labels[button] ?? button"
                @click="onActivate(button)"
                @keydown="onKeydown($event, button)"
            >
                <component :is="ICONS[button]" v-if="ICONS[button]" class="size-4" aria-hidden="true" />
            </Button>
        </template>
    </div>
</template>
