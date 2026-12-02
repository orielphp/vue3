import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ visit: vi.fn(), forms: [] as unknown[] }));

vi.mock("@inertiajs/vue3", async () => {
    const { makeStubForm } = await import("./oriel-form-stub");

    return {
        useForm: (method: string, url: string, data: Record<string, unknown>) => {
            const form = makeStubForm(method, url, data);
            hoisted.forms.push(form);

            return form;
        },
        usePage: () => ({ props: {} }),
        router: { post: vi.fn(), reload: vi.fn(), visit: hoisted.visit, get: vi.fn() },
    };
});

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { ARGUMENTS_KEY } from "@/composables/orielAction";
import { REACTIVE_CALL, REACTIVE_FORM, REACTIVE_KEY } from "@/protocol";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

/**
 * An action of a page form running its closure on the page's call route posts the form's state, as
 * the reactive round trip posts it, and an item action names its field and item (core ADR-0172).
 * The visit is Inertia's, so a confirmation, a halt and the notification behave as for any call.
 */

function input(name: string, value = ""): OrielNode {
    return { type: "text-input", props: { name, label: name, default: value } };
}

const send: OrielNode = {
    type: "action",
    key: "send",
    props: { label: "Send", action: "/teams/_oriel/call/send?item=1", postsState: true, arguments: "sealed" },
};

const remove: OrielNode = {
    type: "action",
    key: "remove",
    props: {
        label: "Remove",
        action: "/teams/_oriel/call/remove?item=1",
        postsState: true,
        confirm: true,
        modal: { heading: "Remove?", submitLabel: "Confirm", cancelLabel: "Cancel" },
    },
};

const echo: OrielNode = { type: "action", key: "echo", props: { label: "Echo", action: "/teams/_oriel/call/echo", postsState: true } };

function form(repeater: Record<string, unknown> = {}): OrielNode {
    const item = (index: string, email: string): OrielNode => ({ type: "repeater-item", children: [input(`members.${index}.email`, email)] });

    return {
        type: "form",
        props: { action: "/teams/save" },
        children: [
            input("title", "Launch"),
            {
                type: "section",
                props: { heading: "Team" },
                slots: { "after-header": [echo] },
                children: [
                    {
                        type: "repeater",
                        props: { name: "members", label: "Members", translations: {}, ...repeater },
                        children: [item("0", "ada@example.test"), item("1", "bob@example.test")],
                        slots: { template: [item("*", "")], "item-actions": [send, remove] },
                    },
                ],
            },
        ],
    };
}

function buttons(wrapper: ReturnType<typeof mount>, label: string) {
    return wrapper.findAll("button").filter((button) => button.text().trim() === label);
}

function lastVisit(): { url: string; options: Record<string, unknown> & { data: Record<string, unknown> } } {
    const call = hoisted.visit.mock.calls.at(-1)!;

    return { url: call[0] as string, options: call[1] as Record<string, unknown> & { data: Record<string, unknown> } };
}

beforeEach(() => {
    hoisted.visit.mockReset();
    hoisted.forms.length = 0;
    document.body.innerHTML = "";
});

describe("a call posting the form's state", () => {
    it("posts an item action's call with the form's state, its name, the field and the item, and its sealed arguments", async () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: form() }, attachTo: document.body });
        await flushPromises();

        await buttons(wrapper, "Send")[1]!.trigger("click");
        await flushPromises();

        expect(hoisted.visit).toHaveBeenCalledOnce();
        const { url, options } = lastVisit();

        expect(url).toBe("/teams/_oriel/call/send?item=1");
        expect(options.method).toBe("post");
        expect(options.data[ARGUMENTS_KEY]).toBe("sealed");
        expect(options.data[REACTIVE_KEY]).toEqual({
            state: { title: "Launch", members: [{ email: "ada@example.test" }, { email: "bob@example.test" }] },
            [REACTIVE_FORM]: "/teams/save",
            [REACTIVE_CALL]: { field: "members", item: 1 },
        });
        wrapper.unmount();
    });

    it("posts the state of a form with no key, action or save url unnamed, to the url naming the form's position (core ADR-0172 amendment)", async () => {
        const keyless = form();
        keyless.props = {};
        const slots = (keyless.children![1]!.children![0]!.slots as Record<string, OrielNode[]>);
        slots["item-actions"] = [{ ...send, props: { ...send.props, action: "/teams/_oriel/call/send?item=1&form=0" } }];
        const wrapper = mount(OrielNodeRenderer, { props: { node: keyless }, attachTo: document.body });
        await flushPromises();

        await buttons(wrapper, "Send")[0]!.trigger("click");
        await flushPromises();

        const { url, options } = lastVisit();

        expect(url).toBe("/teams/_oriel/call/send?item=1&form=0");
        expect(options.data[REACTIVE_KEY]).not.toHaveProperty(REACTIVE_FORM);
        expect(options.data[REACTIVE_KEY]).toEqual({
            state: { title: "Launch", members: [{ email: "ada@example.test" }, { email: "bob@example.test" }] },
            [REACTIVE_CALL]: { field: "members", item: 0 },
        });
        wrapper.unmount();
    });

    it("asks a confirming item action first, then posts, and reopens the confirmation on a halt", async () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: form() }, attachTo: document.body });
        await flushPromises();

        await buttons(wrapper, "Remove")[0]!.trigger("click");
        await flushPromises();

        expect(hoisted.visit).not.toHaveBeenCalled();

        const confirm = () => [...document.body.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Confirm");
        confirm()!.click();
        await flushPromises();

        const { options } = lastVisit();
        expect((options.data[REACTIVE_KEY] as Record<string, unknown>)[REACTIVE_CALL]).toEqual({ field: "members", item: 0 });

        (options.onSuccess as (page: unknown) => void)({ props: { errors: {}, oriel: { halted: true } } });
        (options.onFinish as () => void)();
        await flushPromises();

        expect(confirm()).not.toBeUndefined();
        wrapper.unmount();
    });

    it("paints the item's validation errors on the form", async () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: form() }, attachTo: document.body });
        await flushPromises();

        await buttons(wrapper, "Send")[0]!.trigger("click");
        await flushPromises();

        (lastVisit().options.onError as (errors: Record<string, string>) => void)({ "members.0.email": "The email must be valid." });
        await flushPromises();

        expect(wrapper.text()).toContain("The email must be valid.");
        wrapper.unmount();
    });

    it("keeps the page's state on the answer, so the reader's edits and the item's errors outlive the visit", async () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: form() }, attachTo: document.body });
        await flushPromises();

        await buttons(wrapper, "Send")[0]!.trigger("click");
        await buttons(wrapper, "Echo")[0]!.trigger("click");
        await flushPromises();

        // v5 keeps the form's Livewire state across the action; a visit that drops it would remount the page's form.
        for (const call of hoisted.visit.mock.calls) {
            const option = (call[1] as { preserveState?: unknown }).preserveState;
            const page = { url: `${window.location.pathname}?saved=1`, props: { errors: {}, oriel: {} } };

            expect(typeof option === "function" ? (option as (page: unknown) => boolean)(page) : option).toBe(true);
        }
        expect(hoisted.visit).toHaveBeenCalledTimes(2);
        wrapper.unmount();
    });

    // Renderer R4-04: Inertia keeps every instance on a preserveState answer whatever page it is,
    // so an action that redirects elsewhere would carry this page's components into the next one.
    it("lets the next page mount afresh when the call's answer is another page", async () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: form() }, attachTo: document.body });
        await flushPromises();

        await buttons(wrapper, "Send")[0]!.trigger("click");
        await buttons(wrapper, "Echo")[0]!.trigger("click");
        await flushPromises();

        for (const call of hoisted.visit.mock.calls) {
            const option = (call[1] as { preserveState?: unknown }).preserveState;
            const page = { url: "/somewhere-else", props: { errors: {}, oriel: {} } };

            expect(typeof option === "function" ? (option as (page: unknown) => boolean)(page) : option).toBe(false);
        }
        expect(hoisted.visit).toHaveBeenCalledTimes(2);
        wrapper.unmount();
    });

    it("posts a page form action's call with the form's state and no item", async () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: form() }, attachTo: document.body });
        await flushPromises();

        await buttons(wrapper, "Echo")[0]!.trigger("click");
        await flushPromises();

        const { url, options } = lastVisit();
        expect(url).toBe("/teams/_oriel/call/echo");
        expect(options.data[REACTIVE_KEY]).toEqual({
            state: { title: "Launch", members: [{ email: "ada@example.test" }, { email: "bob@example.test" }] },
            [REACTIVE_FORM]: "/teams/save",
        });
        wrapper.unmount();
    });

    it("posts nothing from a disabled repeater, and an action without the mark posts no state", async () => {
        const disabled = mount(OrielNodeRenderer, { props: { node: form({ disabled: true }) }, attachTo: document.body });
        await flushPromises();

        await buttons(disabled, "Send")[0]!.trigger("click");
        await flushPromises();

        expect(hoisted.visit).not.toHaveBeenCalled();
        disabled.unmount();

        const plain = form();
        plain.children![1]!.slots = { "after-header": [{ ...echo, props: { label: "Echo", action: "/teams/_oriel/call/echo" } }] };
        const wrapper = mount(OrielNodeRenderer, { props: { node: plain }, attachTo: document.body });
        await flushPromises();

        await buttons(wrapper, "Echo")[0]!.trigger("click");
        await flushPromises();

        expect(lastVisit().options.data?.[REACTIVE_KEY]).toBeUndefined();
        wrapper.unmount();
    });
});
