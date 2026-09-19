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
    node?: OrielNode;}>();

const id = useId();
const { model, error, errors, blurred } = useOrielField<string | number>(() => props.name, props.default ?? "");

// autosize grows the box to fit its content via the CSS `field-sizing`
// property (Filament's own mechanism, not a ResizeObserver or a JS height
// calculation), which also makes `rows` behave as a MINIMUM rather than a
// fixed size. The vendored Textarea already ships `field-sizing-content`
// unconditionally, so the false branch (the wire's own default) has to
// override it back to `fixed` explicitly, or every textarea would auto-grow
// regardless of this prop. `field-sizing-fixed`/`field-sizing-content` are
// literal Tailwind v4.1 utilities (not arbitrary syntax) that tailwind-merge
// already recognises as one conflict group, so passing the class here
// cleanly replaces the vendored default rather than stacking beside it.
// Filament also drops the manual resize grabber while autosize is on, since
// a box that already tracks its content has nothing for a drag handle to do.
const textareaClass = computed(() => (props.autosize ? "field-sizing-content resize-none" : "field-sizing-fixed"));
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
            <Textarea
                :id="id"
                v-model="model"
                :placeholder="placeholder"
                :disabled="disabled"
                :rows="rows"
                :maxlength="maxLength"
                :minlength="minLength"
                :class="textareaClass"
                :aria-required="required || undefined"
                :aria-invalid="error ? true : undefined"
                :aria-describedby="describedBy"
                @blur="blurred()"
            />
        </template>
    </OrielFieldFrame>
</template>
