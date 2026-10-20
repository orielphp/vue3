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
 * Four of the five tuners are derivations rather than forwards, so the derivation itself is
 * asserted: mounting only proves a prop arrived, and what can be wrong is its shape. reka types
 * isDateDisabled as a predicate and weekStartsOn as a Sunday-based index, and v5 speaks neither.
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

        // The honest limit of this assertion: at reka-ui 2.10.1 an unnormalised 7 renders
        // identically to 0, so no page can tell this mapping from its absence. It normalises into
        // reka's declared WeekStartsOn union, and this is the only place it can be asserted.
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

describe("the reader's locale when no locale() is declared", () => {
    for (const type of ["date-picker", "date-time-picker"]) {
        it(`names the ${type} calendar's months in the browser's language, not English`, async () => {
            const language = vi.spyOn(navigator, "language", "get").mockReturnValue("de-DE");

            try {
                const wrapper = mount(OrielNodeRenderer, {
                    props: { node: picker(type, { defaultFocusedDate: "2026-03-04" }) },
                    attachTo: document.body,
                });

                await nextTick();
                await wrapper.get("button").trigger("click");
                await nextTick();

                expect(document.body.querySelector("table, [role='grid']"), "the vendored calendar mounted").not.toBeNull();
                expect(document.body.textContent).toMatch(/März/);
                expect(document.body.textContent).not.toMatch(/March/);

                wrapper.unmount();
            } finally {
                language.mockRestore();
                document.body.innerHTML = "";
            }
        });
    }
});

describe("locale() reaches the displayFormat() trigger text", () => {
    for (const type of ["date-picker", "date-time-picker"]) {
        it(`names the month in the declared locale on a ${type}'s trigger`, async () => {
            const wrapper = mount(OrielNodeRenderer, {
                props: { node: picker(type, { locale: "de-DE", displayFormat: "F Y", default: type === "date-picker" ? "2026-03-04" : "2026-03-04 10:00:00" }) },
                attachTo: document.body,
            });

            await nextTick();

            expect(wrapper.get("button").text()).toContain("März 2026");

            wrapper.unmount();
            document.body.innerHTML = "";
        });
    }
});
