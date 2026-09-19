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
 * The ADR-0049 colour field: a text input holding the colour string in the
 * field's declared format, beside a swatch that picks one.
 *
 * DIVERGENCE (deliberate, "parity is the floor, not the ceiling"). Filament v5
 * renders the third-party `vanilla-colorful` custom element (`<hex-color-picker>`
 * and friends) inside a panel. Its keyboard behaviour could not be verified from
 * source, so Oriel does not reproduce it: the swatch here is the platform's own
 * `<input type="color">`, which every browser makes keyboard operable and every
 * screen reader announces, for free and without a third-party dependency. What
 * is given up is the saturation/hue plane's visual richness; what is gained is a
 * control whose accessibility is the platform's problem rather than ours.
 *
 * DIVERGENCE (accessibility, the same precedent as the DatePicker's trigger).
 * The swatch is a SECOND control inside one field, and the field label can only
 * name one of them, so the swatch carries its own composed accessible name. An
 * unnamed colour input is an axe failure, and "the label names the text input"
 * does not fix it. There is no translations bag on this node (core emits only
 * name, label, format, and default), so the name is composed from the label.
 */
defineOptions({ orielReceivesNode: true });

const props = defineProps<OrielFieldProps & OrielAffixProps & {
    default?: string;
    /** hex (the wire default, and absent then), hsl, rgb, or rgba. */
    format?: string;
    node?: OrielNode;
}>();

const id = useId();
const { model, error, errors, validate, blurred } = useOrielField<string>(() => props.name, props.default ?? "");

// Absent means hex on the wire (ADR-0002 canonical form), and an unknown string
// is treated as hex rather than trusted: core validates the format at build time,
// so anything else arriving here is not something to guess at.
const format = computed(() => toColorFormat(props.format));

const parsed = computed(() => parseColor(model.value));

// The platform control speaks 6-digit hex and has no empty state (its own
// default value is #000000), so an empty or half-typed value paints black rather
// than nothing. That is a property of the native control, not a written value:
// the text input, not the swatch, is what the wire value follows.
const swatch = computed(() => toSwatchHex(parsed.value));

const swatchLabel = computed(() =>
    props.label === undefined || props.label === "" ? "Color picker" : `${props.label} picker`,
);

/**
 * The swatch writes the DECLARED format, never raw hex.
 *
 * `format` chooses the string shape the field reads and writes, and a native
 * colour input only ever hands back hex, so writing that hex straight through
 * would silently replace an `rgba(...)` value with `#rrggbb` and quietly change
 * the shape the server is about to store. Instead the picked colour is converted
 * into the declared format, and the alpha channel of the value already in the
 * field is carried across: picking a new hue on `rgba(15, 23, 42, 0.9)` keeps the
 * 0.9. The text input remains the authority on the format's exact spelling; the
 * swatch only ever changes the colour.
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
                <div class="flex items-center gap-2">
                    <!-- The vendored Input is a text control, so the swatch is a raw
                         element rather than an Oriel-ised primitive: the shadcn-vue
                         registry has no colour input to vendor. The pseudo-element
                         utilities strip the UA's own swatch padding and border so the
                         block reads as one colour in both themes; they are static class
                         literals, so they survive the dist scan. -->
                    <input
                        type="color"
                        data-slot="color-swatch"
                        :value="swatch"
                        :disabled="disabled"
                        :aria-label="swatchLabel"
                        class="h-8 w-10 shrink-0 cursor-pointer rounded-lg border border-input bg-transparent p-1 disabled:pointer-events-none disabled:opacity-50 [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:rounded-md [&::-webkit-color-swatch]:border-0"
                        @input="onSwatch"
                    >
                    <Input
                        :id="id"
                        v-model="model"
                        :disabled="disabled"
                        :aria-required="required || undefined"
                        :aria-invalid="error ? true : undefined"
                        :aria-describedby="describedBy"
                        @blur="blurred()"
                    />
                </div>
            </OrielAffixes>
        </template>
    </OrielFieldFrame>
</template>
