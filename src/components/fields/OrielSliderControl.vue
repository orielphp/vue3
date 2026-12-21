<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, useId, useTemplateRef, watch } from "vue";
import { stringifyJson } from "@/lib/json";
import { sameSliderValue, sliderOptions, sliderState, type SliderConfig, type SliderValue } from "@/lib/slider";

/**
 * The slider's driven surface, and the only module that loads noUiSlider.
 *
 * noUiSlider is an optional peer dependency at ^15.8 (its behaviour was measured on 15.8.1),
 * externalised and imported here lazily, so a page with no slider never fetches it. Nothing
 * else names it, and what this file uses of it is enumerated in `NoUiSliderApi`. The adapter
 * above owns every wire semantic; this speaks numbers.
 *
 * Its stylesheet is not imported: the functional rules are restated in `styles/oriel.css`,
 * scoped to `.oriel-slider` and themed on the host's tokens, so a consumer imports only
 * `oriel.css` and dark mode has no hardcoded colour to retarget.
 *
 * The state follows `change`, as v5's does: noUiSlider fires it when a drag ends, on a tap and
 * on a key press, never for a `set()`, so pushing state back in cannot loop.
 */
interface NoUiSliderApi {
    target: HTMLElement;
    on(event: "change", callback: (values: Array<number | string>) => void): void;
    get(): number | string | Array<number | string>;
    set(value: SliderValue): void;
    disable(): void;
    enable(): void;
    destroy(): void;
}

const props = defineProps<{
    config: SliderConfig;
    modelValue: SliderValue;
    /** The field label's id, from the frame. */
    labelledBy?: string;
    /** Helper text and errors, from the frame. */
    describedBy?: string;
    invalid?: boolean;
    disabled?: boolean;
    /** The per-handle name template, `:position of :count`. */
    handleLabel?: string;
    /** The field's base bag, v5's `extraAttributes()` on the group. */
    extraAttributes?: Record<string, unknown>;
}>();

const emit = defineEmits<{
    "update:modelValue": [value: SliderValue];
    blurred: [];
}>();

const group = useTemplateRef<HTMLDivElement>("group");
const track = useTemplateRef<HTMLDivElement>("track");
const uid = useId();

let slider: NoUiSliderApi | null = null;
let disposed = false;

const handleCount = computed(() => (Array.isArray(props.modelValue) ? props.modelValue.length : 1));

/**
 * v5 names every handle with the field's one label, so a range's two handles announce the same
 * name. Each gets its position joined to that label here: "Price, 1 of 2".
 */
const handleNames = computed(() =>
    handleCount.value > 1 && props.handleLabel !== undefined
        ? Array.from({ length: handleCount.value }, (_, index) =>
              props.handleLabel!.replace(":position", String(index + 1)).replace(":count", String(handleCount.value)),
          )
        : [],
);

function handleNameId(index: number): string {
    return `${uid}-handle-${index}`;
}

/**
 * Unset, the track follows the page's direction, and a vertical track runs bottom to top
 * (noUiSlider's right to left), v5's default, reading the page's `dir` where v5 reads its panel's.
 */
function isRtl(element: HTMLElement): boolean {
    return props.config.rtl ?? (props.config.vertical === true || getComputedStyle(element).direction === "rtl");
}

function applyHandleAttributes(): void {
    if (slider === null) {
        return;
    }

    slider.target.querySelectorAll<HTMLElement>(".noUi-handle").forEach((handle, index) => {
        const labelledBy = [props.labelledBy, handleNames.value[index] === undefined ? undefined : handleNameId(index)]
            .filter((id): id is string => id !== undefined)
            .join(" ");

        setAttribute(handle, "aria-labelledby", labelledBy === "" ? undefined : labelledBy);
        setAttribute(handle, "aria-describedby", props.describedBy);
        setAttribute(handle, "aria-invalid", props.invalid === true ? "true" : undefined);
        // noUiSlider's disable() only removes the handle from the tab order, so a disabled handle
        // would still be announced as an ordinary slider, as in v5. The state is said where the
        // role is.
        setAttribute(handle, "aria-disabled", props.disabled === true ? "true" : undefined);
    });
}

function setAttribute(element: HTMLElement, name: string, value: string | undefined): void {
    if (value === undefined) {
        element.removeAttribute(name);

        return;
    }

    element.setAttribute(name, value);
}

function applyDisabled(): void {
    if (props.disabled === true) {
        slider?.disable();

        return;
    }

    slider?.enable();
}

async function create(): Promise<void> {
    const element = track.value;

    if (element === null || group.value === null) {
        return;
    }

    let noUiSlider: { create(target: HTMLElement, options: object): NoUiSliderApi };

    try {
        noUiSlider = (await import("nouislider")).default as unknown as typeof noUiSlider;
    } catch (error) {
        // An optional peer dependency, so say what is missing rather than leave an unhandled
        // rejection.
        console.error("[oriel] A slider could not load noUiSlider, an optional peer dependency of @orielphp/vue3. If it is not installed: npm install nouislider@^15.8", error);

        return;
    }

    // Unmounted, or rebuilt, while the chunk loaded.
    if (disposed || slider !== null) {
        return;
    }

    slider = noUiSlider.create(element, sliderOptions(props.config, props.modelValue, isRtl(group.value)));
    slider.on("change", (values) => emit("update:modelValue", sliderState(values)));

    applyHandleAttributes();
    applyDisabled();

    // The state follows what is drawn: a rebuild can move a handle (a reactive answer narrowing
    // the track), and noUiSlider's arithmetic has the last word.
    const drawn = slider.get();
    const landed = sliderState(Array.isArray(drawn) ? drawn : [drawn]);

    if (!sameSliderValue(landed, props.modelValue)) {
        emit("update:modelValue", landed);
    }
}

function destroy(): void {
    slider?.destroy();
    slider = null;
}

onMounted(create);

onBeforeUnmount(() => {
    disposed = true;
    destroy();
});

/**
 * The options noUiSlider was built from, as one string. A rebuilt node may change an option
 * noUiSlider cannot update in place (orientation, handle count), so a change rebuilds it from the
 * current state. A string of the options only: comparing an array rebuilt every run would rebuild
 * the slider on every re-render and drop the reader's focus.
 */
const optionsKey = computed(() =>
    stringifyJson([sliderOptions(props.config, 0, false), props.config.decimalPlaces, props.config.rtl, handleCount.value]),
);

watch(optionsKey, () => {
    destroy();
    void create();
});

// A reset or a server-side `$set` rewrites the state underneath the slider.
watch(
    () => props.modelValue,
    (next) => {
        if (slider === null) {
            return;
        }

        const current = slider.get();

        if (!sameSliderValue(sliderState(Array.isArray(current) ? current : [current]), next)) {
            slider.set(next);
        }
    },
);

watch(() => [props.labelledBy, props.describedBy, props.invalid, handleNames.value], applyHandleAttributes);

watch(
    () => props.disabled,
    () => {
        applyDisabled();
        applyHandleAttributes();
    },
);

/** Leaving the slider, not moving between its handles, is the blur. */
function onFocusOut(event: FocusEvent): void {
    if (!(event.relatedTarget instanceof Node) || group.value?.contains(event.relatedTarget) !== true) {
        emit("blurred");
    }
}
</script>

<template>
    <div
        v-bind="extraAttributes"
        ref="group"
        role="group"
        class="oriel-slider"
        :aria-labelledby="labelledBy"
        :data-vertical="config.vertical === true ? true : undefined"
        :data-pips="config.pipsMode !== undefined ? true : undefined"
        :data-tooltips="config.tooltips === true || (Array.isArray(config.tooltips) && config.tooltips.includes(true)) ? true : undefined"
        @focusout="onFocusOut"
    >
        <div ref="track" data-slot="slider-track" />
        <span v-for="(name, index) in handleNames" :id="handleNameId(index)" :key="index" class="sr-only">{{ name }}</span>
    </div>
</template>
