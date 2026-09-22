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
 * A segmented single- or multi-choice field (ADR-0091).
 *
 * IT RENDERS ON NATIVE INPUTS, and that is a decision rather than a shortcut.
 * v5's control is a hidden `<input type="radio">` or `<input type="checkbox">`
 * with a `<label for>` styled as a button
 * (`forms/src/Components/ToggleButtons.php:130-141` at v5.8.4), and its
 * container is `role="radiogroup"` when single, `role="group"` when multiple
 * (`:94`). shadcn-vue's `toggle-group` is the wrong primitive for it: measured
 * at the installed reka-ui 2.10.1, `ToggleGroupRoot` emits `role="group"`
 * (`ToggleGroupRoot.js:96`) and its items are `aria-pressed` buttons, so a
 * single-select built on it would either announce a mutually exclusive choice
 * as a row of independent toggles, or carry `role="radiogroup"` over children
 * that are not radios — the invalid ARIA relationship this project refuses to
 * reproduce. A native input is also the thing ADR-0083 D3 found missing from
 * both of Oriel's editable boolean controls, so this surface has it by
 * construction: real group semantics, real keyboard behaviour, real form
 * participation, none of it emulated.
 *
 * The input is hidden but NOT removed from the tab order, so it is still the
 * control the reader focuses and operates; the focus ring is drawn on the label
 * through `peer-focus-visible`.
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
 * The button treatment. An UNSELECTED option is an outline button whatever its
 * colour, because a row where every option is painted in its own colour says
 * nothing about which one is chosen; the colour is what SELECTION looks like.
 * v5 reaches the same place through its own `fi-btn` colour states.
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
        // One segmented bar: the buttons share edges, so only the outer corners
        // round and the inner borders collapse into one.
        return "flex w-fit flex-row items-stretch [&>*>label]:rounded-none [&>*:first-child>label]:rounded-l-md [&>*:last-child>label]:rounded-r-md [&>*:not(:first-child)>label]:-ms-px";
    }

    if (props.inline === true) {
        return "flex flex-row flex-wrap gap-3";
    }

    return "grid gap-3";
});

/**
 * TRUNCATION BELONGS TO THE GRID AND NOWHERE ELSE, and the reason is that only
 * the grid has a width the button did not choose. `columns(n)` gives every
 * button a fixed track, so a long word has to be cut rather than allowed to
 * overflow its neighbour. An inline row wraps instead, and a joined bar is
 * `w-fit` and sized BY its content, so `truncate` there cuts a label to fit a
 * width that was derived from the label — which painted "Team only" as
 * "Team on..." with empty space beside it.
 *
 * Found by the visual pass, and the FIRST measurement of it was wrong in the
 * way this project has already recorded once: an assertion on the BUTTON's
 * scroll extent saw nothing, because the button is not the element that
 * overflows, and a `+ 1` tolerance meant to absorb sub-pixel noise then
 * swallowed the one pixel the SPAN was over by. The browser assertion measures
 * the span, with no tolerance.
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
        <!-- Like a radio group, this has no single labelable control, so the
        frame is told not to point its label's `for` anywhere and the container
        names itself against that label instead. describedBy goes on the
        container for the same reason. v5 reaches the identical conclusion from
        the other direction, passing `labelTag: 'div'` rather than a label. -->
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
                    <!-- A DISABLED option that carries a tooltip keeps its
                    control enabled and says so with aria-disabled alone, which
                    is v5's own behaviour (ToggleButtons.php:118): a disabled
                    element cannot show a tooltip, so disabling it would make
                    the explanation for the disabling unreachable. -->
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
