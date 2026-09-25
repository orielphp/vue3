<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, useId, useTemplateRef, watch } from "vue";
import { sameSliderValue, sliderOptions, sliderState, type SliderConfig, type SliderValue } from "@/lib/slider";

/**
 * The driven surface of the ADR-0105 slider, and the ONLY module in this package
 * that loads noUiSlider.
 *
 * THE WRAP CONTRACT (ADR-0105 D1). noUiSlider is the fifth standing-rule-2
 * exception, after EasyMDE, Tiptap, chart.js and vue-currency-input, bounded the same way: an
 * optional peer dependency pinned at 15.8.1, externalised, and imported here
 * lazily so a page with no slider never fetches it. Nothing outside this file
 * names it, and what this file uses of it is enumerated in `NoUiSliderApi`
 * below. The adapter above owns every wire semantic; this speaks numbers.
 *
 * ITS STYLESHEET IS NOT IMPORTED. The functional rules noUiSlider needs are
 * restated in `styles/oriel.css`, scoped to `.oriel-slider` and themed on the
 * host's tokens, so a consumer imports nothing beside `oriel.css` and there is
 * no hardcoded colour to retarget in dark mode.
 *
 * THE STATE FOLLOWS `change`, as v5's does (`slider.js:84-86`): noUiSlider fires
 * it when a drag ends, on a tap and on a key press, and never for a `set()`, so
 * pushing the state back in cannot loop.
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
    /** ADR-0105 D3: the per-handle name template, `:position of :count`. */
    handleLabel?: string;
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
 * v5 names every handle with the field's one label (`slider.js:67-78`), so the
 * two handles of a range announce the same name. Each gets its position joined
 * to that label here: "Price, 1 of 2".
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
 * Unset, the track follows the page's direction, and a vertical track runs
 * bottom to top, which noUiSlider calls right to left: v5's default
 * (`Slider.php:368-371`), reading the page's `dir` where v5 reads its panel's.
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
        // noUiSlider's disable() only takes the handle out of the tab order, so
        // a disabled handle was still announced as an ordinary slider, in v5
        // too. The state is said where the role is.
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
        // An OPTIONAL peer dependency, so a host may render a slider without it:
        // say what is missing rather than leave an unhandled rejection behind.
        console.error("[oriel] A slider could not load noUiSlider, an optional peer dependency of @oriel/vue3. If it is not installed: npm install nouislider@15.8.1", error);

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

    // The state follows what is drawn. The seed already lands where noUiSlider
    // would draw it, but a rebuild can move a handle (a reactive answer
    // narrowing the track), and noUiSlider's own arithmetic has the last word.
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
 * The options noUiSlider was built from, as one string. A rebuilt node (a
 * reactive answer, a new record) may change one noUiSlider cannot update in
 * place, such as the orientation or the handle count, so a change here rebuilds
 * it from the current state. A string, and only the options, because the
 * config is the adapter's whole props: comparing an array rebuilt on every run
 * rebuilt the slider on every re-render and dropped the reader's focus.
 */
const optionsKey = computed(() =>
    JSON.stringify([sliderOptions(props.config, 0, false), props.config.decimalPlaces, props.config.rtl, handleCount.value]),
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

/** Leaving the slider, not moving between its own handles, is the blur. */
function onFocusOut(event: FocusEvent): void {
    if (!(event.relatedTarget instanceof Node) || group.value?.contains(event.relatedTarget) !== true) {
        emit("blurred");
    }
}
</script>

<template>
    <div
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
