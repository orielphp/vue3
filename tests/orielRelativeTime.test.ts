import { mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { computed, defineComponent, h, reactive } from "vue";

// The application's locale rides the shared oriel bag as `oriel.locale`; a page object stands in
// for Inertia's, so a test can change it the way a navigation does.
const page = vi.hoisted(() => ({ current: undefined as { props: { oriel?: { locale?: string } } } | undefined }));

vi.mock("@inertiajs/vue3", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@inertiajs/vue3")>()),
    usePage: () => page.current,
}));
import { relativePhrase, useOrielRelativeTime } from "@/composables/orielRelativeTime";

// The server sends both the rendered phrase and the instant. First paint is the server's phrase
// verbatim (a v5-identical first render, no hydration mismatch); the client takes over on mount
// and refreshes on a tick.

const NOW = Date.parse("2026-07-31T12:00:00Z");

/** A host that renders nothing but the resolved phrase. */
const Host = defineComponent({
    props: {
        since: { type: String, default: undefined },
        value: { type: String, required: true },
    },
    setup(props) {
        const phrase = useOrielRelativeTime(
            () => props.since,
            () => props.value,
        );

        return () => h("span", phrase.value);
    },
});

/** Two cells that share the one interval, to prove there is only one. */
const Pair = defineComponent({
    props: { since: { type: String, required: true } },
    setup(props) {
        const first = useOrielRelativeTime(() => props.since, () => "a");
        const second = useOrielRelativeTime(() => props.since, () => "b");
        const both = computed(() => `${first.value}|${second.value}`);

        return () => h("span", both.value);
    },
});

describe("relativePhrase", () => {
    it.each([
        ["2026-07-31T11:59:59Z", "1 second ago"],
        ["2026-07-31T12:00:00Z", "now"],
        ["2026-07-31T11:59:00Z", "1 minute ago"],
        // Truncates rather than rounds, agreeing with the Carbon phrase it
        // replaces: 90 seconds is "1 minute ago", not "2 minutes ago".
        ["2026-07-31T11:58:30Z", "1 minute ago"],
        ["2026-07-31T10:00:00Z", "2 hours ago"],
        ["2026-07-30T12:00:00Z", "yesterday"],
        ["2026-07-25T12:00:00Z", "6 days ago"],
        // The day/month and month/year handovers, which are where a mean-length
        // span truncates badly: 30 days must not become "this month", and two
        // calendar years must not become "last year".
        ["2026-07-01T12:00:00Z", "30 days ago"],
        // numeric:"auto" is what turns a count of one into "last month" rather
        // than "1 month ago", which is the wording a reader expects.
        ["2026-06-29T12:00:00Z", "last month"],
        ["2026-05-31T12:00:00Z", "2 months ago"],
        ["2025-08-05T12:00:00Z", "11 months ago"],
        ["2025-07-31T12:00:00Z", "last year"],
        ["2024-07-31T12:00:00Z", "2 years ago"],
        ["2026-07-31T12:00:30Z", "in 30 seconds"],
        ["2026-08-31T12:00:00Z", "next month"],
    ])("formats %s as %s", (since, expected) => {
        expect(relativePhrase(since, NOW, "en-US")).toBe(expected);
    });

    it("returns undefined for a value that is not an instant", () => {
        expect(relativePhrase("not a date", NOW, "en-US")).toBeUndefined();
    });
});

describe("useOrielRelativeTime", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(NOW);
    });

    afterEach(() => {
        vi.useRealTimers();
        page.current = undefined;
    });

    it("speaks the application's locale, not the browser's, after mount", async () => {
        // The browser language here is English; the application is French. The first paint is
        // Carbon's French phrase, and the client phrase must stay French.
        expect(navigator.language).toMatch(/^en/);
        page.current = { props: { oriel: { locale: "fr" } } };

        const wrapper = mount(Host, { props: { since: "2026-07-31T10:00:00Z", value: "il y a 2 heures" } });

        await vi.advanceTimersByTimeAsync(0);

        expect(wrapper.text()).toBe("il y a 2 heures");

        wrapper.unmount();
    });

    it("follows a locale change on navigation", async () => {
        page.current = reactive({ props: { oriel: { locale: "fr" } } });

        const wrapper = mount(Host, { props: { since: "2026-07-31T10:00:00Z", value: "server phrase" } });

        await vi.advanceTimersByTimeAsync(0);
        expect(wrapper.text()).toBe("il y a 2 heures");

        page.current.props.oriel!.locale = "pt-BR";
        await vi.advanceTimersByTimeAsync(0);

        expect(wrapper.text()).toBe("há 2 horas");

        wrapper.unmount();
    });

    it("falls back to the browser's default when an older server sends no locale", async () => {
        page.current = { props: { oriel: {} } };

        const wrapper = mount(Host, { props: { since: "2026-07-31T10:00:00Z", value: "server phrase" } });

        await vi.advanceTimersByTimeAsync(0);

        expect(wrapper.text()).toBe("2 hours ago");

        wrapper.unmount();
    });

    it("paints the server phrase verbatim on first render", () => {
        const wrapper = mount(Host, { props: { since: "2026-07-31T10:00:00Z", value: "il y a 2 heures" } });

        // Read BEFORE the scheduler flushes: this is the markup the browser
        // paints and, in an SSR app, the markup hydration compares against.
        expect(wrapper.text()).toBe("il y a 2 heures");

        wrapper.unmount();
    });

    it("switches to the client phrase after mount", async () => {
        const wrapper = mount(Host, { props: { since: "2026-07-31T10:00:00Z", value: "server phrase" } });

        await vi.advanceTimersByTimeAsync(0);

        expect(wrapper.text()).toBe("2 hours ago");

        wrapper.unmount();
    });

    it("keeps the server phrase when no instant was sent", async () => {
        const wrapper = mount(Host, { props: { value: "Sep 15, 2026" } });

        await vi.advanceTimersByTimeAsync(0);

        expect(wrapper.text()).toBe("Sep 15, 2026");
        // A cell with no `since` installs no timer at all.
        expect(vi.getTimerCount()).toBe(0);

        wrapper.unmount();
    });

    it("keeps the server phrase when the instant is unparseable", async () => {
        const wrapper = mount(Host, { props: { since: "yesterday-ish", value: "a while back" } });

        await vi.advanceTimersByTimeAsync(0);

        expect(wrapper.text()).toBe("a while back");

        wrapper.unmount();
    });

    it("refreshes the phrase on the tick", async () => {
        const wrapper = mount(Host, { props: { since: "2026-07-31T11:59:01Z", value: "server phrase" } });

        await vi.advanceTimersByTimeAsync(0);
        expect(wrapper.text()).toBe("59 seconds ago");

        vi.setSystemTime(NOW + 30_000);
        await vi.advanceTimersByTimeAsync(30_000);

        expect(wrapper.text()).toBe("1 minute ago");

        wrapper.unmount();
    });

    it("shares ONE interval across every live cell", async () => {
        const first = mount(Pair, { props: { since: "2026-07-31T10:00:00Z" } });
        const second = mount(Pair, { props: { since: "2026-07-31T10:00:00Z" } });

        await vi.advanceTimersByTimeAsync(0);

        expect(first.text()).toBe("2 hours ago|2 hours ago");
        expect(vi.getTimerCount()).toBe(1);

        first.unmount();
        // Still one: the second host is alive, so the shared interval survives
        // the first one leaving.
        expect(vi.getTimerCount()).toBe(1);

        second.unmount();
        expect(vi.getTimerCount()).toBe(0);
    });

    it("clears the interval when the last cell unmounts", async () => {
        const wrapper = mount(Host, { props: { since: "2026-07-31T10:00:00Z", value: "server phrase" } });

        await vi.advanceTimersByTimeAsync(0);
        expect(vi.getTimerCount()).toBe(1);

        wrapper.unmount();

        expect(vi.getTimerCount()).toBe(0);
    });
});
