import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ forms: [] as unknown[] }));

vi.mock("@inertiajs/vue3", async () => {
    const { makeStubForm } = await import("./oriel-form-stub");

    return {
        useForm: (method: string, url: string, data: Record<string, unknown>) => {
            const form = makeStubForm(method, url, data);
            hoisted.forms.push(form);

            return form;
        },
        usePage: () => ({ props: {} }),
    };
});

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import type { StubForm } from "./oriel-form-stub";

/**
 * v5's dashboard filters form (ADR-0161 member 1): a live GET form under a state path visits the
 * page with `filters[...]` as each value changes, and draws no submit.
 */

function filters(props: Record<string, unknown>): OrielNode {
    return {
        type: "form",
        props: { action: "/dash?sort=name", method: "get", submitLabel: "Apply", ...props },
        children: [{ type: "text-input", props: { name: "startDate", label: "Start date" } }],
    };
}

function current(): StubForm {
    return hoisted.forms[hoisted.forms.length - 1] as StubForm;
}

beforeEach(() => {
    hoisted.forms.length = 0;
    vi.useFakeTimers();
});

afterEach(() => {
    vi.useRealTimers();
});

describe("a live GET form", () => {
    it("visits with its values under the state path once a change settles, keeping state and replacing history", async () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: filters({ live: true, statePath: "filters" }) } });

        expect(wrapper.find('button[type="submit"]').exists()).toBe(false);

        await wrapper.find("input").setValue("2026-0");
        await wrapper.find("input").setValue("2026-01-01");
        await flushPromises();

        expect(current().submitted).toHaveLength(0);

        vi.advanceTimersByTime(150);
        await flushPromises();

        expect(current().submitted).toHaveLength(1);
        expect(current().submitted[0]).toMatchObject({ preserveState: true, replace: true, preserveScroll: true });
        expect((current().transformer as (data: Record<string, unknown>) => unknown)(current().data())).toEqual({ filters: { startDate: "2026-01-01" } });
    });

    it("leaves a GET form without live() to its submit, the positive control", async () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: filters({}) } });

        expect(wrapper.find('button[type="submit"]').text()).toBe("Apply");

        await wrapper.find("input").setValue("2026-01-01");
        vi.advanceTimersByTime(1000);
        await flushPromises();

        expect(current().submitted).toHaveLength(0);
    });

    it("sends only the fields that hold something, a toggle's false included", () => {
        mount(OrielNodeRenderer, { props: { node: filters({ live: true, statePath: "filters" }) } });

        const body = (current().transformer as (data: Record<string, unknown>) => unknown)({ statuses: [], startDate: null, name: "", team: { code: "" }, tags: ["a"], compare: false, page: 0 });

        expect(body).toEqual({ filters: { tags: ["a"], compare: false, page: 0 } });
    });

    it("sends a cleared list as an empty value when nothing else is set, since a query naming no filters would make the page read the session's back", () => {
        mount(OrielNodeRenderer, { props: { node: filters({ live: true, statePath: "filters" }) } });

        const body = (current().transformer as (data: Record<string, unknown>) => unknown)({ statuses: [], startDate: null });

        expect(body).toEqual({ filters: { statuses: "" } });
    });

    it("sends a change made while the previous visit is still in flight", async () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: filters({ live: true, statePath: "filters" }) } });

        current().processing = true;
        await wrapper.find("input").setValue("second");
        vi.advanceTimersByTime(150);
        await flushPromises();

        expect(current().submitted).toHaveLength(1);
    });
});

describe("a live GET form's native date", () => {
    async function dateForm(type: "date-picker" | "date-time-picker") {
        const node = filters({ live: true, statePath: "filters" });
        node.children = [{ type, props: { name: "from", label: "From" } }];

        const wrapper = mount(OrielNodeRenderer, { attachTo: document.body, props: { node } });
        await flushPromises();
        const input = wrapper.find("input");
        input.element.focus();

        return { wrapper, input };
    }

    async function settle(): Promise<void> {
        vi.advanceTimersByTime(150);
        await flushPromises();
    }

    it.each([["date-picker", ""], ["date-time-picker", "T10:00"]] as const)("holds the visit while a %s year is half typed, and sends the finished date once", async (type, time) => {
        const { wrapper, input } = await dateForm(type);

        for (const year of ["0002", "0020", "0202"]) {
            await input.setValue(`${year}-12-03${time}`);
            await settle();
        }

        expect(current().submitted).toHaveLength(0);

        await input.setValue(`2025-12-03${time}`);
        await settle();

        expect(current().submitted).toHaveLength(1);
        input.element.blur();
        await settle();
        expect(current().submitted).toHaveLength(1);
        wrapper.unmount();
    });

    it("sends an early year once the reader leaves the field", async () => {
        const { wrapper, input } = await dateForm("date-picker");

        await input.setValue("0800-12-25");
        await settle();
        expect(current().submitted).toHaveLength(0);

        input.element.blur();
        await settle();

        expect(current().submitted).toHaveLength(1);
        wrapper.unmount();
    });

    it("holds the empty value of a date with a part missing, and sends a date the reader cleared", async () => {
        const { wrapper, input } = await dateForm("date-picker");

        await input.setValue("2025-12-03");
        await settle();
        expect(current().submitted).toHaveLength(1);

        const validity = vi.spyOn(input.element, "validity", "get").mockReturnValue({ badInput: true } as ValidityState);
        await input.setValue("");
        await settle();
        expect(current().submitted).toHaveLength(1);

        validity.mockReturnValue({ badInput: false } as ValidityState);
        await input.setValue("2025-12-04");
        await settle();
        await input.setValue("");
        await settle();
        expect(current().submitted).toHaveLength(3);
        wrapper.unmount();
    });
});
