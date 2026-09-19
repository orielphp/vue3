import type { DateValue } from "reka-ui";
import { computed, type ComputedRef } from "vue";
import { toDateValue } from "@/lib/temporalFields";

/**
 * The wire shape of the calendar tuners (ADR-0088), shared by both pickers
 * because both mount the same vendored calendar. The server sends plain
 * scalars and a list of ISO strings; everything the vendored component wants
 * that is not one of those is derived here.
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
    /** reka's `weekStartsOn`, which counts from Sunday where v5 counts to it. */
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

            // Compared as strings rather than as DateValues: a DateValue has no
            // value equality, so `===` on two parses of the same day is false.
            // An unparseable entry is dropped rather than throwing, which is the
            // same tolerance toDateValue() already extends to a stored value.
            const blocked = new Set(dates.filter((date) => toDateValue(date) !== undefined));

            return (date: DateValue): boolean => blocked.has(date.toString());
        }),

        // v5 numbers 1 (Monday) through 7 (Sunday); reka numbers 0 (Sunday)
        // through 6 (Saturday). The modulo maps 7 and 0 onto Sunday and leaves
        // Monday through Saturday where they are.
        //
        // IT CHANGES NOTHING YOU CAN SEE TODAY, and that is measured rather
        // than assumed: mounted at reka-ui 2.10.1, weekStartsOn 7 and 0 both
        // render ["S","M","T","W","T","F","S"] while 1 renders
        // ["M","T","W","T","F","S","S"]. So reka already tolerates v5's
        // out-of-range 7. This is kept anyway because reka DECLARES
        // `WeekStartsOn = 0|1|2|3|4|5|6`, and passing a value outside a
        // library's own type union leaves the behaviour resting on internals
        // rather than on a contract — a clamp or a throw in a later version
        // would be a silent regression in the one weekday v5 authors reach for
        // by name. Normalising costs one operator; the served proof that would
        // catch it costs a version bump nobody schedules.
        weekStartsOn: computed(() =>
            props.firstDayOfWeek === undefined || props.firstDayOfWeek === null ? undefined : props.firstDayOfWeek % 7,
        ),

        locale: computed(() => props.locale),
        closeOnSelect: computed(() => props.closeOnDateSelection === true),
    };
}
