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
import { installConsoleGuard } from "./console-guard";
import type { StubForm } from "./oriel-form-stub";

installConsoleGuard();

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

    it("sends a cleared list as an empty value, since a query string drops an empty list and the page would read the session's filters back", () => {
        mount(OrielNodeRenderer, { props: { node: filters({ live: true, statePath: "filters" }) } });

        const body = (current().transformer as (data: Record<string, unknown>) => unknown)({ statuses: [], startDate: null, tags: ["a"] });

        expect(body).toEqual({ filters: { statuses: "", startDate: null, tags: ["a"] } });
    });
});
