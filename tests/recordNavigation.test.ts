import { router } from "@inertiajs/vue3";
import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import OrielRecordNavigation from "@/components/OrielRecordNavigation.vue";

/**
 * ADR-0075. The fixtures pin the two positional branches (a record with both
 * neighbours, and one at an edge); this file pins the two things a fixture
 * cannot describe, because neither is an authored state: the record that has
 * LEFT the set, and what a click actually does.
 */
vi.mock("@inertiajs/vue3", () => ({
    router: { visit: vi.fn() },
}));

const LABELS = {
    label: "Record navigation",
    previous: "Previous record",
    next: "Next record",
    position: ":position of :total",
    stale: "This record is no longer in the list you came from.",
};

beforeEach(() => {
    vi.mocked(router.visit).mockClear();
});

describe("a record that has left the set", () => {
    it("draws no neighbour and states why", () => {
        const wrapper = mount(OrielRecordNavigation, {
            props: { stale: true, labels: LABELS },
        });

        expect(wrapper.find('[data-record-nav="stale"]').text()).toBe(LABELS.stale);
        expect(wrapper.find('[data-record-nav="previous"]').exists()).toBe(false);
        expect(wrapper.find('[data-record-nav="next"]').exists()).toBe(false);
        expect(wrapper.find('[data-record-nav="position"]').exists()).toBe(false);
    });

    it("draws them on the same component when the record IS in the set", () => {
        // The positive control for the suppression above: identical component,
        // no `stale`, and both controls plus the position appear. So "absent"
        // above is the state and not a broken render.
        const wrapper = mount(OrielRecordNavigation, {
            props: { previousUrl: "/p/1", nextUrl: "/p/3", position: 2, total: 3, labels: LABELS },
        });

        expect(wrapper.find('[data-record-nav="stale"]').exists()).toBe(false);
        expect(wrapper.find('[data-record-nav="previous"]').exists()).toBe(true);
        expect(wrapper.find('[data-record-nav="next"]').exists()).toBe(true);
        expect(wrapper.find('[data-record-nav="position"]').text()).toBe("2 of 3");
    });
});

describe("what a click does", () => {
    it("visits the neighbour through Inertia rather than a full page load", async () => {
        const wrapper = mount(OrielRecordNavigation, {
            props: { previousUrl: "/p/1", nextUrl: "/p/3", position: 2, total: 3, labels: LABELS },
        });

        await wrapper.find('[data-record-nav="next"]').trigger("click", { button: 0 });

        expect(router.visit).toHaveBeenCalledTimes(1);
        expect(router.visit).toHaveBeenCalledWith("/p/3");
    });

    it("leaves a modifier click to the anchor so a neighbour can open in a new tab", async () => {
        const wrapper = mount(OrielRecordNavigation, {
            props: { previousUrl: "/p/1", nextUrl: "/p/3", position: 2, total: 3, labels: LABELS },
        });

        const next = wrapper.find('[data-record-nav="next"]');

        await next.trigger("click", { button: 0, metaKey: true });
        await next.trigger("click", { button: 0, ctrlKey: true });
        await next.trigger("click", { button: 1 });

        // Not intercepted: the browser's own handling of these is more correct
        // than anything this component could reimplement, and the href is real.
        expect(router.visit).not.toHaveBeenCalled();
        expect(next.attributes("href")).toBe("/p/3");
    });

    it("does nothing at an edge, because there is nowhere to go", async () => {
        const wrapper = mount(OrielRecordNavigation, {
            props: { nextUrl: "/p/2", position: 1, total: 3, labels: LABELS },
        });

        await wrapper.find('[data-record-nav="previous"]').trigger("click", { button: 0 });

        expect(router.visit).not.toHaveBeenCalled();
    });
});

describe("the position readout", () => {
    it("substitutes both tokens from the server's own template", () => {
        const wrapper = mount(OrielRecordNavigation, {
            props: {
                previousUrl: "/p/11",
                position: 12,
                total: 340,
                labels: { ...LABELS, position: "Record :position of :total" },
            },
        });

        expect(wrapper.find('[data-record-nav="position"]').text()).toBe("Record 12 of 340");
    });

    it("falls back to English when a label is missing rather than rendering a token", () => {
        // The renderer keeps English only as a tolerance fallback (ADR-0014):
        // the server always sends the active locale's copy, and a miss there is
        // loud on the server rather than silent here.
        const wrapper = mount(OrielRecordNavigation, {
            props: { previousUrl: "/p/1", position: 2, total: 3 },
        });

        expect(wrapper.find('[data-record-nav="position"]').text()).toBe("2 of 3");
        expect(wrapper.find('[data-record-nav="previous"]').text()).toContain("Previous record");
        expect(wrapper.find('[data-record-nav="root"]').attributes("aria-label")).toBe("Record navigation");
    });
});

describe("the landmark and the icons", () => {
    it("names the nav landmark and hides both glyphs from the accessibility tree", () => {
        const wrapper = mount(OrielRecordNavigation, {
            props: { previousUrl: "/p/1", nextUrl: "/p/3", position: 2, total: 3, labels: LABELS },
        });

        const nav = wrapper.find('[data-record-nav="root"]');
        expect(nav.element.tagName).toBe("NAV");
        expect(nav.attributes("aria-label")).toBe("Record navigation");

        // Every control carries a VISIBLE text label beside its glyph, so the
        // accessible name comes from real text rather than an aria-label the
        // sighted reader cannot see. The chevrons are therefore decorative.
        for (const icon of wrapper.findAll("svg")) {
            expect(icon.attributes("aria-hidden")).toBe("true");
        }
    });

    it("never emits disabled=false on the anchor branch", () => {
        // A regression pin for a real defect this suite caught: the vendored
        // Button forwards `disabled` as an ordinary attribute through reka's
        // Primitive, so a literal `false` stringified into disabled="false" on
        // the <a>.
        const wrapper = mount(OrielRecordNavigation, {
            props: { previousUrl: "/p/1", nextUrl: "/p/3", position: 2, total: 3, labels: LABELS },
        });

        expect(wrapper.find('[data-record-nav="previous"]').attributes("disabled")).toBeUndefined();
        expect(wrapper.find('[data-record-nav="next"]').attributes("disabled")).toBeUndefined();
        expect(wrapper.html()).not.toContain('disabled="false"');
    });
});
