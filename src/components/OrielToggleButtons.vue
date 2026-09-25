<script setup lang="ts">
import { computed, useId } from "vue";
import OrielFieldFrame from "@/components/fields/OrielFieldFrame.vue";
import { buttonVariants } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useOrielField } from "@/composables/orielForm";
import { surfaceColor } from "@/lib/colorVariant";
import type { OrielFieldProps } from "@/lib/fieldProps";
import { resolveIcon } from "@/lib/iconRegistry";
import { cn } from "@/lib/utils";
import type { OrielNode } from "@/protocol";

/**
 * A segmented single- or multi-choice field on native inputs.
 *
 * v5's control is a hidden `<input type="radio">` or `<input type="checkbox">` with a `<label
 * for>` styled as a button, its container `role="radiogroup"` when single and `role="group"` when
 * multiple. shadcn-vue's `toggle-group` is the wrong primitive: reka's `ToggleGroupRoot` emits
 * `role="group"` with `aria-pressed` buttons, so a single-select would announce an exclusive
 * choice as independent toggles, or put `role="radiogroup"` over non-radios, an invalid ARIA
 * relationship. Native inputs give real group semantics, keyboard behaviour and form
 * participation.
 *
 * The input is hidden but stays in the tab order, so it is still the control the reader focuses;
 * the focus ring draws on the label through `peer-focus-visible`.
 */
interface ToggleOption {
    value: string | number | boolean;
    label: string;
}

defineOptions({ orielReceivesNode: true });

const props = defineProps<
    OrielFieldProps & {
        options?: ToggleOption[];
        colors?: Record<string, string>;
        icons?: Record<string, string>;
        tooltips?: Record<string, string>;
        multiple?: boolean;
        inline?: boolean;
        grouped?: boolean;
        hiddenButtonLabels?: boolean;
        columns?: number;
        default?: string | number | boolean | Array<string | number | boolean>;
        node?: OrielNode;
    }
>();

const labelId = useId();
const fallback = computed(() => (props.multiple === true ? [] : ""));
const { model, error, errors, validate } = useOrielField<string | number | boolean | Array<string | number | boolean>>(
    () => props.name,
    props.default ?? fallback.value,
);

const options = computed(() => props.options ?? []);

function optionId(value: ToggleOption["value"]): string {
    return `${labelId}-${String(value)}`;
}

function keyOf(value: ToggleOption["value"]): string {
    return String(value);
}

function isSelected(value: ToggleOption["value"]): boolean {
    return props.multiple === true ? (Array.isArray(model.value) ? model.value.includes(value) : false) : model.value === value;
}

function select(value: ToggleOption["value"], checked: boolean): void {
    if (props.multiple !== true) {
        model.value = value;
    } else {
        const current = Array.isArray(model.value) ? model.value : [];

        model.value = checked ? [...current, value] : current.filter((entry) => entry !== value);
    }

    if (props.live) {
        validate();
    }
}

/**
 * The button treatment. An unselected option is an outline button whatever its colour, since a row
 * painted in every option's colour says nothing about which is chosen; colour is what selection
 * looks like, as in v5's `fi-btn` states.
 */
function surfaceFor(value: ToggleOption["value"]): string {
    if (!isSelected(value)) {
        return cn(buttonVariants({ variant: "outline" }));
    }

    const surface = surfaceColor(props.colors?.[keyOf(value)], "toggle button");

    return cn(buttonVariants({ variant: surface.variant }), surface.class);
}

const containerClass = computed(() => {
    if (props.grouped === true) {
        // One segmented bar: the buttons share edges, so only the outer corners round and inner
        // borders collapse into one.
        return "flex w-fit flex-row items-stretch [&>*>label]:rounded-none [&>*:first-child>label]:rounded-l-md [&>*:last-child>label]:rounded-r-md [&>*:not(:first-child)>label]:-ms-px";
    }

    if (props.inline === true) {
        return "flex flex-row flex-wrap gap-3";
    }

    return "grid gap-3";
});

/**
 * Truncation belongs to the grid alone, because only the grid gives a button a width it did not
 * choose: `columns(n)` gives each button a fixed track, so a long word is cut rather than
 * overflowing. An inline row wraps instead, and a joined bar is `w-fit`, sized by its content, so
 * `truncate` there would cut a label to fit a width derived from that label. The browser assertion
 * measures the span, which is the element that overflows, with no tolerance.
 */
const truncates = computed(() => props.grouped !== true && props.inline !== true);
const optionWrapperClass = computed(() => (truncates.value ? "relative min-w-0" : "relative shrink-0"));
const wordClass = computed(() => (truncates.value ? "truncate" : ""));
const labelClass = computed(() =>
    cn(
        "cursor-pointer peer-focus-visible:ring-ring/50 peer-focus-visible:border-ring peer-focus-visible:ring-3 peer-disabled:pointer-events-none peer-disabled:opacity-50",
        truncates.value ? "w-full" : "",
    ),
);

const gridStyle = computed(() =>
    props.grouped !== true && props.inline !== true && props.columns !== undefined
        ? { gridTemplateColumns: `repeat(${props.columns}, minmax(0, 1fr))` }
        : undefined,
);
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
        :control-id="labelId"
        :label-for="false"
        :slots="node?.slots"
    >
        <!--
          Like a radio group this has no single labelable control, so the frame's label points its
          `for` nowhere and the container names itself against that label, with describedBy on the
          container. v5 reaches the same answer by passing `labelTag: 'div'`.
        -->
        <template #control="{ describedBy, labelledBy }">
            <div
                :role="multiple ? 'group' : 'radiogroup'"
                :aria-labelledby="labelledBy"
                :aria-describedby="describedBy"
                :aria-invalid="error ? true : undefined"
                :class="containerClass"
                :style="gridStyle"
                data-slot="toggle-buttons"
            >
                <div v-for="option in options" :key="keyOf(option.value)" :class="optionWrapperClass">
                    <input
                        :id="optionId(option.value)"
                        class="peer sr-only"
                        :type="multiple ? 'checkbox' : 'radio'"
                        :name="multiple ? undefined : labelId"
                        :checked="isSelected(option.value)"
                        :disabled="disabled && tooltips?.[keyOf(option.value)] === undefined"
                        :aria-disabled="disabled ? 'true' : undefined"
                        @change="select(option.value, ($event.target as HTMLInputElement).checked)"
                    >
                    <!--
                      A disabled option with a tooltip keeps its control enabled and says so with
                      aria-disabled alone, as v5 does: a disabled element cannot show a tooltip,
                      so disabling it would make the explanation unreachable.
                    -->
                    <TooltipProvider v-if="tooltips?.[keyOf(option.value)] !== undefined">
                        <Tooltip>
                            <TooltipTrigger as-child>
                                <label
                                    :for="optionId(option.value)"
                                    :aria-label="hiddenButtonLabels ? option.label : undefined"
                                    :class="
                                        cn(
                                            surfaceFor(option.value),
                                            labelClass,
                                            disabled ? 'opacity-50' : '',
                                        )
                                    "
                                    :data-oriel-toggle-button="keyOf(option.value)"
                                    :data-state="isSelected(option.value) ? 'on' : 'off'"
                                >
                                    <component :is="resolveIcon(icons[keyOf(option.value)]!)" v-if="icons?.[keyOf(option.value)]" class="size-4 shrink-0" aria-hidden="true" />
                                    <span v-if="!hiddenButtonLabels" :class="wordClass">{{ option.label }}</span>
                                </label>
                            </TooltipTrigger>
                            <TooltipContent>{{ tooltips[keyOf(option.value)] }}</TooltipContent>
                        </Tooltip>
                    </TooltipProvider>
                    <label
                        v-else
                        :for="optionId(option.value)"
                        :aria-label="hiddenButtonLabels ? option.label : undefined"
                        :class="
                            cn(
                                surfaceFor(option.value),
                                labelClass,
                            )
                        "
                        :data-oriel-toggle-button="keyOf(option.value)"
                        :data-state="isSelected(option.value) ? 'on' : 'off'"
                    >
                        <component :is="resolveIcon(icons[keyOf(option.value)]!)" v-if="icons?.[keyOf(option.value)]" class="size-4 shrink-0" aria-hidden="true" />
                        <span v-if="!hiddenButtonLabels" :class="wordClass">{{ option.label }}</span>
                    </label>
                </div>
            </div>
        </template>
    </OrielFieldFrame>
</template>
