<script setup lang="ts">
import { computed, useId } from "vue";
import type { OrielFieldProps } from "@/lib/fieldProps";
import OrielFieldFrame from "@/components/fields/OrielFieldFrame.vue";
import { Textarea } from "@/components/ui/textarea";
import { useOrielField } from "@/composables/orielForm";
import type { OrielNode } from "@/protocol";

defineOptions({ orielReceivesNode: true });

const props = defineProps<OrielFieldProps & {
    placeholder?: string;
    default?: string;
    rows?: number;
    autosize?: boolean;
    maxLength?: number;
    minLength?: number;
    autocomplete?: string;
    node?: OrielNode;}>();

const id = useId();
const { model, error, errors, blurred } = useOrielField<string | number>(() => props.name, props.default ?? "");

// autosize grows the box to its content through CSS `field-sizing` (v5's mechanism), making
// `rows` a minimum rather than a fixed size. The vendored Textarea ships
// `field-sizing-content` unconditionally, so the false branch must set `fixed` explicitly or
// every textarea would grow. Both are Tailwind utilities tailwind-merge treats as one
// conflict group, so the class replaces the vendored default. The resize grabber goes while
// autosize is on, as in v5.
// The vendored min-h-16 floor would hold rows(1) and rows(2) at about 64px, so declared rows
// lift it.
const textareaClass = computed(() =>
    [props.autosize ? "field-sizing-content resize-none" : "field-sizing-fixed", props.rows !== undefined ? "min-h-0" : ""].join(" ").trim(),
);
// field-sizing: content ignores the rows attribute, so under autosize the rows() minimum is a
// min-height: that many lines plus the vendored py-2 padding and 1px border.
const textareaStyle = computed(() =>
    props.autosize && props.rows !== undefined ? { minHeight: `calc(${props.rows}lh + 1rem + 2px)` } : undefined,
);
</script>

<template>
    <OrielFieldFrame
        :label="label"
        :hidden-label="hiddenLabel"
        :inline-label="inlineLabel"
        :required="required"
        :helper-text="helperText"
        :hint="hint"
        :hint-icon="hintIcon"
        :hint-icon-tooltip="hintIconTooltip"
        :hint-color="hintColor"
        :extra-field-wrapper-attributes="extraFieldWrapperAttributes"
        :error="error"
        :errors="errors"
        :control-id="id"
        :autofocus="autofocus"
        :slots="node?.slots"
    >
        <template #control="{ describedBy }">
            <Textarea
                :id="id"
                v-model="model"
                :placeholder="placeholder"
                :disabled="disabled"
                :rows="rows"
                :maxlength="maxLength"
                :minlength="minLength"
                :autocomplete="autocomplete"
                :class="textareaClass"
                :style="textareaStyle"
                :aria-required="required || undefined"
                :aria-invalid="error ? true : undefined"
                :aria-describedby="describedBy"
                v-bind="extraInputAttributes"
                @blur="blurred()"
            />
        </template>
    </OrielFieldFrame>
</template>
