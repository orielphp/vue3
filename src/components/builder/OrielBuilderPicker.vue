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
 * The builder's block picker (ADR-0043), extracted so the bottom add control and
 * the between-item controls are ONE menu rather than two that drift.
 *
 * It is extracted rather than duplicated because its logic moved with it: the
 * per-entry cap, the picker's own width and grid, the label, and the icon
 * resolution are all decisions the menu makes and neither caller should repeat.
 * It is internal, so it is never registered and never exported, and it adds no
 * public surface (ADR-0016).
 *
 * WHAT IT DOES NOT OWN is which position a chosen block lands at. The caller
 * passes a handler, which is what lets the same menu append at the end for one
 * caller and splice after item N for another.
 */
defineProps<{
    entries: ReadonlyArray<{
        template: OrielNode;
        blockType: string;
        label: string;
        /** The icon's NAME; resolved here, where the menu actually paints. */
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
     * The trigger's accessible name. It is separate from the visible word because
     * the between-item triggers show no word at all and still need naming, and
     * because N triggers reading "Add block" is a list a screen reader cannot
     * navigate. This is where Oriel goes past v5, which gives every between-slot
     * one shared label from a single translation key and leaves DOM order to do
     * the disambiguating.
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
    <!-- Non-modal, the ADR-0015 finding: reka's modal path calls useHideOthers,
    which aria-hides the focusable page behind the menu and fails axe's
    aria-hidden-focus. On a form page that means the whole form. DismissableLayer
    still handles Escape and outside click, so dismissal is unchanged. -->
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
            The width classes ride the CONTENT (the panel that paints), and the
            entry grid rides a wrapper that holds only the entries, so the label
            above it spans the menu whatever the track count. Both are inert until
            the wire declares them: an undeclared picker keeps the vendored
            trigger-width menu it has always had.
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
