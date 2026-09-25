/**
 * The display half of the temporal fields: `displayFormat()`. Kept apart from `temporalFields.ts`
 * because what a field stores and what it shows are two contracts.
 *
 * One direction only: this formats a value for a reader and never parses typing back, which is
 * what makes a bounded token subset safe. v5's display half is equally one-way (a `readonly`
 * input), and its wire state is written in a fixed format `displayFormat` never touches.
 *
 * Inert on a native control, as in v5, whose only read of `getDisplayFormat()` sits in the
 * non-native branch: a native input's display belongs to the browser and its locale.
 *
 * The core refuses any token outside the subset, so an unsupported token is an author error rather
 * than a literal letter in a date. The switch in `token()` below is the renderer's only token
 * list.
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
 * Formats a UTC-read date against a bounded PHP date() format. A backslash escapes the next
 * character into a literal, as in PHP's `date()`, which keeps the `\T` of a storage format a
 * literal T. Any other character that is not a supported token passes through, so separators need
 * no handling.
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
