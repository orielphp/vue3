<script setup lang="ts">
import { computed, useId } from "vue";
import type { OrielAffixProps, OrielFieldProps } from "@/lib/fieldProps";
import type { OrielNode } from "@/protocol";
import OrielAffixes from "@/components/fields/OrielAffixes.vue";
import OrielFieldFrame from "@/components/fields/OrielFieldFrame.vue";
import { Input } from "@/components/ui/input";
import { useOrielField } from "@/composables/orielForm";
import { formatColor, parseColor, toColorFormat, toSwatchHex } from "@/lib/colorFormat";

/**
 * The colour field: a text input holding the colour string in the declared format, beside a swatch
 * that picks one.
 *
 * A deliberate divergence: v5 renders the third-party `vanilla-colorful` element, whose keyboard
 * behaviour could not be verified. The swatch here is the platform's `<input type="color">`, which
 * every browser makes keyboard-operable and every screen reader announces, with no dependency. The
 * saturation and hue plane's visual richness is given up.
 *
 * The swatch is a second control inside one field, and the field label names only one, so the
 * swatch carries its own name composed from the label; an unnamed colour input is an axe failure.
 * The node has no translations bag.
 */
defineOptions({ orielReceivesNode: true });

const props = defineProps<OrielFieldProps & OrielAffixProps & {
    default?: string;
    /** hex (the wire default, absent then), hsl, rgb or rgba. */
    format?: string;
    node?: OrielNode;
}>();

const id = useId();
const { model, error, errors, validate, blurred } = useOrielField<string>(() => props.name, props.default ?? "");

// Absent means hex, and an unknown string is treated as hex: core validates the format at build
// time, so anything else here is not worth guessing at.
const format = computed(() => toColorFormat(props.format));

const parsed = computed(() => parseColor(model.value));

// The platform control speaks 6-digit hex and has no empty state (its default is #000000). An
// empty or half-typed value is marked, and the marked well paints clear inside the swatch's ring,
// as v5's empty preview (`.fi-fo-color-picker-preview.fi-empty`) does. The text input, not the
// swatch, is what the wire value follows.
const swatch = computed(() => toSwatchHex(parsed.value));
const empty = computed(() => parsed.value === undefined);

const swatchLabel = computed(() =>
    props.label === undefined || props.label === "" ? "Color picker" : `${props.label} picker`,
);

/**
 * The swatch writes the declared format, never raw hex. A native colour input only hands back hex,
 * and writing it through would silently turn an `rgba(...)` value into `#rrggbb`. The picked
 * colour is converted into the declared format, carrying the field's current alpha: a new hue on
 * `rgba(15, 23, 42, 0.9)` keeps the 0.9.
 */
function onSwatch(event: Event): void {
    const picked = parseColor((event.target as HTMLInputElement).value);

    if (picked === undefined) {
        return;
    }

    model.value = formatColor({ ...picked, a: parsed.value?.a ?? 1 }, format.value);

    if (props.live) {
        validate();
    }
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
                <div class="flex h-full items-center gap-2">
                    <!--
                      A raw element, since the vendored registry has no colour input. The
                      pseudo-element utilities strip the UA swatch's padding and border so it
                      reads as one colour in both themes; they are static class literals, so they
                      survive the dist scan.
                    -->
                    <input
                        type="color"
                        data-slot="color-swatch"
                        :value="swatch"
                        :disabled="disabled"
                        :aria-label="swatchLabel"
                        :data-empty="empty ? '' : undefined"
                        class="h-8 w-10 shrink-0 cursor-pointer rounded-lg border border-input bg-transparent p-1 disabled:pointer-events-none disabled:opacity-50 [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:rounded-md [&::-webkit-color-swatch]:border-0 data-empty:[&::-webkit-color-swatch]:bg-transparent! data-empty:[&::-moz-color-swatch]:bg-transparent!"
                        @input="onSwatch"
                    >
                    <Input
                        :id="id"
                        v-model="model"
                        :disabled="disabled"
                        :aria-required="required || undefined"
                        :aria-invalid="error ? true : undefined"
                        :aria-describedby="describedBy"
                        v-bind="extraInputAttributes"
                        @blur="blurred()"
                    />
                </div>
            </OrielAffixes>
        </template>
    </OrielFieldFrame>
</template>
