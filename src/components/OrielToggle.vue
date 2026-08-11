<script setup lang="ts">
import { computed, useId } from "vue";
import { Switch } from "@/components/ui/switch";
import { Field, FieldContent, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { useOrielField } from "@/composables/orielForm";
import { surfaceColor } from "@/lib/colorVariant";
import { resolveIcon } from "@/lib/iconRegistry";

const props = defineProps<{
    name?: string;
    label?: string;
    helperText?: string;
    default?: boolean;
    disabled?: boolean;
    required?: boolean;
    live?: boolean;
    hiddenLabel?: boolean;
    onIcon?: string;
    offIcon?: string;
    onColor?: string;
    offColor?: string;
}>();

const id = useId();
const { model, error, validate } = useOrielField<boolean>(() => props.name, props.default ?? false);
const errors = computed(() => (error.value ? [error.value] : undefined));

// The icon rides INSIDE the vendored thumb through its own `thumb` slot
// (SwitchThumb already exposes one; the vendored file needs no edit), and is
// always decorative: the switch's role="switch" plus aria-checked already
// announce the state, so a labelled icon would make a screen reader say it
// twice. Which name shows follows the model, not a static prop.
const iconName = computed(() => (model.value ? props.onIcon : props.offIcon));
const icon = computed(() => (iconName.value ? resolveIcon(iconName.value) : null));

// The switch has no cva `variant` slot the way Button/Badge do (its track is
// two plain conditional classes, data-checked:bg-primary / data-unchecked:bg-input,
// on the vendored file), so a named colour cannot be applied as a class the
// usual way: tailwind-merge only dedupes classes that share the same variant
// modifier, and a plain override class would tie in specificity against the
// vendored one and let source order in the built CSS decide. An inline style
// sidesteps that outright, since it always wins over any class regardless of
// specificity or order — the same reasoning as the textarea's field-sizing
// override. onColor/offColor are omitted from the wire at their true defaults
// (primary/gray), so those two cases are left untouched here; only a genuinely
// different colour computes an override.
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

    // Validates the name and warns in development on an unknown one, per the
    // ADR-0002 tolerant runtime that every other colour consumer follows; the
    // literal value still comes from the table above, since surfaceColor()
    // resolves to a cva variant name a switch has nothing to look up.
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
    <Field orientation="horizontal" :data-invalid="error ? true : undefined">
        <Switch
            :id="id"
            v-model="model"
            :disabled="disabled"
            :style="trackStyle"
            :aria-required="required || undefined"
            :aria-invalid="error ? true : undefined"
            @update:model-value="live && validate()"
        >
            <template v-if="icon" #thumb>
                <component :is="icon" aria-hidden="true" class="size-2.5 text-muted-foreground" />
            </template>
        </Switch>
        <FieldContent>
            <FieldLabel v-if="label" :for="id" :class="hiddenLabel ? 'sr-only' : undefined">
                {{ label }}<span v-if="required" aria-hidden="true" class="text-destructive"> *</span>
            </FieldLabel>
            <FieldDescription v-if="helperText">{{ helperText }}</FieldDescription>
            <FieldError :errors="errors" />
        </FieldContent>
    </Field>
</template>
