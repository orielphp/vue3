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

// The stored value is always an ISO Y-m-d string (ADR-0027 D4). A date-only field
// has exactly one legal storage shape, which is why ADR-0066 gave this field no
// format() while giving one to its two siblings.
//
// displayFormat IS READ HERE as of ADR-0066 D2. It had been declared and read by
// nothing since ADR-0027 while the docs and the parity row both described it
// working, so an author's format was silently dropped. It applies to the vendored
// calendar's trigger only; a native input's display belongs to the browser and
// its locale, which is inert in v5 for the same reason.
// native defaults to true: the wire omits it at its true default and emits
// false only for the calendar. Vue coerces an absent boolean prop to false, so
// withDefaults restores the native-input default when the flag is absent.
defineOptions({ orielReceivesNode: true });

const props = withDefaults(
    defineProps<OrielFieldProps & OrielAffixProps & {
        placeholder?: string;
        default?: string;
        native?: boolean;
        minDate?: string;
        maxDate?: string;
        displayFormat?: string;
        // The vendored calendar's caption layout (ADR-0027 date amendment): opts
        // the month and year into dropdowns. Absent renders the plain prev/next
        // heading. Inert on the native input.
        captionLayout?: LayoutTypes;
        // ADR-0088's calendar tuners, all five inert on the native input for the
        // reason v5's own are: the browser owns that picker's panel.
        closeOnDateSelection?: boolean;
        defaultFocusedDate?: string;
        disabledDates?: string[];
        firstDayOfWeek?: number | null;
        locale?: string;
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

function onNative(value: string | number): void {
    model.value = String(value);
}

const triggerLabel = computed(() => {
    const stored = model.value ?? "";
    const value = toDateValue(stored);

    // A stored value the control cannot parse falls back to the placeholder, and
    // crucially does NOT write anything back: `model` is untouched here and the
    // native input below is bound one-way, so a value this renderer cannot show
    // still submits exactly as it arrived (ADR-0066 D3).
    if (value === undefined) {
        return props.placeholder ?? "";
    }

    return (
        displayLabel(stored, "", props.displayFormat) ??
        new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" }).format(value.toDate("UTC"))
    );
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
                     since color-scheme is scoped to the element it is set on.
                     scheme-light/scheme-dark are static Tailwind v4 utilities, so the
                     literal tokens survive the dist scan. -->
                <!-- Bound ONE WAY, like both sibling pickers. A native date input
                     sanitizes a value it cannot parse to the empty string (measured),
                     so a two-way binding would let the act of DISPLAYING an
                     unparseable stored value be what erases it. Writes travel back
                     only through the explicit handler, on a real edit (ADR-0066 D3). -->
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
                    @update:model-value="onNative"
                    @blur="blurred()"
                />

                <!-- The trigger's accessible name is the FIELD LABEL via a computed
                     aria-label, never the placeholder (visual-only) or the value.
                     aria-label rather than aria-labelledby: reka names the calendar
                     dialog through aria-labelledby -> the trigger element, and accname
                     computation of a referenced element reads its aria-label but does
                     not recurse into its own aria-labelledby, so only this form names
                     both the trigger and the dialog (the empty-trigger axe failure). -->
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
                        <Calendar v-model="calendarValue" :layout="captionLayout" :min-value="minValue" :max-value="maxValue" :default-placeholder="tuners.defaultPlaceholder.value" :is-date-disabled="tuners.isDateDisabled.value" :week-starts-on="tuners.weekStartsOn.value as never" :locale="tuners.locale.value" @update:model-value="onCalendarPicked" />
                    </PopoverContent>
                </Popover>
            </OrielAffixes>
        </template>
    </OrielFieldFrame>
</template>
