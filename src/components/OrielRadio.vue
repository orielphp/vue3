<script setup lang="ts">
import {useId} from "vue";
import type { OrielFieldProps } from "@/lib/fieldProps";
import OrielFieldFrame from "@/components/fields/OrielFieldFrame.vue";
import { FieldDescription, FieldLabel } from "@/components/ui/field";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { useOrielField } from "@/composables/orielForm";
import type { OrielNode } from "@/protocol";

// A single-choice radio group (ADR-0027 D5). The value is a scalar; boolean
// option values (from the builder's boolean() sugar) are preserved.
interface RadioOption {
    value: string | number;
    label: string;
}

defineOptions({ orielReceivesNode: true });

const props = defineProps<OrielFieldProps & {
    options?: RadioOption[];
    descriptions?: Record<string, string>;
    default?: string | number;
    inline?: boolean;
    node?: OrielNode;}>();

const labelId = useId();
const { model, error, errors, validate } = useOrielField<string | number>(() => props.name, props.default ?? "");

function optionId(value: string | number): string {
    return `${labelId}-${String(value)}`;
}

function describe(value: string | number): string | undefined {
    return props.descriptions?.[String(value)];
}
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
        :control-id="labelId"
        :label-for="false"
        :slots="node?.slots"
    >
        <!-- A radio group has no single labelable control, so the frame is
        told not to point the label's `for` at anything (labelFor false) and
        the group names itself with `aria-labelledby` against the label the
        frame draws, which is what this adapter did before the frame existed.
        The frame hands that id out as `labelledBy` precisely so a composite
        control keeps the programmatic link to its visible label rather than
        falling back to an `aria-label` copy of the same string. describedBy
        (helper text / error) goes on the group container for the same
        reason: there is no single control to carry it. -->
        <template #control="{ describedBy, labelledBy }">
            <RadioGroup
                v-model="model"
                :aria-labelledby="labelledBy"
                :aria-invalid="error ? true : undefined"
                :aria-describedby="describedBy"
                :disabled="disabled"
                :class="inline ? 'flex flex-row flex-wrap gap-4' : undefined"
                @update:model-value="live && validate()"
            >
                <div v-for="option in options ?? []" :key="String(option.value)" class="flex items-start gap-2">
                    <RadioGroupItem :id="optionId(option.value)" :value="option.value" class="mt-0.5" />
                    <div class="grid gap-0.5">
                        <FieldLabel :for="optionId(option.value)" class="font-normal">{{ option.label }}</FieldLabel>
                        <FieldDescription v-if="describe(option.value)">{{ describe(option.value) }}</FieldDescription>
                    </div>
                </div>
            </RadioGroup>
        </template>
    </OrielFieldFrame>
</template>
