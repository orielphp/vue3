<script setup lang="ts">
import { useId } from "vue";
import OrielFieldFrame from "@/components/fields/OrielFieldFrame.vue";
import { Checkbox } from "@/components/ui/checkbox";
import { useOrielField } from "@/composables/orielForm";
import type { OrielFieldProps } from "@/lib/fieldProps";
import type { OrielNode } from "@/protocol";

// inline defaults to true: the wire emits only false. Vue coerces an absent boolean prop to false,
// so withDefaults restores the default.
//
// Inline, one of the two control-first shapes (with OrielToggle): the control paints before the
// label and the chrome groups inside a FieldContent. inline(false) is an ordinary field, label
// above, as v5 draws it.
defineOptions({ orielReceivesNode: true });

const props = withDefaults(
    defineProps<OrielFieldProps & {
        default?: boolean;
        inline?: boolean;
        node?: OrielNode;
    }>(),
    { inline: true },
);

const id = useId();
const { model, error, errors, validate } = useOrielField<boolean>(() => props.name, props.default ?? false);
</script>

<template>
    <OrielFieldFrame
        :control-first="inline"
        :orientation="inline ? 'horizontal' : 'vertical'"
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
        <!--
          The vendored Field carries `*:w-full` in its vertical orientation, which stretched an
          inline(false) checkbox into a full-width bar. It ties on specificity with the vendored
          `size-4`, so stylesheet order decided width; `w-4!` settles it without editing the
          vendored tree, which carves out `[&>.sr-only]:w-auto` the same way.
        -->
        <template #control="{ describedBy }">
            <Checkbox
                :id="id"
                v-model="model"
                :class="inline ? undefined : 'w-4! shrink-0 self-start'"
                :disabled="disabled"
                :aria-required="required || undefined"
                :aria-invalid="error ? true : undefined"
                :aria-describedby="describedBy"
                v-bind="extraInputAttributes"
                @update:model-value="live && validate()"
            />
        </template>
    </OrielFieldFrame>
</template>
