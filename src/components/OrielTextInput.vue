<script setup lang="ts">
import { useId } from "vue";
import OrielAffixes from "@/components/fields/OrielAffixes.vue";
import OrielFieldFrame from "@/components/fields/OrielFieldFrame.vue";
import { Input } from "@/components/ui/input";
import { useOrielField } from "@/composables/orielForm";
import { formatMasked } from "@/lib/mask";
import type { OrielAffixProps, OrielFieldProps } from "@/lib/fieldProps";
import type { OrielNode } from "@/protocol";

/**
 * The affixes and the HTML-attribute tuners. `mask` is v5's plain pattern mask, shaping what is
 * typed as Alpine's `x-mask` does; the field holds and submits the masked text, as v5's does.
 *
 * `maxLength` and `minLength` are the browser's `maxlength` and `minlength`, constraining typing
 * only; the FormRequest stays the validation authority, as in v5.
 *
 * The label, hint, helper text, error and extra-content positions belong to `OrielFieldFrame`; the
 * control stays here.
 */
defineOptions({ orielReceivesNode: true });

const props = defineProps<OrielFieldProps & OrielAffixProps & {
    placeholder?: string;
    default?: string;
    maxLength?: number;
    minLength?: number;
    inputMode?: string;
    step?: number | string;
    minValue?: number | string;
    maxValue?: number | string;
    inputType?: string;
    mask?: string;
    node?: OrielNode;}>();

const id = useId();
const { model, error, errors, blurred } = useOrielField<string | number>(() => props.name, props.default ?? "");

// Alpine's rule: a single character deleted is left alone, so a trailing literal can be erased.
let lastMasked = "";

function onMaskedInput(event: Event): void {
    const input = event.target as HTMLInputElement;

    if (props.mask === undefined || input.value.length === lastMasked.length - 1) {
        lastMasked = input.value;

        return;
    }

    input.value = formatMasked(props.mask, input.value);
    lastMasked = input.value;
    model.value = input.value;
}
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
        :slots="node?.slots"
    >
        <template #control="{ describedBy }">
            <OrielAffixes
                :slots="node?.slots"
                :prefix="prefix"
                :suffix="suffix"
                :prefix-icon="prefixIcon"
                :suffix-icon="suffixIcon"
                :prefix-icon-color="prefixIconColor"
                :suffix-icon-color="suffixIconColor"
            >
                <Input
                    :id="id"
                    v-model="model"
                    :type="mask === undefined ? inputType : 'text'"
                    :placeholder="placeholder"
                    :disabled="disabled"
                    :maxlength="maxLength"
                    :minlength="minLength"
                    :inputmode="inputMode"
                    :step="step"
                    :min="minValue"
                    :max="maxValue"
                    :aria-required="required || undefined"
                    :aria-invalid="error ? true : undefined"
                    :aria-describedby="describedBy"
                    v-bind="extraInputAttributes"
                    @input="onMaskedInput"
                    @blur="blurred()"
                />
            </OrielAffixes>
        </template>
    </OrielFieldFrame>
</template>
