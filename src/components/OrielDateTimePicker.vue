<script setup lang="ts">
import { parseDate } from "@internationalized/date";
import { CalendarIcon } from "@lucide/vue";
import type { DateValue } from "reka-ui";
import { computed, ref, useId } from "vue";
import OrielAffixes from "@/components/fields/OrielAffixes.vue";
import { Button } from "@/components/ui/button";
import { Calendar, type LayoutTypes } from "@/components/ui/calendar";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import OrielTimeFields from "@/components/fields/OrielTimeFields.vue";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useOrielField } from "@/composables/orielForm";
import { datePartOf, nativeTimeStep, timePartOf, toWireTime } from "@/lib/temporalFields";

// The wire value is always an ISO local datetime string, `Y-m-d\TH:i:s` with no
// timezone (ADR-0049, riding ADR-0027 D4), whichever control renders. That is
// also the native `datetime-local` input's own value format, with one wrinkle
// the native control forces: it drops the seconds component from its value
// whenever the seconds spinner is hidden, so every write is normalised back to
// the wire shape through toWireTime().
//
// native and seconds BOTH default to true: the wire omits each at its true
// default and emits false only for the vendored calendar / the hidden seconds.
// Vue coerces an ABSENT boolean prop to false rather than undefined, so a `??
// true` fallback would read an absent flag as false; withDefaults is what makes
// an absent flag read TRUE (the DatePicker's own precedent).
const props = withDefaults(
    defineProps<{
        name?: string;
        label?: string;
        placeholder?: string;
        helperText?: string;
        default?: string;
        native?: boolean;
        minDate?: string;
        maxDate?: string;
        // Carried for parity with the DatePicker and inert for the same reason:
        // the vendored trigger renders a locale medium date beside a 24-hour
        // time, and the native input's display is browser owned (ADR-0027 D4).
        displayFormat?: string;
        captionLayout?: LayoutTypes;
        // Whether the seconds unit renders at all, mapped from v5's seconds().
        seconds?: boolean;
        hoursStep?: number;
        minutesStep?: number;
        secondsStep?: number;
        disabled?: boolean;
        required?: boolean;
        live?: boolean;
        hiddenLabel?: boolean;
        prefix?: string;
        suffix?: string;
        prefixIcon?: string;
        suffixIcon?: string;
        prefixIconColor?: string;
        suffixIconColor?: string;
    }>(),
    { native: true, seconds: true },
);

const id = useId();
const { model, error, validate } = useOrielField<string>(() => props.name, props.default ?? "");
const errors = computed(() => (error.value ? [error.value] : undefined));

const useCalendar = computed(() => props.native === false);

// A field's value is undefined until the enclosing form has seeded it (and stays
// undefined for a name the form does not carry), so every read goes through this
// rather than through model.value directly.
const wireValue = computed(() => model.value ?? "");

// The native step attribute is in seconds and is what makes the browser paint
// (or hide) its own seconds spinner, so the seconds flag reaches the native
// control through it rather than through any markup of ours.
const step = computed(() =>
    nativeTimeStep({
        seconds: props.seconds,
        hoursStep: props.hoursStep,
        minutesStep: props.minutesStep,
        secondsStep: props.secondsStep,
    }),
);

// minDate/maxDate are wire DATES (`Y-m-d`, ADR-0027 D4's shape, shared with the
// DatePicker). A datetime-local input rejects a date-only min/max outright, so
// each bound is widened to the whole day it names: the earliest instant of
// minDate, the latest of maxDate.
const nativeMin = computed(() => (props.minDate === undefined ? undefined : `${props.minDate}T00:00:00`));
const nativeMax = computed(() => (props.maxDate === undefined ? undefined : `${props.maxDate}T23:59:59`));

function toDateValue(value: string): DateValue | undefined {
    if (value === "") {
        return undefined;
    }

    try {
        return parseDate(value);
    } catch {
        return undefined;
    }
}

const minValue = computed(() => (props.minDate === undefined ? undefined : toDateValue(props.minDate)));
const maxValue = computed(() => (props.maxDate === undefined ? undefined : toDateValue(props.maxDate)));

// A time entered before a date has nowhere to go: the wire value carries both
// halves or neither, exactly as a native datetime-local input produces no value
// until both are filled. Rather than discard the reader's typing, the vendored
// control parks it here until a date arrives, and hands it back when one does.
const pendingTime = ref("");

const timeValue = computed(() => {
    const time = timePartOf(wireValue.value);

    return time === "" ? pendingTime.value : time;
});

function writeValue(date: string, time: string): void {
    model.value = date === "" ? "" : `${date}T${time === "" ? "00:00:00" : time}`;
}

const calendarValue = computed<DateValue | undefined>({
    get: () => toDateValue(datePartOf(wireValue.value)),
    set: (value) => {
        if (value === undefined) {
            // Keep the time the reader already chose, so clearing the date does
            // not silently discard it too.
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
    model.value = toWireTime(String(value));
}

const triggerLabel = computed(() => {
    const date = toDateValue(datePartOf(wireValue.value));

    if (date === undefined) {
        return props.placeholder ?? "";
    }

    const time = timeValue.value === "" ? "00:00:00" : timeValue.value;
    const shown = props.seconds ? time : time.slice(0, 5);

    return `${new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" }).format(date.toDate("UTC"))} ${shown}`;
});
</script>

<template>
    <Field :data-invalid="error ? true : undefined">
        <FieldLabel :for="useCalendar ? undefined : id" :class="hiddenLabel ? 'sr-only' : undefined">
            {{ label }}<span v-if="required" aria-hidden="true" class="text-destructive"> *</span>
        </FieldLabel>

        <OrielAffixes
            :prefix="prefix"
            :suffix="suffix"
            :prefix-icon="prefixIcon"
            :suffix-icon="suffixIcon"
            :prefix-icon-color="prefixIconColor"
            :suffix-icon-color="suffixIconColor"
        >
            <!-- component-scoped color-scheme (ADR-0027 date amendment): the native
                 picker chrome follows the app's light/dark theme with no host CSS,
                 since color-scheme is scoped to the element it is set on. -->
            <Input
                v-if="!useCalendar"
                :id="id"
                :model-value="wireValue"
                type="datetime-local"
                class="scheme-light dark:scheme-dark"
                :min="nativeMin"
                :max="nativeMax"
                :step="step"
                :disabled="disabled"
                :aria-required="required || undefined"
                :aria-invalid="error ? true : undefined"
                @update:model-value="onNative"
                @blur="live && validate()"
            />

            <!-- The trigger's accessible name is the FIELD LABEL via a computed
                 aria-label, never the placeholder or the value, and aria-label rather
                 than aria-labelledby because reka names the popover through
                 aria-labelledby -> this element (see OrielDatePicker for the full
                 account of why only this form names both). -->
            <Popover v-else>
                <PopoverTrigger as-child>
                    <Button
                        type="button"
                        variant="outline"
                        :disabled="disabled"
                        class="w-full justify-start font-normal"
                        :class="{ 'text-muted-foreground': !model }"
                        :aria-label="label"
                        :aria-required="required || undefined"
                        :aria-invalid="error ? true : undefined"
                    >
                        <CalendarIcon aria-hidden="true" class="size-4 shrink-0 text-muted-foreground" />
                        {{ triggerLabel }}
                    </Button>
                </PopoverTrigger>
                <PopoverContent class="w-auto p-0">
                    <Calendar v-model="calendarValue" :layout="captionLayout" :min-value="minValue" :max-value="maxValue" />
                    <!-- The time half sits under the calendar inside the same panel,
                         so one popover holds the whole value. -->
                    <div class="border-t p-3">
                        <OrielTimeFields
                            :model-value="timeValue"
                            :seconds="seconds"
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

        <FieldDescription v-if="helperText">{{ helperText }}</FieldDescription>
        <FieldError :errors="errors" />
    </Field>
</template>
