import { usePage } from "@inertiajs/vue3";
import { orielShared } from "@/lib/orielShared";
import { computed, onMounted, onUnmounted, ref, watch, type ComputedRef } from "vue";

/**
 * The `since()` client. The server sends both the rendered phrase (the cell's `value`, in Carbon's
 * wording) and the instant (`since`, ISO-8601). First paint uses the server phrase verbatim, so it
 * matches v5 and cannot cause a hydration mismatch; after mount the client computes its own phrase
 * on a tick, in the application's locale (the shared `oriel.locale`) so the language does not change
 * at mount, and in the browser's default when an older server sends none.
 */

/** The refresh cadence. Fine enough that "1 minute ago" appears on time. */
const TICK_MS = 30_000;

/**
 * One interval for every relative-time cell on the page rather than one per cell. The shared `now`
 * is a ref, so a cell re-renders on the tick by having read it.
 */
const now = ref(Date.now());

let subscribers = 0;
let timer: ReturnType<typeof setInterval> | undefined;

function subscribe(): void {
    subscribers += 1;
    now.value = Date.now();

    if (timer === undefined) {
        timer = setInterval(() => {
            now.value = Date.now();
        }, TICK_MS);
    }
}

function unsubscribe(): void {
    subscribers = Math.max(subscribers - 1, 0);

    if (subscribers === 0 && timer !== undefined) {
        clearInterval(timer);
        timer = undefined;
    }
}

/**
 * The unit ladder, coarsest last. Each entry is the exclusive upper bound in
 * seconds at which the unit still applies, and the number of seconds one of
 * that unit spans. A month is the mean Gregorian month and a year the mean
 * Julian one, because `Intl.RelativeTimeFormat` formats a COUNT of a unit and
 * has no notion of calendar boundaries.
 */
interface RelativeUnit {
    limit: number;
    span: number;
    unit: Intl.RelativeTimeFormatUnit;
}

const YEARS: RelativeUnit = { limit: Infinity, span: 31_536_000, unit: "year" };

const UNITS: RelativeUnit[] = [
    { limit: 60, span: 1, unit: "second" },
    { limit: 3_600, span: 60, unit: "minute" },
    { limit: 86_400, span: 3_600, unit: "hour" },
    // 31 days, not 30: the month span is the mean month, so a 30-day gap would truncate to zero
    // months and numeric:"auto" would say "this month". The boundary day goes to the day unit.
    { limit: 2_678_400, span: 86_400, unit: "day" },
    { limit: 31_536_000, span: 2_629_800, unit: "month" },
    YEARS,
];

const formatters = new Map<string, Intl.RelativeTimeFormat>();

// One formatter per locale rather than one per cell per tick.
function formatterFor(locale: string | undefined): Intl.RelativeTimeFormat {
    const key = locale ?? "";
    let formatter = formatters.get(key);

    if (formatter === undefined) {
        formatter = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
        formatters.set(key, formatter);
    }

    return formatter;
}

function applicationLocale(): string | undefined {
    // Tolerates no page, as in a component mounted outside an Inertia app.
    const locale = orielShared(usePage() as { props?: Record<string, unknown> } | undefined)?.locale;

    return typeof locale === "string" ? locale : undefined;
}

/**
 * The phrase for an instant, relative to `at`. Truncates rather than rounds (90 seconds is "1
 * minute ago") to agree with Carbon's diffForHumans, so the switch at mount does not change the
 * wording.
 *
 * Returns undefined for a value that is not a parseable instant, the caller's signal to keep the
 * server phrase.
 */
export function relativePhrase(since: string, at: number, locale?: string): string | undefined {
    const instant = Date.parse(since);

    if (Number.isNaN(instant)) {
        return undefined;
    }

    const seconds = (instant - at) / 1000;
    const magnitude = Math.abs(seconds);
    const step = UNITS.find((candidate) => magnitude < candidate.limit) ?? YEARS;

    return formatterFor(locale).format(Math.trunc(seconds / step.span), step.unit);
}

/**
 * Resolves the phrase a cell displays: the server phrase until mount, then the client-computed
 * phrase, refreshed while at least one cell carrying a `since` is alive. A page with no `since`
 * installs no timer.
 */
export function useOrielRelativeTime(
    since: () => string | undefined,
    serverPhrase: () => string,
): ComputedRef<string> {
    const mounted = ref(false);
    let subscribed = false;

    function sync(): void {
        const wanted = mounted.value && since() !== undefined;

        if (wanted === subscribed) {
            return;
        }

        subscribed = wanted;

        if (wanted) {
            subscribe();
        } else {
            unsubscribe();
        }
    }

    watch([mounted, since], sync);

    onMounted(() => {
        mounted.value = true;
    });

    onUnmounted(() => {
        mounted.value = false;
        sync();
    });

    return computed(() => {
        const instant = since();

        if (!mounted.value || instant === undefined) {
            return serverPhrase();
        }

        return relativePhrase(instant, now.value, applicationLocale()) ?? serverPhrase();
    });
}
