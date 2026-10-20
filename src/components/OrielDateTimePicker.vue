<script setup lang="ts">
import { CalendarIcon } from "@lucide/vue";
import type { DateValue } from "reka-ui";
import { computed, ref, useId } from "vue";
import type { OrielAffixProps, OrielFieldProps } from "@/lib/fieldProps";
import type { OrielNode } from "@/protocol";
import OrielAffixes from "@/components/fields/OrielAffixes.vue";
import OrielFieldFrame from "@/components/fields/OrielFieldFrame.vue";
import { Button } from "@/components/ui/button";
import { Calendar, type LayoutTypes } from "@/components/ui/calendar";
import OrielTimeFields from "@/components/fields/OrielTimeFields.vue";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useOrielField } from "@/composables/orielForm";
import { useOrielCalendarTuners } from "@/composables/orielCalendarTuners";
import { displayLabel } from "@/lib/temporalDisplay";
import { composeStorage, datePartOf, nativeTimeStep, storageShape, timePartOf, toDateValue, toNativeDateTime, toStorage } from "@/lib/temporalFields";

// The stored value is a local datetime string with no timezone: `Y-m-d H:i:s` by default (v5's
// separator, Carbon's toDateTimeString(), a MySQL DATETIME literal), shortened by seconds(false),
// switchable to the `T` form through format().
//
// Reading is tolerant and writing exact, because the native control always reports the `T`
// separator and drops `:00` seconds, so every write is normalised back into the declared shape
// through toStorage().
//
// native and seconds both default to true: the wire emits only false. Vue coerces an absent
// boolean prop to false, so a `?? true` fallback would misread it; withDefaults restores the true
// default.
defineOptions({ orielReceivesNode: true });

const props = withDefaults(
    defineProps<OrielFieldProps & OrielAffixProps & {
        placeholder?: string;
        default?: string;
        native?: boolean;
        minDate?: string;
        maxDate?: string;
        // Read on the vendored trigger only; a native input's display belongs to the browser, as
        // in v5.
        displayFormat?: string;
        // The declared storage format, absent whenever it equals what this component derives from
        // `seconds`.
        format?: string;
        captionLayout?: LayoutTypes;
        // The calendar tuners, all inert on the native input for v5's reason: the browser owns
        // that picker's panel.
        closeOnDateSelection?: boolean;
        defaultFocusedDate?: string;
        disabledDates?: string[];
        firstDayOfWeek?: number | null;
        locale?: string;
        // Whether the seconds unit renders at all, mapped from v5's seconds().
        seconds?: boolean;
        hoursStep?: number;
        minutesStep?: number;
        secondsStep?: number;
        // The author's raw bag for the button that opens the calendar, drawn on the vendored
        // trigger only.
        extraTriggerAttributes?: Record<string, unknown>;
        node?: OrielNode;
    }>(),
    { native: true, seconds: true },
);

const id = useId();
const { model, error, errors, validate, blurred } = useOrielField<string>(() => props.name, props.default ?? "");

const useCalendar = computed(() => props.native === false);

// The shape every write is composed into. `seconds` decides whether the seconds input renders; the
// shape decides whether the stored string carries seconds, and core lets the two differ in one
// direction only.
const shape = computed(() => storageShape(props.format, props.seconds));

// A field's value is undefined until the form seeds it (and stays so for a name the form lacks),
// so every read goes through this.
const wireValue = computed(() => model.value ?? "");

// The native step attribute is in seconds and makes the browser paint or hide its seconds spinner,
// so the flag reaches the native control through it.
const step = computed(() =>
    nativeTimeStep({
        seconds: props.seconds,
        hoursStep: props.hoursStep,
        minutesStep: props.minutesStep,
        secondsStep: props.secondsStep,
    }),
);

// minDate and maxDate are wire dates (`Y-m-d`). A datetime-local input rejects a date-only min or
// max, so each is widened to the whole day it names.
const nativeMin = computed(() => (props.minDate === undefined ? undefined : `${props.minDate}T00:00:00`));
const nativeMax = computed(() => (props.maxDate === undefined ? undefined : `${props.maxDate}T23:59:59`));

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

// A time entered before a date has nowhere to go: the wire value carries both halves or neither,
// as a native datetime-local does. Rather than discard it, the vendored control parks it here
// until a date arrives.
const pendingTime = ref("");

const timeValue = computed(() => {
    const time = timePartOf(wireValue.value);

    return time === "" ? pendingTime.value : time;
});

function writeValue(date: string, time: string): void {
    model.value = composeStorage(date, time === "" ? "00:00:00" : time, shape.value);
}

const calendarValue = computed<DateValue | undefined>({
    get: () => toDateValue(datePartOf(wireValue.value)),
    set: (value) => {
        if (value === undefined) {
            // Keep the chosen time, so clearing the date does not discard it too.
            pendingTime.value = timeValue.value;
            model.value = "";

            return;
        }

        writeValue(value.toString(), timeValue.value);

        if (props.live) {
            validate();
        }
    },
});

function onTime(value: string): void {
    const date = datePartOf(wireValue.value);

    if (date === "") {
        pendingTime.value = value;

        return;
    }

    writeValue(date, value);

    if (props.live) {
        validate();
    }
}

function onNative(value: string | number): void {
    model.value = toStorage(String(value), shape.value);
}

// One way, for the native input's `value` only, fixed at `T`-separated by the HTML microsyntax.
// Rendering writes nothing back, so a value this control cannot show still submits as it arrived.
const nativeValue = computed(() => toNativeDateTime(wireValue.value));

const triggerLabel = computed(() => {
    const datePart = datePartOf(wireValue.value);
    const date = toDateValue(datePart);

    if (date === undefined) {
        return props.placeholder ?? "";
    }

    const time = timeValue.value === "" ? "00:00:00" : timeValue.value;

    const declared = displayLabel(datePart, time, props.displayFormat, tuners.locale.value);

    if (declared !== undefined) {
        return declared;
    }

    const shown = props.seconds ? time : time.slice(0, 5);

    return `${new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" }).format(date.toDate("UTC"))} ${shown}`;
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
        :label-for="!useCalendar"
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
                <!--
                  Component-scoped color-scheme: the native picker chrome follows the app's theme
                  with no host CSS.
                -->
                <Input
                    v-if="!useCalendar"
                    :id="id"
                    :model-value="nativeValue"
                    type="datetime-local"
                    class="scheme-light dark:scheme-dark"
                    :min="nativeMin"
                    :max="nativeMax"
                    :step="step"
                    :disabled="disabled"
                    :aria-required="required || undefined"
                    :aria-invalid="error ? true : undefined"
                    :aria-describedby="describedBy"
                    v-bind="extraInputAttributes"
                    @update:model-value="onNative"
                    @blur="blurred()"
                />

                <!--
                  The trigger's accessible name is the field label via aria-label, never the
                  placeholder or the value; aria-label rather than aria-labelledby because reka
                  names the popover through aria-labelledby pointing here (see OrielDatePicker).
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
                            <CalendarIcon aria-hidden="true" class="size-4 shrink-0 text-muted-foreground" />
                            {{ triggerLabel }}
                        </Button>
                    </PopoverTrigger>
                    <PopoverContent class="w-auto p-0">
                        <Calendar v-model="calendarValue" :layout="captionLayout" :min-value="minValue" :max-value="maxValue" :default-placeholder="tuners.defaultPlaceholder.value" :is-date-disabled="tuners.isDateDisabled.value" :week-starts-on="tuners.weekStartsOn.value as never" :locale="tuners.locale.value" @update:model-value="onCalendarPicked" />
                        <!-- The time half sits under the calendar inside the same panel,
                             so one popover holds the whole value. -->
                        <div class="border-t p-3">
                            <OrielTimeFields
                                :model-value="timeValue"
                                :seconds="seconds"
                                :store-seconds="shape.seconds"
                                :hours-step="hoursStep"
                                :minutes-step="minutesStep"
                                :seconds-step="secondsStep"
                                :disabled="disabled"
                                :field-label="label"
                                :invalid="error ? true : undefined"
                                @update:model-value="onTime"
                            />
                        </div>
                    </PopoverContent>
                </Popover>
            </OrielAffixes>
        </template>
    </OrielFieldFrame>
</template>
