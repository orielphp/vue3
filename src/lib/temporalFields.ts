import { type DateValue, parseDate } from "@internationalized/date";

/**
 * The STORAGE half of the ADR-0049 temporal fields, shared by OrielTimePicker
 * and OrielDateTimePicker (and by the internal OrielTimeFields they both
 * render). The display half lives in `temporalDisplay.ts`, and keeping the two
 * apart is the whole point of ADR-0066: what a field STORES and what it SHOWS
 * are different contracts that had been quietly conflated.
 *
 * Three things live here because both fields need them identically: the native
 * input's `step` attribute, the storage shape a field resolves off the wire, and
 * the normalisation of a control's output into that shape.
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

/**
 * The shape of the string a field stores, decomposed from the PHP format on the
 * wire. Two bits is all the bounded vocabulary of ADR-0066 can express, which is
 * why this is a shape rather than a format string: nothing here has to format or
 * parse a general PHP date token.
 */
export interface StorageShape {
    /** Whether the stored string carries a seconds component. */
    seconds: boolean;
    /** What joins the date and time halves. Irrelevant to a time-only field. */
    separator: " " | "T";
}

/** `\T` as it appears inside a wire format string: the PHP escape for a literal T. */
const ESCAPED_T = "\\T";

/**
 * The storage shape a field resolves, from the optional `format` prop and the
 * `seconds` flag.
 *
 * An ABSENT format is the common case and is not a missing value: core omits the
 * prop whenever the format equals its own derivation (ADR-0002 canonical form),
 * so the derivation is reproduced here — v5's, which is space-separated and
 * takes its precision from `seconds` (`DateTimePicker::getFormat()`, monorepo
 * filamentphp/filament at v5.7.6 `e220b31`). The pair is pinned against core's
 * own serialization by the fixtures, so the two derivations cannot drift.
 *
 * When a format IS present it is authoritative for BOTH bits, which is what
 * carries the one legal disagreement core permits: `seconds(false)` beside
 * `format('H:i:s')` hides the seconds input while still storing `:00`.
 */
export function storageShape(format: string | undefined, seconds: boolean): StorageShape {
    if (format === undefined) {
        return { seconds, separator: " " };
    }

    return { seconds: format.endsWith(":s"), separator: format.includes(ESCAPED_T) ? "T" : " " };
}

/**
 * Where the date half ends, tolerant of BOTH separators.
 *
 * Reading has to be tolerant where writing is exact: a native `datetime-local`
 * hands its value back `T`-separated whatever it was given (measured, not
 * assumed — a `value` attribute of `2026-08-14 10:00:00` reads back as
 * `2026-08-14T10:00`), and a stored value may legitimately use either.
 */
function separatorIndex(value: string): number {
    const t = value.indexOf("T");

    return t === -1 ? value.indexOf(" ") : t;
}

/**
 * A stored `YYYY-MM-DD` string as a calendar value, or undefined when it is
 * absent or unparseable.
 *
 * Both pickers wrapped `parseDate` in this same try/catch, one accepting
 * `string | undefined` and one `string`; the wider signature serves both. The
 * catch is the point: a reader's stored value can be anything the column holds,
 * and a throw here would take the whole field's render with it.
 */
export function toDateValue(value: string | undefined): DateValue | undefined {
    if (value === undefined || value === "") {
        return undefined;
    }

    try {
        return parseDate(value);
    } catch {
        return undefined;
    }
}

/** The date half of a stored date-time string, or "" when it carries none. */
export function datePartOf(value: string): string {
    const separator = separatorIndex(value);

    return separator === -1 ? value : value.slice(0, separator);
}

/** The time half of a stored date-time string, or "" when it carries none. */
export function timePartOf(value: string): string {
    const separator = separatorIndex(value);

    return separator === -1 ? "" : value.slice(separator + 1);
}

/**
 * A time normalised to the stored precision. An absent unit reads as zero, so a
 * reader who fills only the hour still stores a valid time, and a field storing
 * seconds it does not show always stores `:00` rather than whatever a previous
 * value happened to carry.
 */
function normaliseTime(time: string, seconds: boolean): string {
    const parts = time.split(":");
    const unit = (index: number): string => (parts[index] ?? "").padStart(2, "0").slice(-2) || "00";

    const composed = `${unit(0)}:${unit(1)}`;

    return seconds ? `${composed}:${unit(2)}` : composed;
}

/**
 * Normalises a control's value into the field's storage shape.
 *
 * The empty string passes through: it is "no value", not a time. Anything else
 * is split tolerantly and rejoined exactly, which is what absorbs the two things
 * a native control does to its own value — it always reports the `T` separator,
 * and it drops the seconds component whenever that component is `:00`.
 */
export function toStorage(value: string, shape: StorageShape): string {
    if (value === "") {
        return "";
    }

    const separator = separatorIndex(value);

    if (separator === -1) {
        return normaliseTime(value, shape.seconds);
    }

    return `${value.slice(0, separator)}${shape.separator}${normaliseTime(value.slice(separator + 1), shape.seconds)}`;
}

/** Joins a date and a time into the field's storage shape. */
export function composeStorage(date: string, time: string, shape: StorageShape): string {
    if (date === "") {
        return "";
    }

    return `${date}${shape.separator}${normaliseTime(time, shape.seconds)}`;
}

/**
 * A stored date-time rendered as the native `datetime-local` control's own value
 * format, which the HTML5 microsyntax fixes at `T`-separated.
 *
 * This is a one-way projection for the input's `value` only. Writes travel the
 * other way through `toStorage()`, so a stored string the control cannot show is
 * never rewritten by the act of showing it (ADR-0066 D3).
 */
export function toNativeDateTime(value: string): string {
    const separator = separatorIndex(value);

    return separator === -1 ? value : `${value.slice(0, separator)}T${value.slice(separator + 1)}`;
}

/** The three units of a stored time string, each undefined when the value carries no time. */
export interface TimeParts {
    hour: number | undefined;
    minute: number | undefined;
    second: number | undefined;
}

const EMPTY_PARTS: TimeParts = { hour: undefined, minute: undefined, second: undefined };

/** Reads the units out of a stored time string (a date-time string is split first). */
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
 * Composes a stored time string from the units.
 *
 * `storeSeconds` is deliberately NOT the same flag as the one that decides
 * whether a seconds INPUT renders. Core permits a field to hide the unit and
 * still store it (`seconds(false)->format('H:i:s')`, what a MySQL `TIME` column
 * wants), so a control that shows two boxes may still owe three components.
 */
export function composeTime(parts: TimeParts, storeSeconds: boolean): string {
    const composed = `${pad(parts.hour ?? 0)}:${pad(parts.minute ?? 0)}`;

    return storeSeconds ? `${composed}:${pad(parts.second ?? 0)}` : composed;
}
