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

// The stored value is a local datetime string with no timezone, and WHICH one is
// the ADR-0066 storage contract: `Y-m-d H:i:s` by default (v5's own separator,
// Carbon's toDateTimeString(), a MySQL DATETIME literal), shortened by
// seconds(false), and switchable to the `T`-separated form through format().
//
// Reading is tolerant where writing is exact, because the native control does two
// things to its own value: it always reports the `T` separator whatever it was
// given, and it drops the seconds component whenever that component is `:00`.
// Both are measured rather than assumed. So every write is normalised back into
// the declared shape through toStorage().
//
// native and seconds BOTH default to true: the wire omits each at its true
// default and emits false only for the vendored calendar / the hidden seconds.
// Vue coerces an ABSENT boolean prop to false rather than undefined, so a `??
// true` fallback would read an absent flag as false; withDefaults is what makes
// an absent flag read TRUE (the DatePicker's own precedent).
defineOptions({ orielReceivesNode: true });

const props = withDefaults(
    defineProps<OrielFieldProps & OrielAffixProps & {
        placeholder?: string;
        default?: string;
        native?: boolean;
        minDate?: string;
        maxDate?: string;
        // READ as of ADR-0066 D2, on the vendored trigger only; a native input's
        // display belongs to the browser, which is inert in v5 too.
        displayFormat?: string;
        // The declared storage format, absent whenever it equals the derivation
        // this component performs off `seconds` (ADR-0002 canonical form).
        format?: string;
        captionLayout?: LayoutTypes;
        // ADR-0088's calendar tuners, all five inert on the native input for the
        // reason v5's own are: the browser owns that picker's panel.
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
        node?: OrielNode;
    }>(),
    { native: true, seconds: true },
);

const id = useId();
const { model, error, errors, validate, blurred } = useOrielField<string>(() => props.name, props.default ?? "");

const useCalendar = computed(() => props.native === false);

// The shape every write is composed into. `seconds` drives whether the seconds
// INPUT renders; the shape drives whether the stored string carries a seconds
// component, and core permits the two to differ in exactly one direction.
const shape = computed(() => storageShape(props.format, props.seconds));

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

const minValue = computed(() => toDateValue(props.minDate));
const maxValue = computed(() => toDateValue(props.maxDate));

// ADR-0088. The wire carries scalars and a list of ISO strings; the vendored
// calendar wants a placeholder DateValue, a predicate and a Sunday-based index,
// so the derivation lives in one composable rather than twice in two pickers.
const tuners = useOrielCalendarTuners(props);
// Controlled only so closeOnDateSelection() has somewhere to act. A picker that
// never sets the flag still opens and closes exactly as the vendored popover
// decides, because nothing but the flag ever writes this.
const calendarOpen = ref(false);

// closeOnDateSelection(). Bound beside v-model rather than instead of it, so
// the value still writes through the existing setter and this only decides
// whether the panel stays up afterwards.
function onCalendarPicked(): void {
    if (tuners.closeOnSelect.value) {
        calendarOpen.value = false;
    }
}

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
    model.value = composeStorage(date, time === "" ? "00:00:00" : time, shape.value);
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
    model.value = toStorage(String(value), shape.value);
}

// One way, for the native input's `value` only: the HTML5 microsyntax fixes that
// at `T`-separated. Nothing is written back by rendering it, so a stored value
// this control cannot show still submits as it arrived (ADR-0066 D3).
const nativeValue = computed(() => toNativeDateTime(wireValue.value));

const triggerLabel = computed(() => {
    const datePart = datePartOf(wireValue.value);
    const date = toDateValue(datePart);

    if (date === undefined) {
        return props.placeholder ?? "";
    }

    const time = timeValue.value === "" ? "00:00:00" : timeValue.value;

    const declared = displayLabel(datePart, time, props.displayFormat);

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
                <!-- component-scoped color-scheme (ADR-0027 date amendment): the native
                     picker chrome follows the app's light/dark theme with no host CSS,
                     since color-scheme is scoped to the element it is set on. -->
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
                    @update:model-value="onNative"
                    @blur="blurred()"
                />

                <!-- The trigger's accessible name is the FIELD LABEL via a computed
                     aria-label, never the placeholder or the value, and aria-label rather
                     than aria-labelledby because reka names the popover through
                     aria-labelledby -> this element (see OrielDatePicker for the full
                     account of why only this form names both). -->
                <Popover v-else v-model:open="calendarOpen">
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
                            :aria-describedby="describedBy"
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
