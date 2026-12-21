<script setup lang="ts">
import type { Component } from "vue";
import { computed, ref } from "vue";
import { Button } from "@/components/ui/button";
import { isRtl } from "@/composables/orielDirection";
import { ownEntry } from "@/lib/ownEntry";

// Icons that point along the inline axis: mirrored on a right to left page.
const MIRRORED = new Set(["alignStart", "alignEnd", "undo", "redo", "tableAddColumnBefore", "tableAddColumnAfter"]);

/**
 * The toolbar both editor fields render. Everything in it is about toolbars rather than a
 * particular editor (grouping, roving tabindex, target size, server-resolved labels); each editor
 * passes its own icon map. v5 shares this surface on the PHP side (`InteractsWithToolbarButtons`)
 * but not on the client, where its two editors have separate toolbar markup.
 *
 * Oriel renders this rather than the library's: EasyMDE's toolbar emits FontAwesome classes, which
 * this renderer does not ship, and Tiptap has no toolbar. Owning the markup puts the axe gate and
 * target-size measurement on our side.
 *
 * The keyboard model is the ARIA toolbar pattern, the widest divergence from v5: v5's rich editor
 * gives every toolbar button `tabindex="-1"` with no roving tabindex or arrow-key handler, so its
 * toolbar cannot be reached by Tab at all. Here it is one tab stop and the arrow keys rove within
 * it, so `role="toolbar"` is accurate.
 *
 * Target size is `size-7` (28px), above WCAG 2.2 SC 2.5.8's 24px floor. axe does not check target
 * size, so it is measured in the visual pass.
 */
const props = defineProps<{
    /** Grouped as the wire carries them; the grouping draws the separators. */
    groups: string[][];
    /** One icon per button name; each editor owns its vocabulary and its map. */
    icons: Record<string, Component>;
    labels: Record<string, string>;
    toolbarLabel: string;
    disabled?: boolean;
    /**
     * Which buttons are on, for editors with a selection state. The markdown editor passes nothing
     * (a textarea has no inside-bold state); the rich editor passes Tiptap's `isActive` per
     * button.
     */
    active?: Record<string, boolean>;
    /** Buttons that show and hide a region, such as the rich editor's merge-tags panel. */
    expanded?: Record<string, boolean>;
    /**
     * Buttons with nothing to act on right now, such as deleting a layout from outside one. They
     * stay focusable and say so with aria-disabled, because a disabled button leaves the tab order
     * and the one reachable stop of a roving toolbar could land on it.
     */
    inactive?: Record<string, boolean>;
}>();

const emit = defineEmits<{ (event: "action", button: string): void }>();

/** The flat order the arrow keys walk, crossing group boundaries as one row. */
const flat = computed(() => props.groups.flat());

const activeIndex = ref(0);
const buttons = ref<Record<string, HTMLButtonElement | null>>({});

function setRef(button: string) {
    return (element: unknown) => {
        buttons.value[button] = (element as { $el?: HTMLButtonElement } | null)?.$el ?? (element as HTMLButtonElement | null);
    };
}

/** Roving tabindex: exactly one button is reachable by Tab, the last one used. */
function tabIndexFor(button: string): number {
    return flat.value[activeIndex.value] === button ? 0 : -1;
}

function focusAt(index: number) {
    const total = flat.value.length;

    if (total === 0) {
        return;
    }

    // Wraps, as the ARIA toolbar pattern specifies for a single-row toolbar.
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
            focusAt(index + (event.key === "ArrowRight" && isRtl(event.target as Element) ? -1 : 1));
            break;
        case "ArrowLeft":
        case "ArrowUp":
            event.preventDefault();
            focusAt(index + (event.key === "ArrowLeft" && isRtl(event.target as Element) ? 1 : -1));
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
 * `mousedown.prevent` on every button: a pointer press moves focus out of the editing surface
 * before the click handler runs, and a WYSIWYG command applies to the selection that press
 * destroyed. Preventing the default keeps focus and selection; keyboard focus is unaffected.
 */
function onActivate(button: string) {
    activeIndex.value = Math.max(0, flat.value.indexOf(button));
    emit("action", button);
}

/**
 * `aria-pressed` only for buttons whose editor reports a toggle state. A button that cannot be on
 * (undo, attachFiles, a table insert) must not carry it, since `aria-pressed="false"` announces a
 * toggle that is off rather than a command.
 */
function pressedFor(button: string): boolean | undefined {
    return own(props.active, button);
}

/** A button name is the server's, so the maps are read by own names only. */
function own<T>(table: Record<string, T> | undefined, button: string): T | undefined {
    return table === undefined ? undefined : ownEntry(table, button);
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
            <!-- One box per group, as v5's .fi-fo-rich-editor-toolbar-group, so a wrap moves the whole group. -->
            <div class="flex shrink-0 items-center gap-0.5">
                <Button
                    v-for="button in group"
                    :key="button"
                    :ref="setRef(button)"
                    type="button"
                    variant="ghost"
                    size="icon"
                    class="size-7 text-muted-foreground hover:text-foreground"
                    :class="[pressedFor(button) ? 'bg-accent text-foreground' : undefined, own(inactive, button) ? 'opacity-50' : undefined]"
                    :aria-disabled="own(inactive, button) ? true : undefined"
                    :disabled="disabled"
                    :tabindex="tabIndexFor(button)"
                    :aria-label="own(labels, button) ?? button"
                    :aria-pressed="pressedFor(button)"
                    :aria-expanded="own(expanded, button)"
                    :title="own(labels, button) ?? button"
                    @mousedown.prevent
                    @click="onActivate(button)"
                    @keydown="onKeydown($event, button)"
                >
                    <component :is="own(icons, button)" v-if="own(icons, button)" class="size-4" :class="MIRRORED.has(button) ? 'rtl:-scale-x-100' : undefined" aria-hidden="true" />
                </Button>
            </div>
        </template>
    </div>
</template>
