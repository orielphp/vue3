import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import { nextTick } from "vue";

vi.mock("@inertiajs/vue3", () => ({
    useForm: () => ({ processing: false, errors: {}, transform: () => ({}), setValidationTimeout: () => ({}) }),
    usePage: () => ({ props: {} }),
    router: { visit: vi.fn(), get: vi.fn() },
}));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { useOrielCalendarTuners } from "@/composables/orielCalendarTuners";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

/*
 * ADR-0088. Four of the five tuners are derivations rather than forwards, so
 * they are asserted on the derivation itself: mounting only proves a prop
 * arrived, and what can be wrong here is the SHAPE it arrived in. reka types
 * isDateDisabled as a predicate and weekStartsOn as a Sunday-based index, and
 * v5 speaks neither.
 */
describe("the wire-to-calendar derivations", () => {
    it("turns a list of ISO days into the predicate reka wants", () => {
        const { isDateDisabled } = useOrielCalendarTuners({ disabledDates: ["2026-03-04", "2026-03-06"] });
        const blocked = isDateDisabled.value;

        expect(blocked).toBeTypeOf("function");
        // Compared by string, because two parses of one day are not `===`.
        expect(blocked?.({ toString: () => "2026-03-04" } as never)).toBe(true);
        expect(blocked?.({ toString: () => "2026-03-05" } as never)).toBe(false);
    });

    it("drops an unparseable day rather than throwing the field's render with it", () => {
        const { isDateDisabled } = useOrielCalendarTuners({ disabledDates: ["not-a-date", "2026-03-04"] });

        expect(isDateDisabled.value?.({ toString: () => "2026-03-04" } as never)).toBe(true);
        expect(isDateDisabled.value?.({ toString: () => "not-a-date" } as never)).toBe(false);
    });

    it("passes no predicate at all when nothing is disabled, so reka keeps its own default", () => {
        expect(useOrielCalendarTuners({}).isDateDisabled.value).toBeUndefined();
        expect(useOrielCalendarTuners({ disabledDates: [] }).isDateDisabled.value).toBeUndefined();
    });

    it("renumbers the week from v5's Sunday-is-7 into reka's declared range", () => {
        // The whole vocabulary, not just the two ends, because an off-by-one in
        // the middle is exactly what a two-case test misses.
        const mapped = [0, 1, 2, 3, 4, 5, 6, 7].map((day) => useOrielCalendarTuners({ firstDayOfWeek: day }).weekStartsOn.value);

        expect(mapped).toEqual([0, 1, 2, 3, 4, 5, 6, 0]);

        // Said out loud because it is the honest limit of this assertion: at
        // reka-ui 2.10.1 an unnormalised 7 renders IDENTICALLY to 0, so no
        // served page can tell this mapping from its absence. It is normalising
        // into reka's declared WeekStartsOn union rather than fixing a visible
        // bug, and only a reka version that clamps or throws would make the
        // difference observable. Asserting it here is therefore the ONLY place
        // it can be asserted at all.
        expect(mapped.every((day) => day !== undefined && day >= 0 && day <= 6)).toBe(true);
    });

    it("leaves the week alone when the day is absent or reset to null", () => {
        expect(useOrielCalendarTuners({}).weekStartsOn.value).toBeUndefined();
        expect(useOrielCalendarTuners({ firstDayOfWeek: null }).weekStartsOn.value).toBeUndefined();
    });

    it("parses the focused date into the placeholder, and tolerates one it cannot", () => {
        expect(useOrielCalendarTuners({ defaultFocusedDate: "2026-03-04" }).defaultPlaceholder.value?.toString()).toBe("2026-03-04");
        expect(useOrielCalendarTuners({ defaultFocusedDate: "nonsense" }).defaultPlaceholder.value).toBeUndefined();
        expect(useOrielCalendarTuners({}).defaultPlaceholder.value).toBeUndefined();
    });

    it("reads closeOnDateSelection as the opt-in flag it is", () => {
        expect(useOrielCalendarTuners({}).closeOnSelect.value).toBe(false);
        expect(useOrielCalendarTuners({ closeOnDateSelection: true }).closeOnSelect.value).toBe(true);
    });
});

function picker(type: string, props: Record<string, unknown>): OrielNode {
    return { type, props: { name: "when", label: "When", native: false, ...props } };
}

describe("both pickers carry the tuners to the same vendored calendar", () => {
    for (const type of ["date-picker", "date-time-picker"]) {
        it(`forwards them from a ${type} node`, async () => {
            const wrapper = mount(OrielNodeRenderer, {
                props: {
                    node: picker(type, {
                        firstDayOfWeek: 7,
                        locale: "de-DE",
                        defaultFocusedDate: "2026-03-04",
                        disabledDates: ["2026-03-05"],
                    }),
                },
                attachTo: document.body,
            });

            await nextTick();
            await wrapper.get("button").trigger("click");
            await nextTick();

            const grid = document.body.querySelector("table, [role='grid']");
            expect(grid, "the vendored calendar mounted").not.toBeNull();
            // de-DE names the month in German, which is the locale arriving
            // rather than merely being accepted.
            expect(document.body.textContent).toMatch(/M(ä|a)rz/);

            wrapper.unmount();
            document.body.innerHTML = "";
        });
    }
});
