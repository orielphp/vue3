<script setup lang="ts">
import { CalendarDate } from "@internationalized/date";
import { CalendarIcon } from "@lucide/vue";
import type { DateValue } from "reka-ui";
import type { OrielAffixProps, OrielFieldProps } from "@/lib/fieldProps";
import type { OrielNode } from "@/protocol";
import { toDateValue } from "@/lib/temporalFields";
import { computed, ref, useId } from "vue";
import OrielAffixes from "@/components/fields/OrielAffixes.vue";
import OrielFieldFrame from "@/components/fields/OrielFieldFrame.vue";
import { Button } from "@/components/ui/button";
import { Calendar, type LayoutTypes } from "@/components/ui/calendar";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useOrielField } from "@/composables/orielForm";
import { useOrielCalendarTuners } from "@/composables/orielCalendarTuners";
import { displayLabel } from "@/lib/temporalDisplay";

// The stored value is always an ISO Y-m-d string: a date-only field has one legal storage shape,
// so it has no format().
//
// displayFormat applies to the vendored calendar's trigger only; a native input's display belongs
// to the browser and its locale, as in v5.
//
// native defaults to true: the wire emits only false. Vue coerces an absent boolean prop to false,
// so withDefaults restores the default.
defineOptions({ orielReceivesNode: true });

const props = withDefaults(
    defineProps<OrielFieldProps & OrielAffixProps & {
        placeholder?: string;
        default?: string;
        native?: boolean;
        minDate?: string;
        maxDate?: string;
        displayFormat?: string;
        // The vendored calendar's caption layout, putting month and year in dropdowns. Absent
        // renders the plain prev and next heading. Inert on the native input.
        captionLayout?: LayoutTypes;
        // The calendar tuners, all inert on the native input for v5's reason: the browser owns
        // that picker's panel.
        closeOnDateSelection?: boolean;
        defaultFocusedDate?: string;
        disabledDates?: string[];
        firstDayOfWeek?: number | null;
        locale?: string;
        // The author's raw bag for the button that opens the calendar, drawn on the vendored
        // trigger only.
        extraTriggerAttributes?: Record<string, unknown>;
        node?: OrielNode;
    }>(),
    { native: true },
);

const id = useId();
const { model, error, errors, validate, blurred } = useOrielField<string>(() => props.name, props.default ?? "");

const useCalendar = computed(() => props.native === false);

const calendarValue = computed<DateValue | undefined>({
    get: () => toDateValue(model.value),
    set: (value) => {
        model.value = value instanceof CalendarDate ? value.toString() : value ? value.toString() : "";

        if (props.live) {
            validate();
        }
    },
});

const minValue = computed(() => toDateValue(props.minDate));
const maxValue = computed(() => toDateValue(props.maxDate));

// The wire carries scalars and ISO strings; the vendored calendar wants a DateValue placeholder, a
// predicate and a Sunday-based index, so the derivation lives in one composable shared by both
// pickers.
const tuners = useOrielCalendarTuners(props);
// Controlled only so closeOnDateSelection() can act; nothing else writes this, so a picker without
// the flag opens and closes as the vendored popover decides.
const calendarOpen = ref(false);

// Bound beside v-model, so the value still writes through the existing setter and this only
// decides whether the panel stays up.
function onCalendarPicked(): void {
    if (tuners.closeOnSelect.value) {
        calendarOpen.value = false;
    }
}

function onNative(value: string | number): void {
    model.value = String(value);
}

const triggerLabel = computed(() => {
    const stored = model.value ?? "";
    const value = toDateValue(stored);

    // A stored value the control cannot parse falls back to the placeholder and writes nothing
    // back: `model` is untouched and the native input is bound one way, so a value this renderer
    // cannot show still submits as it arrived.
    if (value === undefined) {
        return props.placeholder ?? "";
    }

    return (
        displayLabel(stored, "", props.displayFormat, tuners.locale.value) ??
        new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" }).format(value.toDate("UTC"))
    );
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
        :control-id="id"
        :autofocus="autofocus"
        :label-for="!useCalendar"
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
                <!--
                  Component-scoped color-scheme: the native picker chrome follows the app's theme
                  with no host CSS. scheme-light and scheme-dark are static Tailwind utilities, so
                  the tokens survive the dist scan.
                -->
                <!--
                  Bound one way, like both sibling pickers: a native date input sanitizes an
                  unparseable value to the empty string, so a two-way binding would let displaying
                  such a value erase it. Writes travel back only through the handler, on a real
                  edit.
                -->
                <Input
                    v-if="!useCalendar"
                    :id="id"
                    :model-value="model ?? ''"
                    type="date"
                    class="scheme-light dark:scheme-dark"
                    :min="minDate"
                    :max="maxDate"
                    :disabled="disabled"
                    :aria-required="required || undefined"
                    :aria-invalid="error ? true : undefined"
                    :aria-describedby="describedBy"
                    v-bind="extraInputAttributes"
                    @update:model-value="onNative"
                    @blur="blurred()"
                />

                <!--
                  The trigger's accessible name is the field label, via aria-label, never the
                  placeholder or the value. aria-label rather than aria-labelledby: reka names the
                  calendar dialog through aria-labelledby pointing at the trigger, and accname
                  reads a referenced element's aria-label without recursing into its
                  aria-labelledby, so only this names both.
                -->
                <Popover v-else v-model:open="calendarOpen">
                    <PopoverTrigger as-child>
                        <Button
                            variant="outline"
                            :disabled="disabled"
                            class="w-full justify-start font-normal"
                            :class="{ 'text-muted-foreground': !model }"
                            :aria-label="label"
                            :aria-required="required || undefined"
                            :aria-invalid="error ? true : undefined"
                            :aria-describedby="describedBy"
                            v-bind="extraTriggerAttributes"
                            type="button"
                        >
                            <!--
                              An always-present decorative icon, so an empty trigger does not
                              render as a blank outline button. v5 shows none, but its trigger
                              reads as an empty text input, which Oriel's outline button does not.
                            -->
                            <CalendarIcon aria-hidden="true" class="size-4 shrink-0 text-muted-foreground" />
                            {{ triggerLabel }}
                        </Button>
                    </PopoverTrigger>
                    <PopoverContent class="w-auto p-0">
                        <Calendar v-model="calendarValue" :layout="captionLayout" :min-value="minValue" :max-value="maxValue" :default-placeholder="tuners.defaultPlaceholder.value" :is-date-disabled="tuners.isDateDisabled.value" :week-starts-on="tuners.weekStartsOn.value as never" :locale="tuners.locale.value" @update:model-value="onCalendarPicked" />
                    </PopoverContent>
                </Popover>
            </OrielAffixes>
        </template>
    </OrielFieldFrame>
</template>
