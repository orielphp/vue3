<script setup lang="ts">
import { computed, useId } from "vue";
import OrielFieldFrame from "@/components/fields/OrielFieldFrame.vue";
import { buttonVariants, type ButtonVariants } from "@/components/ui/button";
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
    value: string | number | boolean | bigint;
    label: string;
    /** disableOptionWhen(): listed but not pickable. Positive-only. */
    disabled?: boolean;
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
        gridDirection?: "row" | "column";
        fullWidth?: boolean;
        size?: string;
        default?: string | number | boolean | bigint | Array<string | number | boolean | bigint>;
        node?: OrielNode;
    }
>();

const labelId = useId();
const fallback = computed(() => (props.multiple === true ? [] : ""));
const { model, error, errors, validate } = useOrielField<string | number | boolean | bigint | Array<string | number | boolean | bigint>>(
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

/** The field's disabled() or the option's own disableOptionWhen(). */
function isOff(option: ToggleOption): boolean {
    return props.disabled === true || option.disabled === true;
}

function select(option: ToggleOption, input: HTMLInputElement): void {
    const value = option.value;
    const checked = input.checked;

    // A tooltip keeps a disabled option's input enabled, so the change is undone here.
    if (isOff(option)) {
        input.checked = isSelected(value);

        return;
    }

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
 * v5's five button sizes over the vendored four; `xl` is `lg` one step taller, as v5's `fi-size-xl`
 * pads past `fi-size-lg`. v5 shrinks the icon at xs and sm only.
 */
const BUTTON_SIZES: Record<string, { variant: ButtonVariants["size"]; class?: string }> = {
    xs: { variant: "xs" },
    sm: { variant: "sm" },
    md: { variant: "default" },
    lg: { variant: "lg" },
    xl: { variant: "lg", class: "h-10 px-3" },
};

const buttonSize = computed(() => BUTTON_SIZES[props.size ?? "md"] ?? BUTTON_SIZES.md!);
const iconClass = computed(() => (props.size === "xs" || props.size === "sm" ? "shrink-0" : "size-4 shrink-0"));

/**
 * The button treatment. An unselected option is an outline button whatever its colour, since a row
 * painted in every option's colour says nothing about which is chosen; colour is what selection
 * looks like, as in v5's `fi-btn` states.
 */
function surfaceFor(value: ToggleOption["value"]): string {
    const size = buttonSize.value;

    if (!isSelected(value)) {
        return cn(buttonVariants({ variant: "outline", size: size.variant }), size.class);
    }

    const surface = surfaceColor(props.colors?.[keyOf(value)], "toggle button");

    return cn(buttonVariants({ variant: surface.variant, size: size.variant }), size.class, surface.class);
}

const containerClass = computed(() => {
    if (props.grouped === true) {
        // One segmented bar: the buttons share edges, so only the outer corners round and inner
        // borders collapse into one.
        return cn("flex flex-row items-stretch [&>*>label]:rounded-none [&>*:first-child>label]:rounded-l-md [&>*:last-child>label]:rounded-r-md [&>*:not(:first-child)>label]:-ms-px", props.fullWidth ? "w-full [&>*]:grow [&>*>label]:w-full" : "w-fit");
    }

    if (props.inline === true) {
        return "flex flex-row flex-wrap gap-3";
    }

    return flowsDown.value ? "block" : "grid gap-3";
});

/**
 * Truncation belongs to the grid alone, because only the grid gives a button a width it did not
 * choose: `columns(n)` gives each button a fixed track, so a long word is cut rather than
 * overflowing. An inline row wraps instead, and a joined bar is `w-fit`, sized by its content, so
 * `truncate` there would cut a label to fit a width derived from that label. The browser assertion
 * measures the span, which is the element that overflows, with no tolerance.
 */
const truncates = computed(() => props.grouped !== true && props.inline !== true);

/** v5 fills `columns(n)` down each column (CSS multi-column) unless told `row`; never inline or grouped. */
const flowsDown = computed(() => truncates.value && (props.columns ?? 1) > 1 && props.gridDirection !== "row");

const optionWrapperClass = computed(() => {
    if (!truncates.value) {
        return cn("relative shrink-0", props.inline === true && props.fullWidth ? "grow" : "");
    }

    return cn("relative min-w-0", flowsDown.value ? "mb-3 break-inside-avoid" : "");
});
const wordClass = computed(() => (truncates.value ? "truncate" : ""));

/** A grid button is as wide as its word, as in v5, capped at its track so a long word truncates. */
const labelClass = computed(() =>
    cn(
        "cursor-pointer peer-focus-visible:ring-ring/50 peer-focus-visible:border-ring peer-focus-visible:ring-3 peer-disabled:pointer-events-none peer-disabled:opacity-50",
        truncates.value ? (props.fullWidth ? "w-full" : "max-w-full") : "",
        props.inline === true && props.fullWidth ? "w-full" : "",
    ),
);

const gridStyle = computed(() => {
    if (!truncates.value || props.columns === undefined) {
        return undefined;
    }

    return flowsDown.value
        ? { columnCount: props.columns, columnGap: "0.75rem" }
        : { gridTemplateColumns: `repeat(${props.columns}, minmax(0, 1fr))` };
});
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
                        :disabled="isOff(option) && tooltips?.[keyOf(option.value)] === undefined"
                        :aria-disabled="isOff(option) ? 'true' : undefined"
                        v-bind="extraInputAttributes"
                        @change="select(option, $event.target as HTMLInputElement)"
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
                                            isOff(option) ? 'opacity-50' : '',
                                        )
                                    "
                                    :data-oriel-toggle-button="keyOf(option.value)"
                                    :data-state="isSelected(option.value) ? 'on' : 'off'"
                                >
                                    <component :is="resolveIcon(icons[keyOf(option.value)]!)" v-if="icons?.[keyOf(option.value)]" aria-hidden="true" :class="iconClass" />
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
                        <component :is="resolveIcon(icons[keyOf(option.value)]!)" v-if="icons?.[keyOf(option.value)]" aria-hidden="true" :class="iconClass" />
                        <span v-if="!hiddenButtonLabels" :class="wordClass">{{ option.label }}</span>
                    </label>
                </div>
            </div>
        </template>
    </OrielFieldFrame>
</template>
