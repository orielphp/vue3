<script setup lang="ts">
import { computed } from "vue";
import OrielNodeRenderer from "@/components/OrielNodeRenderer";
import { FieldLabel } from "@/components/ui/field";
import { textColor } from "@/lib/colorVariant";
import { resolveIcon } from "@/lib/iconRegistry";
import type { OrielNode } from "@/protocol";

/**
 * The label, the two label positions around it and the hint at the trailing edge, drawn once for
 * both layouts of `OrielFieldFrame`: above the control, and in the label column an inline label
 * gives it. Internal, never registered or exported.
 */
const props = defineProps<{
    label?: string;
    labelId: string;
    controlId?: string;
    hiddenLabel?: boolean;
    required?: boolean;
    labelFor: boolean;
    hint?: string;
    hintIcon?: string;
    hintIconTooltip?: string;
    hintColor?: string;
    beforeLabel: OrielNode[];
    afterLabel: OrielNode[];
    /** A hint that does not fit beside a narrow label column drops beneath it. */
    wrap?: boolean;
}>();

const hintIconComponent = computed(() => (props.hintIcon === undefined ? null : resolveIcon(props.hintIcon)));

const hintColorClass = computed(() => textColor(props.hintColor, "field hint"));

const hasHintRow = computed(() => props.hint !== undefined || props.hintIcon !== undefined);
</script>

<template>
    <div
        data-slot="field-label-row"
        :class="['flex w-full items-center justify-between gap-2', wrap ? 'flex-wrap' : undefined]"
    >
        <div class="flex min-w-0 items-center gap-1.5">
            <OrielNodeRenderer v-for="node in beforeLabel" :key="node.key" :node="node" />
            <FieldLabel
                v-if="label"
                :id="labelId"
                :for="labelFor ? controlId : undefined"
                :class="hiddenLabel ? 'sr-only' : undefined"
            >
                {{ label }}<span v-if="required" aria-hidden="true" class="text-destructive"> *</span>
            </FieldLabel>
            <OrielNodeRenderer v-for="node in afterLabel" :key="node.key" :node="node" />
        </div>

        <!--
          The hint sits at the trailing edge, v5's placement. The icon carries its tooltip
          text as a visually hidden name rather than relying on `title`, since an icon SVG
          is `aria-hidden` and an unnamed icon tells a screen reader nothing. With no
          tooltip the icon is decorative and hidden outright.
        -->
        <span
            v-if="hasHintRow"
            data-slot="field-hint"
            :class="['flex shrink-0 items-center gap-1 text-sm', hintColorClass || 'text-muted-foreground']"
        >
            <span v-if="hint">{{ hint }}</span>
            <span
                v-if="hintIconComponent"
                data-slot="field-hint-icon"
                class="inline-flex items-center"
                :title="hintIconTooltip"
            >
                <component :is="hintIconComponent" aria-hidden="true" class="size-4" />
                <span v-if="hintIconTooltip" class="sr-only">{{ hintIconTooltip }}</span>
            </span>
        </span>
    </div>
</template>
