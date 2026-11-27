<script setup lang="ts">
import { useId } from "vue";
import OrielAffixes from "@/components/fields/OrielAffixes.vue";
import OrielFieldFrame from "@/components/fields/OrielFieldFrame.vue";
import { Input } from "@/components/ui/input";
import { useOrielField } from "@/composables/orielForm";
import type { OrielAffixProps, OrielFieldProps } from "@/lib/fieldProps";
import type { OrielNode } from "@/protocol";

/**
 * The affixes and the HTML-attribute tuners. There is no `mask`: v5's masking is an Alpine
 * directive, and this renderer has no behaviour layer to host one (see the refusal on the PHP
 * builder).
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
    node?: OrielNode;}>();

const id = useId();
const { model, error, errors, blurred } = useOrielField<string | number>(() => props.name, props.default ?? "");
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
                    :type="inputType"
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
                    @blur="blurred()"
                />
            </OrielAffixes>
        </template>
    </OrielFieldFrame>
</template>
