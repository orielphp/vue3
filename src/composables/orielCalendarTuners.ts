import type { DateValue } from "reka-ui";
import { computed, type ComputedRef } from "vue";
import { toDateValue } from "@/lib/temporalFields";

/**
 * The wire shape of the calendar tuners, shared by both pickers since both mount the same vendored
 * calendar. The server sends plain scalars and ISO strings; everything else the vendored component
 * wants is derived here.
 */
export interface OrielCalendarTunerProps {
    closeOnDateSelection?: boolean;
    defaultFocusedDate?: string;
    disabledDates?: string[];
    firstDayOfWeek?: number | null;
    locale?: string;
}

/** What a picker binds onto `<Calendar>`, plus the one flag it reads itself. */
export interface OrielCalendarTuners {
    /** reka's `defaultPlaceholder`: the month an empty calendar opens on. */
    defaultPlaceholder: ComputedRef<DateValue | undefined>;
    /** reka's `isDateDisabled`, which is a predicate rather than a list. */
    isDateDisabled: ComputedRef<((date: DateValue) => boolean) | undefined>;
    /** reka's `weekStartsOn`, counting from Sunday where v5 counts to it. */
    weekStartsOn: ComputedRef<number | undefined>;
    locale: ComputedRef<string | undefined>;
    closeOnSelect: ComputedRef<boolean>;
}

export function useOrielCalendarTuners(props: OrielCalendarTunerProps): OrielCalendarTuners {
    return {
        defaultPlaceholder: computed(() => toDateValue(props.defaultFocusedDate)),

        isDateDisabled: computed(() => {
            const dates = props.disabledDates;

            if (dates === undefined || dates.length === 0) {
                return undefined;
            }

            // Compared as strings: a DateValue has no value equality, so `===` on two parses of
            // one day is false. An unparseable entry is dropped rather than throwing, as
            // toDateValue() tolerates a stored value.
            const blocked = new Set(dates.filter((date) => toDateValue(date) !== undefined));

            return (date: DateValue): boolean => blocked.has(date.toString());
        }),

        // v5 numbers 1 (Monday) through 7 (Sunday); reka numbers 0 (Sunday) through 6 (Saturday).
        // The modulo maps 7 and 0 onto Sunday and leaves the rest. reka currently tolerates v5's
        // out-of-range 7, but it declares `WeekStartsOn = 0|1|2|3|4|5|6`, so normalising keeps
        // this on its contract rather than its internals.
        weekStartsOn: computed(() =>
            props.firstDayOfWeek === undefined || props.firstDayOfWeek === null ? undefined : props.firstDayOfWeek % 7,
        ),

        // Absent, the reader's browser locale: the vendored calendar otherwise falls back to 'en'.
        locale: computed(() => props.locale ?? (typeof navigator === "undefined" ? undefined : navigator.language)),
        closeOnSelect: computed(() => props.closeOnDateSelection === true),
    };
}
