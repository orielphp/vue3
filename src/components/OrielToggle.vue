<script setup lang="ts">
import { computed, useId } from "vue";
import { Switch } from "@/components/ui/switch";
import OrielFieldFrame from "@/components/fields/OrielFieldFrame.vue";
import type { OrielFieldProps } from "@/lib/fieldProps";
import { useOrielField } from "@/composables/orielForm";
import { surfaceColor } from "@/lib/colorVariant";
import { resolveIcon } from "@/lib/iconRegistry";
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

// The icon rides inside the vendored thumb through its `thumb` slot (no vendored edit) and is
// always decorative: role="switch" and aria-checked announce the state. Which icon shows follows
// the model.
const iconName = computed(() => (model.value ? props.onIcon : props.offIcon));
const icon = computed(() => (iconName.value ? resolveIcon(iconName.value) : null));

// The switch has no cva variant (its track is two conditional classes in the vendored file), so a
// plain override class would tie on specificity and let CSS source order decide. An inline style
// always wins, as with the textarea's field-sizing. onColor and offColor are omitted at their
// defaults (primary, gray), so only a different colour computes an override.
const TRACK_COLOR_VAR: Record<string, string> = {
    primary: "var(--color-primary)",
    gray: "var(--color-secondary)",
    danger: "var(--color-destructive)",
    success: "var(--color-success)",
    warning: "var(--color-warning)",
    info: "var(--color-info)",
};

function trackOverride(color: string, wireDefault: string, context: string): string | undefined {
    if (color === wireDefault) {
        return undefined;
    }

    // Validates the name and warns in development on an unknown one, as every colour consumer
    // does; the value comes from the table above, since surfaceColor() resolves to a cva variant
    // name a switch cannot use.
    surfaceColor(color, context);

    return TRACK_COLOR_VAR[color];
}

const trackStyle = computed(() => {
    const override = model.value
        ? trackOverride(props.onColor ?? "primary", "primary", "toggle onColor")
        : trackOverride(props.offColor ?? "gray", "gray", "toggle offColor");

    return override ? { backgroundColor: override } : undefined;
});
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
