<script setup lang="ts">
import { Eye, EyeOff } from "@lucide/vue";
import { computed, ref, useId } from "vue";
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
    revealable?: boolean;
    autocomplete?: string;
    autocapitalize?: string;
    translations?: { show_password?: string; hide_password?: string };
    node?: OrielNode;}>();

const id = useId();
const { model, error, errors, blurred } = useOrielField<string | number>(() => props.name, props.default ?? "");

// v5's ShowPasswordAction and HidePasswordAction as one button named for what it does next.
const revealed = ref(false);
const drawnType = computed(() => (props.mask !== undefined ? "text" : props.revealable && revealed.value ? "text" : props.inputType));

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
        :autofocus="autofocus"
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
                    :type="drawnType"
                    :placeholder="placeholder"
                    :disabled="disabled"
                    :maxlength="maxLength"
                    :minlength="minLength"
                    :inputmode="inputMode"
                    :autocomplete="autocomplete"
                    :autocapitalize="autocapitalize"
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
                <template v-if="revealable" #control>
                    <button
                        type="button"
                        data-oriel-password-toggle
                        :aria-label="revealed ? (translations?.hide_password ?? 'Hide password') : (translations?.show_password ?? 'Show password')"
                        :disabled="disabled"
                        class="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 inline-flex size-6 items-center justify-center rounded-md outline-hidden focus-visible:ring-3 disabled:pointer-events-none disabled:opacity-50"
                        @click="revealed = !revealed"
                    >
                        <EyeOff v-if="revealed" aria-hidden="true" class="size-4" />
                        <Eye v-else aria-hidden="true" class="size-4" />
                    </button>
                </template>
            </OrielAffixes>
        </template>
    </OrielFieldFrame>
</template>
