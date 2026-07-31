<script setup lang="ts">
import { computed } from "vue";
import { useOrielClipboard } from "@/composables/orielClipboard";

/** The colour cell (ADR-0034 C1): always structured, always carrying its name. */
interface ColorCell {
    value?: unknown;
    label?: unknown;
}

const props = defineProps<{
    cell: unknown;
    /** The copy trigger's accessible name template, carrying :label. */
    copyLabel: string;
    /** The honest report when the clipboard is unavailable or refuses. */
    copyFailedLabel: string;
    copyable: boolean;
    /** The confirmation announced on a successful copy, if the author set one. */
    copyMessage?: string;
}>();

defineOptions({ inheritAttrs: false });

const structured = computed<ColorCell>(() =>
    typeof props.cell === "object" && props.cell !== null ? (props.cell as ColorCell) : {},
);

const colour = computed<string>(() => (typeof structured.value.value === "string" ? structured.value.value : ""));

// Always non-empty for a present colour: the server guarantees a name, and the
// colour value is its own fallback there, so an unnamed swatch cannot reach here.
const name = computed<string>(() => (typeof structured.value.label === "string" ? structured.value.label : colour.value));

const triggerLabel = computed(() => props.copyLabel.replace(":label", name.value));

/**
 * The ring is the ADR-0034 C1 correction to v5, which draws none: a #ffffff
 * swatch is invisible on a light table and #0a0a0a is invisible in dark, so the
 * border token outlines every swatch in both modes. size-6 rounded-md is v5's
 * own geometry, kept.
 */
const SWATCH_CLASS = "size-6 rounded-md ring-1 ring-border ring-inset";

/**
 * Click to copy (ADR-0034 C1b), through the ONE shared mechanism (ADR-0049):
 * the text cell copies too, and two hand-rolled clipboard calls would be two
 * failure paths to keep honest instead of one. The swatch button below is this
 * cell's own trigger; only the copy itself is shared.
 */
const clipboard = useOrielClipboard({
    value: () => colour.value,
    message: () => props.copyMessage,
    failedLabel: () => props.copyFailedLabel,
});
</script>

<template>
    <!-- An empty colour paints no swatch at all rather than a black one: an
         absent value is absent, not #000000. -->
    <template v-if="colour !== ''">
        <button
            v-if="copyable"
            type="button"
            :class="[SWATCH_CLASS, 'cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring']"
            :style="{ backgroundColor: colour }"
            :aria-label="triggerLabel"
            data-slot="table-color-copy"
            @click.stop="clipboard.copy"
        />
        <template v-else>
            <!-- aria-hidden plus sr-only text, the ADR-0024 IconColumn pattern: a
                 coloured box is decorative, and the name is what gets announced. -->
            <span :class="['inline-block align-middle', SWATCH_CLASS]" :style="{ backgroundColor: colour }" aria-hidden="true" data-slot="table-color" />
            <span class="sr-only">{{ name }}</span>
        </template>
    </template>
</template>
