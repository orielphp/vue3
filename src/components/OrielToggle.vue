<script setup lang="ts">
import { computed, useId } from "vue";
import { Switch } from "@/components/ui/switch";
import OrielFieldFrame from "@/components/fields/OrielFieldFrame.vue";
import type { OrielFieldProps } from "@/lib/fieldProps";
import { useOrielField } from "@/composables/orielForm";
import { switchThumbIcon, switchTrackStyle } from "@/lib/switchAppearance";
import type { OrielNode } from "@/protocol";

defineOptions({ orielReceivesNode: true });

// inline defaults to true and the wire emits only false, as on the checkbox.
const props = withDefaults(
    defineProps<OrielFieldProps & {
        default?: boolean;
        inline?: boolean;
        onIcon?: string;
        offIcon?: string;
        onColor?: string;
        offColor?: string;
        node?: OrielNode;
    }>(),
    { inline: true },
);

const id = useId();
const { model, error, errors, validate } = useOrielField<boolean>(() => props.name, props.default ?? false);

// The icon rides inside the vendored thumb through its `thumb` slot (no vendored edit). Which icon
// shows, and the track colour, follow the model.
const icon = computed(() => switchThumbIcon(Boolean(model.value), props));
const trackStyle = computed(() => switchTrackStyle(Boolean(model.value), props));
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
        <template #control="{ describedBy }">
            <Switch
                :id="id"
                v-model="model"
                :disabled="disabled"
                :style="trackStyle"
                :aria-required="required || undefined"
                :aria-invalid="error ? true : undefined"
                :aria-describedby="describedBy"
                @update:model-value="live && validate()"
            >
                <template v-if="icon" #thumb>
                    <component :is="icon" aria-hidden="true" class="size-2.5 text-muted-foreground" />
                </template>
            </Switch>
        </template>
    </OrielFieldFrame>
</template>
