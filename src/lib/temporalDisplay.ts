/**
 * The DISPLAY half of the temporal fields (ADR-0066 D2): `displayFormat()`.
 *
 * Kept apart from `temporalFields.ts` on purpose. What a field STORES and what it
 * SHOWS are two contracts, and conflating them is what left `displayFormat` a
 * dead prop through ADR-0027, ADR-0049 and ADR-0053 — declared on both pickers,
 * carried on the wire, present in two fixtures, and read by nothing, while the
 * parity row and the docs both claimed it worked on the calendar.
 *
 * ONE DIRECTION ONLY. This formats a value for a reader; nothing here parses a
 * reader's typing back. That asymmetry is what makes a bounded token subset safe
 * — v5's own display half is equally one-way, feeding a `readonly` input
 * (`DateTimePicker.php:227-235`, monorepo filamentphp/filament at v5.7.6
 * `e220b31`), and v5's wire state is written by a hardcoded literal format that
 * `displayFormat` never touches.
 *
 * INERT ON A NATIVE CONTROL, exactly as in v5, where the only read of
 * `getDisplayFormat()` sits inside the non-native branch (`:194` under the
 * `} else {` at `:188`). A native input's display belongs to the browser and its
 * locale; no attribute can format it. That is parity, not a divergence.
 *
 * The token subset is bounded and core refuses anything outside it, so an
 * unsupported token is an error the author sees rather than a letter rendered
 * literally into a date. THE SUBSET IS NOT RESTATED HERE. A `DISPLAY_TOKENS`
 * constant mirroring core's guard sat in this file, exported and read by
 * nothing, with the two constants it concatenated equally unread — a second
 * copy of core's whitelist that could drift from it silently. The switch in
 * `token()` below is the renderer's real and only token list (removed
 * 2026-09-04).
 */

function monthName(date: Date, locale: string | undefined, month: "short" | "long"): string {
    return new Intl.DateTimeFormat(locale, { month, timeZone: "UTC" }).format(date);
}

function weekdayName(date: Date, locale: string | undefined, weekday: "short" | "long"): string {
    return new Intl.DateTimeFormat(locale, { weekday, timeZone: "UTC" }).format(date);
}

function pad(value: number): string {
    return String(value).padStart(2, "0");
}

function token(date: Date, letter: string, locale: string | undefined): string | undefined {
    // Every unit is read in UTC. A stored date carries no timezone (the pickers'
    // whole contract), so reading it in the reader's zone would shift a date-only
    // value across a day boundary for anyone west of UTC.
    const hours = date.getUTCHours();
    const twelve = hours % 12 === 0 ? 12 : hours % 12;

    switch (letter) {
        case "d":
            return pad(date.getUTCDate());
        case "j":
            return String(date.getUTCDate());
        case "m":
            return pad(date.getUTCMonth() + 1);
        case "n":
            return String(date.getUTCMonth() + 1);
        case "M":
            return monthName(date, locale, "short");
        case "F":
            return monthName(date, locale, "long");
        case "Y":
            return String(date.getUTCFullYear());
        case "y":
            return pad(date.getUTCFullYear() % 100);
        case "D":
            return weekdayName(date, locale, "short");
        case "l":
            return weekdayName(date, locale, "long");
        case "H":
            return pad(hours);
        case "G":
            return String(hours);
        case "i":
            return pad(date.getUTCMinutes());
        case "s":
            return pad(date.getUTCSeconds());
        case "h":
            return pad(twelve);
        case "g":
            return String(twelve);
        case "A":
            return hours < 12 ? "AM" : "PM";
        case "a":
            return hours < 12 ? "am" : "pm";
        default:
            return undefined;
    }
}

/**
 * Formats a UTC-read date against a bounded PHP date() format.
 *
 * A backslash escapes the next character into a literal, as PHP's own `date()`
 * does — which is also how the `\T` in a storage format stays a literal T. Any
 * character that is not a supported token and not escaped passes through, so
 * separators need no special handling.
 */
export function formatDisplay(date: Date, format: string, locale?: string): string {
    let out = "";

    for (let index = 0; index < format.length; index += 1) {
        const character = format[index] ?? "";

        if (character === "\\") {
            out += format[index + 1] ?? "";
            index += 1;

            continue;
        }

        out += token(date, character, locale) ?? character;
    }

    return out;
}

/**
 * The trigger label for a stored date-time, or undefined when there is no
 * display format to apply and the caller should keep its locale default.
 *
 * `date` and `time` arrive already split out of the stored value, so this never
 * has to know which separator that value used.
 */
export function displayLabel(date: string, time: string, format: string | undefined, locale?: string): string | undefined {
    if (format === undefined || date === "") {
        return undefined;
    }

    const moment = new Date(`${date}T${time === "" ? "00:00:00" : time}Z`);

    return Number.isNaN(moment.getTime()) ? undefined : formatDisplay(moment, format, locale);
}
