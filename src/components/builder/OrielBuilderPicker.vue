<script setup lang="ts">
import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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
defineProps<{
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
}>();

const emit = defineEmits<{ choose: [template: OrielNode] }>();
</script>

<template>
    <!--
      Non-modal: reka's modal path calls useHideOthers, which aria-hides the focusable page behind
      the menu, on a form page the whole form, and fails axe's aria-hidden-focus. DismissableLayer
      still handles Escape and outside click.
    -->
    <DropdownMenu :modal="false">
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
