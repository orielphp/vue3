<script setup lang="ts">
import OrielFieldFrame from "@/components/fields/OrielFieldFrame.vue";
import OrielSliderControl from "@/components/fields/OrielSliderControl.vue";
import { useOrielField } from "@/composables/orielForm";
import type { OrielFieldProps } from "@/lib/fieldProps";
import { sliderSeed, type SliderConfig, type SliderValue } from "@/lib/slider";
import type { OrielNode } from "@/protocol";

/**
 * v5's slider (ADR-0105): one or more handles along a track, drawn by noUiSlider
 * through `OrielSliderControl`, the one module that loads it. This adapter owns
 * the wire: the value, the frame's chrome, and the names the frame hands out.
 *
 * A track has no single labelable element, so the frame draws its label without
 * a `for` and hands back its id, which names the group and each handle, as v5's
 * `role="group"` and `aria-labelledby` do (`Slider.php:528-533`).
 */
defineOptions({ orielReceivesNode: true });

// `rtl` DEFAULTS TO UNDEFINED through withDefaults, and that is load-bearing:
// Vue coerces an ABSENT boolean prop to `false`, which would read every slider
// as told "not right to left" and lose the third state, where the track follows
// the page's direction and a vertical one runs bottom to top.
const props = withDefaults(
    defineProps<
        OrielFieldProps &
            SliderConfig & {
                /** Declared so it does not fall through; see changed(). */
                liveOnBlur?: boolean;
                translations?: { handle?: string };
                node?: OrielNode;
            }
    >(),
    { rtl: undefined },
);

const { model, error, errors, validate, blurred } = useOrielField<SliderValue>(() => props.name, sliderSeed(props));

// Every live slider validates, and so re-evaluates, on the change, as v5
// entangles even a live(onBlur) slider live (`HasStateBindingModifiers.php`):
// a tap on the track moves the handle without focusing it, so no blur would
// ever follow. Leaving the slider therefore adds nothing for a live one, where
// it would send the same round trip twice.
function changed(value: SliderValue): void {
    model.value = value;

    if (props.live === true) {
        validate();
    }
}

function left(): void {
    if (props.live !== true) {
        blurred();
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
        :label-for="false"
        :slots="node?.slots"
    >
        <template #control="{ describedBy, labelledBy }">
            <OrielSliderControl
                :config="props"
                :model-value="model"
                :labelled-by="labelledBy"
                :described-by="describedBy"
                :invalid="errors.length > 0"
                :disabled="disabled"
                :handle-label="translations?.handle"
                @update:model-value="changed"
                @blurred="left"
            />
        </template>
    </OrielFieldFrame>
</template>
