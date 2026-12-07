import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({
    sent: [] as Array<{ method: string; url: string; data: Record<string, unknown> }>,
    results: [] as unknown[],
    hold: false,
    release: [] as Array<(result: unknown) => void>,
    toastWarning: vi.fn(),
    visit: vi.fn(),
}));

vi.mock("@inertiajs/vue3", () => ({
    usePage: () => ({ props: {} }),
    router: { post: vi.fn(), reload: vi.fn(), visit: hoisted.visit },
}));

vi.mock("@/lib/nonVisit", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@/lib/nonVisit")>();

    return {
        ...actual,
        sendJson: (method: string, url: string, data: Record<string, unknown>) => {
            hoisted.sent.push({ method, url, data });

            if (hoisted.hold) {
                return new Promise((resolve) => hoisted.release.push(resolve));
            }

            return Promise.resolve(hoisted.results.shift() ?? { ok: true, data: {} });
        },
    };
});

vi.mock("vue-sonner", () => ({ toast: { warning: hoisted.toastWarning, error: vi.fn(), success: vi.fn() } }));

import OrielAction from "@/components/OrielAction.vue";
import OrielNodeRenderer from "@/components/OrielNodeRenderer";
import { orielFormKey } from "@/composables/orielForm";
import { inlineNotifications, resetInlineBag } from "@/lib/inlineBag";
import type { OrielNode } from "@/protocol";
import { describeWithFixtures, loadFixture } from "./fixtures";
import { makeStubForm } from "./oriel-form-context";

const ACTIONS: OrielNode[] = [
    { type: "action", key: "send-invite", props: { label: "Send invite", action: "/members/invite", color: "gray", arguments: "sealed-1" } },
    {
        type: "action",
        key: "remove-access",
        props: {
            label: "Remove access",
            action: "/members/revoke",
            method: "patch",
            color: "danger",
            confirm: true,
            modal: { heading: "Are you sure?", submitLabel: "Confirm", cancelLabel: "Cancel" },
        },
    },
];

const email = (name: string, value?: string): OrielNode => ({
    type: "text-input",
    props: { name, label: "Email address", ...(value === undefined ? {} : { default: value }) },
});

function repeater(extra: Record<string, unknown> = {}, values = ["ada@example.test", "grace@example.test"]): OrielNode {
    return {
        type: "repeater",
        props: { name: "members", label: "Members", addActionLabel: "Add item", ...extra },
        slots: { template: [{ type: "repeater-item", children: [email("members.*.email")] }], "item-actions": ACTIONS },
        children: values.map((value, index) => ({
            type: "repeater-item",
            props: { recordKey: index + 10 },
            children: [email(`members.${index}.email`, value)],
        })),
    };
}

const tableColumns = [{ label: "Email address" }];

function builder(extra: Record<string, unknown> = {}): OrielNode {
    const block = (name: string, value?: string): OrielNode => ({
        type: "builder-item",
        props: { blockType: "note", label: "Note" },
        children: [{ type: "text-input", props: { name, label: "Text", ...(value === undefined ? {} : { default: value }) } }],
    });

    return {
        type: "builder",
        props: { name: "content", label: "Content", addActionLabel: "Add block", ...extra },
        slots: { template: [block("content.*.data.text")], "item-actions": [ACTIONS[0] as OrielNode] },
        children: [block("content.0.data.text", "Welcome"), block("content.1.data.text", "Again")],
    };
}

let wrapper: VueWrapper;

function render(node: OrielNode, form = makeStubForm()) {
    wrapper = mount(OrielNodeRenderer, {
        props: { node },
        attachTo: document.body,
        global: { provide: { [orielFormKey as symbol]: form } },
    });

    return form;
}

const labelled = (label: string) => wrapper.findAll("button").filter((button) => button.text() === label);
const inputs = () => wrapper.findAll("input").map((input) => (input.element as HTMLInputElement).value);
const itemOf = (value: string) =>
    wrapper.findAll('[data-slot$="-item"]').find((item) => (item.find("input").element as HTMLInputElement).value === value);

async function click(label: string, at = 0) {
    await labelled(label)[at]?.trigger("click");
    await flushPromises();
}

beforeEach(() => {
    hoisted.sent.length = 0;
    hoisted.results.length = 0;
    hoisted.release.length = 0;
    hoisted.hold = false;
    hoisted.toastWarning.mockClear();
    hoisted.visit.mockReset();
    resetInlineBag();
});

afterEach(() => {
    wrapper.unmount();
    document.body.querySelectorAll('[data-slot^="alert-dialog"]').forEach((node) => node.remove());
});

describe("item actions are drawn in every item", () => {
    it.each([
        ["stacked repeater", repeater(), 'oriel-repeater-item-header'],
        ["simple repeater", repeater({ simple: true }), "oriel-repeater-item"],
        ["table repeater", repeater({ tableColumns }), "oriel-repeater-item"],
    ])("%s", (_name, node, scope) => {
        render(node);

        expect(labelled("Send invite")).toHaveLength(2);
        expect(labelled("Remove access")).toHaveLength(2);
        expect(wrapper.findAll(`[data-slot="${scope}"] [data-slot="oriel-item-actions"]`).length).toBeGreaterThan(0);
    });

    it("beside clone and delete in the header, before collapse", () => {
        render(repeater({ collapsible: true, cloneable: true }));

        const group = wrapper.get('[data-slot="oriel-repeater-item-header"] > div:last-child');
        const order = group.findAll("button").map((button) => button.attributes("aria-label") ?? button.text());

        expect(order.slice(0, 2)).toEqual(["Send invite", "Remove access"]);
        expect(order.slice(2)).toEqual(["Collapse item 1", "Duplicate item 1", "Remove item 1"]);
    });

    it("draws an actions cell even with clone and delete off, and draws nothing without the slot", () => {
        render(repeater({ tableColumns, deletable: false }));

        expect(labelled("Send invite")).toHaveLength(2);
        expect(wrapper.findAll("thead th").at(-1)?.text()).toBe("Actions");
        wrapper.unmount();

        const bare = repeater({ tableColumns, deletable: false });
        render({ ...bare, slots: { template: bare.slots?.template ?? [] } });

        expect(wrapper.findAll("thead th").map((th) => th.text())).not.toContain("Actions");
        expect(wrapper.find('[data-slot="oriel-item-actions"]').exists()).toBe(false);
    });

    it("builder blocks", () => {
        render(builder());

        expect(labelled("Send invite")).toHaveLength(2);
        expect(wrapper.findAll('[data-slot="oriel-builder-item-header"] [data-slot="oriel-item-actions"]')).toHaveLength(2);
    });

    it("an item added in the browser gets them too", async () => {
        render(repeater());

        await wrapper.get('[data-slot="oriel-repeater-add"]').trigger("click");
        await flushPromises();

        expect(labelled("Send invite")).toHaveLength(3);
    });

    it("keeps a coloured action's surface and ghosts an uncoloured one", () => {
        const node = repeater();
        render({ ...node, slots: { ...node.slots, "item-actions": [{ type: "action", props: { label: "Plain", action: "/p" } }, ACTIONS[1] as OrielNode] } });

        expect(labelled("Plain")[0]?.classes()).toContain("bg-transparent");
        expect(labelled("Remove access")[0]?.classes()).not.toContain("bg-transparent");
    });
});

describe("a click posts the field's rows and the item's position", () => {
    it("with method, url, state incl. __key, and sealed arguments, never _oriel_parents", async () => {
        render(repeater());

        await click("Send invite", 1);

        expect(hoisted.visit).not.toHaveBeenCalled();
        expect(hoisted.sent).toHaveLength(1);
        expect(hoisted.sent[0]).toEqual({
            method: "post",
            url: "/members/invite",
            data: {
                _oriel_item: {
                    field: "members",
                    index: 1,
                    state: [
                        { email: "ada@example.test", __key: 10 },
                        { email: "grace@example.test", __key: 11 },
                    ],
                },
                _oriel_arguments: "sealed-1",
            },
        });
        expect(hoisted.sent[0]?.data).not.toHaveProperty("_oriel_parents");
    });

    it("omits _oriel_arguments when the action has none", async () => {
        render(builder());
        const node = builder();
        wrapper.unmount();
        render({ ...node, slots: { ...node.slots, "item-actions": [{ type: "action", props: { label: "Plain", action: "/p" } }] } });

        await click("Plain");

        expect(hoisted.sent[0]?.data).not.toHaveProperty("_oriel_arguments");
        expect(hoisted.sent[0]?.data._oriel_item).toMatchObject({ field: "content", index: 0 });
    });

    it("a builder posts its stored {type, data} rows", async () => {
        render(builder());

        await click("Send invite", 1);

        expect(hoisted.sent[0]?.data._oriel_item).toEqual({
            field: "content",
            index: 1,
            state: [
                { type: "note", data: { text: "Welcome" } },
                { type: "note", data: { text: "Again" } },
            ],
        });
    });

    it("an item added in the browser posts its current position, with no record key", async () => {
        render(repeater());

        await wrapper.get('[data-slot="oriel-repeater-add"]').trigger("click");
        await flushPromises();
        await click("Send invite", 2);

        const item = hoisted.sent[0]?.data._oriel_item as { index: number; state: unknown[] };

        expect(item.index).toBe(2);
        expect(item.state).toHaveLength(3);
        expect(item.state[2]).not.toHaveProperty("__key");
    });

    it("a reordered item posts the position it holds now", async () => {
        render(repeater({ reorderableWithButtons: true }));

        await wrapper.get('[aria-label="Move item 2 up"]').trigger("click");
        await flushPromises();

        expect(inputs()).toEqual(["grace@example.test", "ada@example.test"]);

        await click("Send invite", 0);

        const item = hoisted.sent[0]?.data._oriel_item as { index: number; state: Array<{ email: string }> };

        expect(item.index).toBe(0);
        expect(item.state.map((row) => row.email)).toEqual(["grace@example.test", "ada@example.test"]);
    });
});

describe("the answer", () => {
    it("keeps an item by its record key wherever the answer moves it", async () => {
        const form = render(repeater({ collapsible: true }));

        await wrapper.get('[aria-label="Collapse item 1"]').trigger("click");
        hoisted.results.push({
            ok: true,
            data: { state: { members: [{ email: "grace@example.test", __key: 11 }, { email: "ada@example.test", __key: 10 }] } },
        });
        await click("Send invite", 1);

        expect(inputs()).toEqual(["grace@example.test", "ada@example.test"]);
        expect(wrapper.get('[aria-label="Collapse item 1"]').attributes("aria-expanded")).toBe("true");
        expect(wrapper.get('[aria-label="Expand item 2"]').attributes("aria-expanded")).toBe("false");
        expect(form.state.members).toEqual([{ email: "grace@example.test", __key: 11 }, { email: "ada@example.test", __key: 10 }]);
    });

    it("never hands a removed row's record key to the row that took its place", async () => {
        const form = render(repeater());

        hoisted.results.push({ ok: true, data: { state: { members: [{ email: "grace@example.test", __key: 11 }] } } });
        await click("Send invite", 0);
        await wrapper.get('input').setValue("grace edited");

        expect(form.state.members).toEqual([{ email: "grace edited", __key: 11 }]);
    });

    it("treats a row with no key as a new item, and a keyless list keeps each position's collapsed state", async () => {
        const keyless = repeater({ collapsible: true });
        keyless.children?.forEach((child) => delete child.props?.recordKey);
        const form = render(keyless);

        await wrapper.get('[aria-label="Collapse item 1"]').trigger("click");
        hoisted.results.push({ ok: true, data: { state: { members: [{ email: "new-a@example.test" }, { email: "new-b@example.test" }] } } });
        await click("Send invite", 1);

        expect(inputs()).toEqual(["new-a@example.test", "new-b@example.test"]);
        expect(form.state.members).toEqual([{ email: "new-a@example.test" }, { email: "new-b@example.test" }]);
        expect(wrapper.get('[aria-label="Expand item 1"]').attributes("aria-expanded")).toBe("false");

        hoisted.results.push({ ok: true, data: { state: { members: [{ email: "only@example.test", __key: 99 }] } } });
        await click("Send invite", 0);

        expect(form.state.members).toEqual([{ email: "only@example.test", __key: 99 }]);
    });

    it("draws a block of another type with that type's own fields after the answer moves it", async () => {
        const typed = (type: string, name: string, label: string, value?: string): OrielNode => ({
            type: "builder-item",
            props: { blockType: type, label: type },
            children: [{ type: "text-input", props: { name, label, ...(value === undefined ? {} : { default: value }) } }],
        });
        const node: OrielNode = {
            type: "builder",
            props: { name: "content", label: "Content", addActionLabel: "Add block" },
            slots: {
                template: [typed("note", "content.*.data.text", "Text"), typed("quote", "content.*.data.cite", "Cite")],
                "item-actions": [ACTIONS[0] as OrielNode],
            },
            children: [typed("note", "content.0.data.text", "Text", "One"), typed("note", "content.1.data.text", "Text", "Two")],
        };
        render(node);

        hoisted.results.push({
            ok: true,
            data: { state: { content: [{ type: "quote", data: { cite: "Ada" } }, { type: "note", data: { text: "Two" } }] } },
        });
        await click("Send invite", 1);

        const items = wrapper.findAll('[data-slot="oriel-builder-item"]');

        expect(items[0]?.text()).toContain("Cite");
        expect(items[0]?.text()).not.toContain("Text");
        expect(items[1]?.text()).toContain("Text");
    });

    it("does not apply an answer to a list the reader changed while it was on its way", async () => {
        const form = render(repeater());
        hoisted.hold = true;

        await click("Send invite", 0);
        await wrapper.get('input').setValue("typed meanwhile");
        hoisted.release[0]?.({ ok: true, data: { state: { members: [{ email: "answer@example.test", __key: 10 }] } } });
        await flushPromises();

        expect(inputs()).toEqual(["typed meanwhile", "grace@example.test"]);
        expect((form.state.members as unknown[]).length).toBe(2);
    });

    it("retires the field's earlier errors before it reads a new answer against its own order", async () => {
        const form = render(repeater());
        form.errors["members.0.email"] = "from an earlier submit";
        hoisted.hold = true;

        await click("Send invite", 1);

        expect(form.errors).toEqual({});
        hoisted.release[0]?.({ ok: true, data: {} });
        await flushPromises();
    });

    it("hands the answer's notifications to the inline bag", async () => {
        render(repeater());
        hoisted.results.push({ ok: true, data: { oriel: { notifications: [{ id: "n1", title: "Invite sent" }] } } });

        await click("Send invite", 0);

        expect(inlineNotifications().value.map((n) => n.title)).toEqual(["Invite sent"]);
    });

    it("drops the record key of an answer row that carries none", async () => {
        const form = render(repeater());
        hoisted.results.push({ ok: true, data: { state: { members: [{ email: "new@example.test" }] } } });

        await click("Send invite", 0);

        expect(form.state.members).toEqual([{ email: "new@example.test" }]);
    });

    it("clears this field's errors on success", async () => {
        const form = render(repeater());
        form.errors["members.0.email"] = "Stale";
        await flushPromises();

        await click("Send invite");

        expect(form.errors).toEqual({});
    });

    it("a 422 lands on the item that held that position when the request left, even after a reorder", async () => {
        const form = render(repeater({ reorderableWithButtons: true }));
        hoisted.hold = true;

        await click("Send invite", 1);
        await wrapper.get('[aria-label="Move item 2 up"]').trigger("click");
        await flushPromises();

        hoisted.release[0]?.({
            ok: false,
            failure: { kind: "validation", status: 422, body: { errors: { "members.1.email": ["Grace is bad"] } } },
        });
        await flushPromises();

        expect(form.errors).toEqual({ "members.1.email": "Grace is bad" });
        expect(itemOf("grace@example.test")?.text()).toContain("Grace is bad");
        expect(itemOf("ada@example.test")?.text()).not.toContain("Grace is bad");
    });

    it.each([
        ["403", { kind: "forbidden", status: 403 }, true],
        ["419", { kind: "expired", status: 419 }, true],
        ["429", { kind: "throttled", status: 429 }, true],
        ["404", { kind: "fatal", status: 404 }, true],
        ["409", { kind: "fatal", status: 409 }, true],
        ["500", { kind: "fatal", status: 500 }, false],
        ["offline", { kind: "offline" }, false],
    ])("%s leaves the rows untouched (toast: %s)", async (_name, failure, toasts) => {
        const form = render(repeater());
        const before = JSON.stringify(form.state.members);
        hoisted.results.push({ ok: false, failure });

        await click("Send invite");

        expect(hoisted.sent).toHaveLength(1);
        expect(JSON.stringify(form.state.members)).toBe(before);
        expect(inputs()).toEqual(["ada@example.test", "grace@example.test"]);
        expect(hoisted.toastWarning).toHaveBeenCalledTimes(toasts ? 1 : 0);
    });
});

describe("a refusal that carried its own toast", () => {
    it.each([
        ["403", "forbidden"],
        ["404", "fatal"],
    ])("a %s leaves the rows untouched and speaks that toast alone", async (status, kind) => {
        render(repeater());
        hoisted.results.push({
            ok: false,
            failure: { kind, status: Number(status), body: { oriel: { notifications: [{ id: "n", title: "Not yours", status: "danger" }] } } },
        });

        await click("Send invite");

        expect(inlineNotifications().value.map((entry) => entry.title)).toEqual(["Not yours"]);
        expect(hoisted.toastWarning).not.toHaveBeenCalled();
    });
});

// D40: the server's toast alone, a throttle included. Only an expired session speaks over it.
describe("a throttled or expired item action", () => {
    it.each([
        ["a bare 429", "throttled", 429, false, ["Too many requests. Wait a moment and try again."]],
        ["a 429 with a server toast", "throttled", 429, true, []],
        ["a bare 419", "expired", 419, false, ["Your session has expired. Reload the page and try again."]],
        ["a 419 with a server toast", "expired", 419, true, ["Your session has expired. Reload the page and try again."]],
    ])("answers %s with the client's own toasts %j", async (_name, kind, status, withToast, spoken) => {
        render(repeater());
        hoisted.results.push({
            ok: false,
            failure: { kind, status, body: withToast ? { oriel: { notifications: [{ id: "n", title: "From the server", status: "danger" }] } } : {} },
        });

        await click("Send invite");

        expect(hoisted.toastWarning.mock.calls.map(([message]) => message)).toEqual(spoken);
        expect(inlineNotifications().value.map((entry) => entry.title)).toEqual(withToast ? ["From the server"] : []);
    });
});

describe("one request in flight per field", () => {
    it("a click while one is in flight sends nothing, and the next after it settles does", async () => {
        render(repeater());
        hoisted.hold = true;

        await click("Send invite", 0);
        await click("Send invite", 1);
        await click("Remove access", 1);

        expect(hoisted.sent).toHaveLength(1);
        expect(labelled("Send invite")[0]?.attributes("disabled")).toBeDefined();

        hoisted.hold = false;
        hoisted.release[0]?.({ ok: true, data: {} });
        await flushPromises();
        await click("Send invite", 1);

        expect(hoisted.sent).toHaveLength(2);
        expect((hoisted.sent[1]?.data._oriel_item as { index: number }).index).toBe(1);
    });
});

describe("confirmation", () => {
    const dialogButton = (slot: string) => document.body.querySelector(`[data-slot="alert-dialog-${slot}"]`) as HTMLElement | null;

    it("asks first, posts nothing on cancel, and posts non-navigating on confirm", async () => {
        render(repeater());

        await click("Remove access", 1);

        expect(dialogButton("content")).not.toBeNull();
        expect(hoisted.sent).toHaveLength(0);

        dialogButton("cancel")?.click();
        await flushPromises();

        expect(hoisted.sent).toHaveLength(0);

        await click("Remove access", 1);
        dialogButton("action")?.click();
        await flushPromises();

        expect(hoisted.visit).not.toHaveBeenCalled();
        expect(hoisted.sent).toHaveLength(1);
        expect(hoisted.sent[0]).toMatchObject({ method: "patch", url: "/members/revoke" });
        expect((hoisted.sent[0]?.data._oriel_item as { index: number }).index).toBe(1);
    });
});

describe("a disabled field", () => {
    it("renders the actions disabled and fires nothing; the enabled field fires", async () => {
        render(repeater({}, ["ada@example.test"]));
        await click("Send invite");
        expect(hoisted.sent).toHaveLength(1);
        wrapper.unmount();

        render(repeater({ disabled: true }));

        expect(labelled("Send invite")[0]?.attributes("disabled")).toBeDefined();

        await click("Send invite");

        expect(hoisted.sent).toHaveLength(1);
    });
});

describe("an action outside an item", () => {
    it("still navigates through router.visit", async () => {
        wrapper = mount(OrielAction, { props: { node: { type: "action", props: { label: "Go", action: "/go" } } } });

        await wrapper.get("button").trigger("click");

        expect(hoisted.visit).toHaveBeenCalledOnce();
        expect(hoisted.visit.mock.calls[0]?.[0]).toBe("/go");
        expect(hoisted.sent).toHaveLength(0);
    });
});

describeWithFixtures("the shipped fixtures", () => {
    it.each([
        ["nodes/repeater-item-actions.json", "Send invite", 2],
        ["nodes/builder-item-actions.json", "Pin block", 1],
    ])("%s renders its actions in every item", (path, label, count) => {
        render(loadFixture<OrielNode>(path));

        expect(labelled(label)).toHaveLength(count);
    });
});

/**
 * Keys past 2^53, as Inertia revives them under the host's `preserve_big_integers`: a BigInt in the
 * item's props and in the answer. The row must keep its exact key through the post and the answer.
 */
describe("record keys past 2^53", () => {
    const first = 9007199254740993n;
    const second = 9223372036854775806n;

    function bigRepeater(): OrielNode {
        const node = repeater({ collapsible: true });

        node.children = (node.children ?? []).map((child, index) => ({ ...child, props: { recordKey: index === 0 ? first : second } }));

        return node;
    }

    it("posts each row's exact key", async () => {
        render(bigRepeater());

        await click("Send invite", 1);

        expect(hoisted.sent).toHaveLength(1);
        expect((hoisted.sent[0]?.data._oriel_item as { state: unknown[] }).state).toEqual([
            { email: "ada@example.test", __key: first },
            { email: "grace@example.test", __key: second },
        ]);
    });

    it("keeps an item by its exact key wherever the answer moves it", async () => {
        const form = render(bigRepeater());

        await wrapper.get('[aria-label="Collapse item 1"]').trigger("click");
        hoisted.results.push({
            ok: true,
            data: { state: { members: [{ email: "grace@example.test", __key: second }, { email: "ada@example.test", __key: first }] } },
        });
        await click("Send invite", 1);

        expect(inputs()).toEqual(["grace@example.test", "ada@example.test"]);
        expect(wrapper.get('[aria-label="Collapse item 1"]').attributes("aria-expanded")).toBe("true");
        expect(wrapper.get('[aria-label="Expand item 2"]').attributes("aria-expanded")).toBe("false");
        expect(form.state.members).toEqual([{ email: "grace@example.test", __key: second }, { email: "ada@example.test", __key: first }]);
    });
});
