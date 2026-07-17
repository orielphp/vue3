import { mount } from "@vue/test-utils";
import { nextTick } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// OrielModal owns the prefill fetch (ADR-0018 amendment A2). useHttp is spied so
// the fetch (or its absence) is observable; useForm is the shared stub, since the
// ready branch mounts a real OrielForm.
const hoisted = vi.hoisted(() => ({
    httpGet: vi.fn((_url: string) => Promise.resolve({})),
    forms: [] as unknown[],
}));

vi.mock("@inertiajs/vue3", async () => {
    const { makeStubForm } = await import("./oriel-form-stub");

    return {
        useHttp: () => ({ get: hoisted.httpGet }),
        useForm: (method: string, url: string, data: Record<string, unknown>) => {
            const form = makeStubForm(method, url, data);
            hoisted.forms.push(form);

            return form;
        },
    };
});

import type { OrielNode } from "../src";
import OrielModal from "../src/components/OrielModal.vue";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

const chrome = { close: "Close", loading: "Loading", fetchError: "Could not load.", fetchRetry: "Try again" };

function editNode(): OrielNode {
    return { type: "action", props: { label: "Edit", action: "/users/7" }, children: [{ type: "text-input", props: { name: "name" } }] };
}

beforeEach(() => {
    hoisted.httpGet.mockClear();
    hoisted.forms.length = 0;
});

describe("OrielModal prefill fetch", () => {
    it("makes no request when opened without a prefill url (a create modal opens instantly)", () => {
        mount(OrielModal, { props: { node: editNode(), chrome } });

        expect(hoisted.httpGet).not.toHaveBeenCalled();
    });

    it("fetches the prefill url exactly once on open (an edit modal)", () => {
        mount(OrielModal, { props: { node: editNode(), prefillUrl: "/users/7", chrome } });

        expect(hoisted.httpGet).toHaveBeenCalledOnce();
        expect(hoisted.httpGet).toHaveBeenCalledWith("/users/7");
    });
});

describe("OrielModal animated close (ADR-0018 unified close amendment)", () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it("defers the close emit until the exit transition has run, and is idempotent", async () => {
        const wrapper = mount(OrielModal, { props: { node: editNode(), chrome, closing: false } });

        // A server close effect marks this entry closing (the same path a user
        // dismissal takes). The modal must not leave the stack yet: close is
        // deferred so the vendored exit animation can play.
        await wrapper.setProps({ closing: true });
        expect(wrapper.emitted("close")).toBeUndefined();

        // A repeat close for the same modal (a click racing the flashed effect)
        // schedules no second removal.
        await wrapper.setProps({ closing: false });
        await wrapper.setProps({ closing: true });

        vi.advanceTimersByTime(150);
        await nextTick();

        expect(wrapper.emitted("close")).toHaveLength(1);
    });
});
