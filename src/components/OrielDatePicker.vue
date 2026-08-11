<script setup lang="ts">
import { CalendarDate, parseDate } from "@internationalized/date";
import { CalendarIcon } from "@lucide/vue";
import type { DateValue } from "reka-ui";
import { computed, useId } from "vue";
import OrielAffixes from "@/components/fields/OrielAffixes.vue";
import { Button } from "@/components/ui/button";
import { Calendar, type LayoutTypes } from "@/components/ui/calendar";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useOrielField } from "@/composables/orielForm";

// The wire value is always an ISO Y-m-d string (ADR-0027 D4). The native input
// is the default; native === false elects the vendored calendar. displayFormat
// is carried for the calendar; v1 renders a locale medium date there, and the
// native input's display is browser owned (a recorded divergence).
// native defaults to true: the wire omits it at its true default and emits
// false only for the calendar. Vue coerces an absent boolean prop to false, so
// withDefaults restores the native-input default when the flag is absent.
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
        displayFormat?: string;
        // The vendored calendar's caption layout (ADR-0027 date amendment): opts
        // the month and year into dropdowns. Absent renders the plain prev/next
        // heading. Inert on the native input.
        captionLayout?: LayoutTypes;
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
    { native: true },
);

const id = useId();
const { model, error, validate } = useOrielField<string>(() => props.name, props.default ?? "");
const errors = computed(() => (error.value ? [error.value] : undefined));

const useCalendar = computed(() => props.native === false);

function toDateValue(value: string | undefined): DateValue | undefined {
    if (value === undefined || value === "") {
        return undefined;
    }

    try {
        return parseDate(value);
    } catch {
        return undefined;
    }
}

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

const triggerLabel = computed(() => {
    const value = toDateValue(model.value);

    if (value === undefined) {
        return props.placeholder ?? "";
    }

    return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" }).format(value.toDate("UTC"));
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
                 since color-scheme is scoped to the element it is set on.
                 scheme-light/scheme-dark are static Tailwind v4 utilities, so the
                 literal tokens survive the dist scan. -->
            <Input
                v-if="!useCalendar"
                :id="id"
                v-model="model"
                type="date"
                class="scheme-light dark:scheme-dark"
                :min="minDate"
                :max="maxDate"
                :disabled="disabled"
                :aria-required="required || undefined"
                :aria-invalid="error ? true : undefined"
                @blur="live && validate()"
            />

            <!-- The trigger's accessible name is the FIELD LABEL via a computed
                 aria-label, never the placeholder (visual-only) or the value.
                 aria-label rather than aria-labelledby: reka names the calendar
                 dialog through aria-labelledby -> the trigger element, and accname
                 computation of a referenced element reads its aria-label but does
                 not recurse into its own aria-labelledby, so only this form names
                 both the trigger and the dialog (the empty-trigger axe failure). -->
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
                        <!-- Always-present decorative icon (D1, ADR-0027 date
                             amendment): a placeholder-less empty trigger would
                             otherwise render as a blank outline button. An Oriel
                             extension: Filament v5 shows no default icon, but its
                             JS trigger reads as an empty text input, a composition
                             Oriel's outline button does not share. -->
                        <CalendarIcon aria-hidden="true" class="size-4 shrink-0 text-muted-foreground" />
                        {{ triggerLabel }}
                    </Button>
                </PopoverTrigger>
                <PopoverContent class="w-auto p-0">
                    <Calendar v-model="calendarValue" :layout="captionLayout" :min-value="minValue" :max-value="maxValue" />
                </PopoverContent>
            </Popover>
        </OrielAffixes>

        <FieldDescription v-if="helperText">{{ helperText }}</FieldDescription>
        <FieldError :errors="errors" />
    </Field>
</template>
