import { computed, onMounted, onUnmounted, ref, watch, type ComputedRef } from "vue";

/**
 * The `since()` client (ADR-0049 D1), and the one genuinely new client
 * behaviour in the display tuners: everything else the tuners add is a class or
 * a wrapper the server could have described, but a phrase that stays true as
 * time passes cannot be.
 *
 * The contract is two-part, and the server holds up its half: it sends BOTH the
 * rendered phrase (the cell's `value`, in Carbon's exact wording) and the
 * instant (`since`, ISO-8601). First paint uses the server phrase verbatim, so
 * the first render is byte-identical to v5's and no hydration mismatch is
 * possible. Only after mount does the client take over with its own computed
 * phrase, refreshed on a tick.
 */

/** The refresh cadence. Fine enough that "1 minute ago" appears on time. */
const TICK_MS = 30_000;

/**
 * ONE interval for every relative-time cell on the page, not one per cell: a
 * table of fifty rows would otherwise install fifty timers that all wake at the
 * same moment to compute the same `Date.now()`. The shared `now` is a ref, so a
 * cell re-renders on the tick purely by having read it.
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
    // 31 days, not 30: the month span below is the MEAN month, so a 30-day gap
    // divided by it truncates to zero and numeric:"auto" would announce a month
    // -old record as "this month". Handing the boundary day to the day unit
    // keeps every phrase non-zero.
    { limit: 2_678_400, span: 86_400, unit: "day" },
    { limit: 31_536_000, span: 2_629_800, unit: "month" },
    YEARS,
];

/**
 * The phrase for an instant, relative to `at`. Truncates rather than rounds
 * (90 seconds is "1 minute ago", not "2 minutes ago") to agree with Carbon's
 * own diffForHumans, which produced the server phrase this replaces: rounding
 * would make the switch at mount visibly change the wording for no reason.
 *
 * Returns undefined for a value that is not a parseable instant, which is the
 * caller's signal to keep the server phrase (ADR-0002 tolerant runtime).
 */
export function relativePhrase(since: string, at: number, locales?: string | string[]): string | undefined {
    const instant = Date.parse(since);

    if (Number.isNaN(instant)) {
        return undefined;
    }

    const seconds = (instant - at) / 1000;
    const magnitude = Math.abs(seconds);
    const step = UNITS.find((candidate) => magnitude < candidate.limit) ?? YEARS;

    return new Intl.RelativeTimeFormat(locales, { numeric: "auto" }).format(
        Math.trunc(seconds / step.span),
        step.unit,
    );
}

/**
 * Resolves the phrase a cell displays. Returns the server phrase until the
 * component has mounted, and the client-computed phrase from then on, refreshed
 * every 30 seconds while at least one cell carrying a `since` is alive.
 *
 * The interval is subscribed to only while `since` is actually present, so a
 * page of ordinary text cells installs no timer at all.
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

        return relativePhrase(instant, now.value) ?? serverPhrase();
    });
}
