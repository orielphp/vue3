<script setup lang="ts">
import { useId } from "vue";
import OrielAffixes from "@/components/fields/OrielAffixes.vue";
import OrielFieldFrame from "@/components/fields/OrielFieldFrame.vue";
import { Input } from "@/components/ui/input";
import { useOrielField } from "@/composables/orielForm";
import type { OrielAffixProps, OrielFieldProps } from "@/lib/fieldProps";
import type { OrielNode } from "@/protocol";

/**
 * ADR-0060 adds the affixes and the HTML-attribute tuners. `mask` is not among
 * them and is not coming: v5's masking is an Alpine directive, and this renderer
 * has no behaviour layer to host one (see the refusal on the PHP builder).
 *
 * `maxLength` / `minLength` are the browser's own `maxlength` / `minlength`, so
 * they constrain typing and nothing else; the FormRequest stays the validation
 * authority (ADR-0005), which is exactly what the attribute pair means in v5 too.
 *
 * The label, hint, helper text, error and the ten extra-content positions are
 * `OrielFieldFrame`'s (ADR-0081); what stays here is the control.
 */
defineOptions({ orielReceivesNode: true });

const props = defineProps<OrielFieldProps & OrielAffixProps & {
    placeholder?: string;
    default?: string;
    maxLength?: number;
    minLength?: number;
    inputMode?: string;
    step?: number | string;
    inputType?: string;
    node?: OrielNode;}>();

const id = useId();
const { model, error, errors, blurred } = useOrielField<string | number>(() => props.name, props.default ?? "");
</script>

<template>
    <OrielFieldFrame
        :label="label"
        :hidden-label="hiddenLabel"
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
                    :aria-required="required || undefined"
                    :aria-invalid="error ? true : undefined"
                    :aria-describedby="describedBy"
                    @blur="blurred()"
                />
            </OrielAffixes>
        </template>
    </OrielFieldFrame>
</template>
