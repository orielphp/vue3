<script setup lang="ts">
import { useId } from "vue";
import OrielFieldFrame from "@/components/fields/OrielFieldFrame.vue";
import { Checkbox } from "@/components/ui/checkbox";
import { useOrielField } from "@/composables/orielForm";
import type { OrielFieldProps } from "@/lib/fieldProps";
import type { OrielNode } from "@/protocol";

// inline defaults to true: the wire omits it at that default and emits false
// only on opt-out. Vue coerces an absent boolean prop to false, so withDefaults
// restores the true default when the flag is absent (the same pattern the
// DatePicker uses for native and TagsInput uses for showSuggestionsWhenEmpty).
//
// This is one of the two CONTROL-FIRST shapes (the other is OrielToggle): the
// control paints before the label and the chrome groups inside a FieldContent.
// `controlFirst` is the frame's name for that, and it is the only structural
// divergence among the twenty-one adapters (ADR-0081).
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
        control-first
        :orientation="inline ? 'horizontal' : 'vertical'"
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
        <!-- The vendored Field carries `*:w-full` in its VERTICAL orientation,
             a universal child rule that stretched an inline(false) checkbox into
             a full-width bar with its label underneath. It ties on specificity
             with the vendored `size-4`, so width was decided by stylesheet order
             rather than intent; `w-4!` settles it. The vendored tree stays
             byte-identical (rule 2) -- it already carves out
             `[&>.sr-only]:w-auto` the same way. Presence, axe and every browser
             assertion passed on the stretched bar; only the rule 3(b) visual
             review saw it. -->
        <template #control="{ describedBy }">
            <Checkbox
                :id="id"
                v-model="model"
                :class="inline ? undefined : 'w-4! shrink-0 self-start'"
                :disabled="disabled"
                :aria-required="required || undefined"
                :aria-invalid="error ? true : undefined"
                :aria-describedby="describedBy"
                @update:model-value="live && validate()"
            />
        </template>
    </OrielFieldFrame>
</template>
