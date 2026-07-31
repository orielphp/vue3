/**
 * The time half of the ADR-0049 temporal fields, shared by OrielTimePicker and
 * OrielDateTimePicker (and by the internal OrielTimeFields they both render).
 *
 * Two things live here because both fields need them identically: the native
 * input's `step` attribute, derived from the wire's step tuners, and the wire
 * value's seconds normalisation.
 */

/** The wire's time tuners. Absent values read as their v5 defaults (seconds shown, a 1-unit step). */
export interface TimeTuners {
    seconds: boolean;
    hoursStep?: number;
    minutesStep?: number;
    secondsStep?: number;
}

/**
 * The native `<input type="time">` / `<input type="datetime-local">` `step`
 * attribute, in SECONDS, or undefined when no step is set (the browser default
 * of 60, which is also what hides the native seconds spinner).
 *
 * This mirrors Filament v5's own `DateTimePicker::getStep()`, re-read at v5.7.5
 * rather than inherited: the largest configured unit wins, expressed in seconds,
 * and only an all-default field falls through to the seconds rule. That last
 * rule is the one that matters and is easy to get wrong: with every step at its
 * default, `step="1"` is what makes the browser paint a seconds spinner at all,
 * and omitting the attribute is what hides it. v5's own `step()` escape hatch
 * has no Oriel equivalent (no wire prop sets it), so it has no branch here.
 */
export function nativeTimeStep(tuners: TimeTuners): number | undefined {
    const secondsStep = tuners.secondsStep ?? 1;
    const minutesStep = tuners.minutesStep ?? 1;
    const hoursStep = tuners.hoursStep ?? 1;

    if (secondsStep > 1) {
        return secondsStep;
    }

    if (minutesStep > 1) {
        return minutesStep * 60;
    }

    if (hoursStep > 1) {
        return hoursStep * 3600;
    }

    if (!tuners.seconds) {
        return undefined;
    }

    return 1;
}

function padSeconds(time: string): string {
    // A native time or datetime-local input drops the seconds component from its
    // own value whenever the seconds spinner is not shown ("10:30", not
    // "10:30:00"), so the value the browser hands back is one component short of
    // the wire shape both PHP fields promise.
    return time.split(":").length === 2 ? `${time}:00` : time;
}

/**
 * Normalises a control's value to the wire shape: `H:i:s` for a time field and
 * `Y-m-d\TH:i:s` for a date-time field, both without a timezone.
 *
 * The empty string passes through: it is the wire's "no value", not a time.
 */
export function toWireTime(value: string): string {
    if (value === "") {
        return "";
    }

    const separator = value.indexOf("T");

    if (separator === -1) {
        return padSeconds(value);
    }

    return `${value.slice(0, separator)}T${padSeconds(value.slice(separator + 1))}`;
}

/** The three units of a wire `H:i:s` string, each undefined when the value carries no time. */
export interface TimeParts {
    hour: number | undefined;
    minute: number | undefined;
    second: number | undefined;
}

const EMPTY_PARTS: TimeParts = { hour: undefined, minute: undefined, second: undefined };

/** Reads the units out of a wire `H:i:s` string (a `Y-m-d\TH:i:s` string is split first). */
export function splitTime(value: string | undefined): TimeParts {
    if (value === undefined || value === "") {
        return EMPTY_PARTS;
    }

    const parts = value.split(":");
    const unit = (index: number): number | undefined => {
        const raw = parts[index];

        if (raw === undefined || raw === "") {
            return undefined;
        }

        const parsed = Number.parseInt(raw, 10);

        return Number.isFinite(parsed) ? parsed : undefined;
    };

    return { hour: unit(0), minute: unit(1), second: unit(2) };
}

function pad(value: number): string {
    return String(Math.trunc(value)).padStart(2, "0");
}

/**
 * Composes a wire `H:i:s` string from the units. An absent unit reads as zero,
 * so a reader who fills only the hour still submits a valid time, and a field
 * that hides its seconds always submits `:00` rather than whatever a previous
 * value happened to carry.
 */
export function composeTime(parts: TimeParts, seconds: boolean): string {
    return [
        pad(parts.hour ?? 0),
        pad(parts.minute ?? 0),
        pad(seconds ? (parts.second ?? 0) : 0),
    ].join(":");
}

/** The date half of a wire `Y-m-d\TH:i:s` string, or "" when it carries none. */
export function datePartOf(value: string): string {
    const separator = value.indexOf("T");

    if (separator === -1) {
        return value;
    }

    return value.slice(0, separator);
}

/** The time half of a wire `Y-m-d\TH:i:s` string, or "" when it carries none. */
export function timePartOf(value: string): string {
    const separator = value.indexOf("T");

    if (separator === -1) {
        return "";
    }

    return value.slice(separator + 1);
}
