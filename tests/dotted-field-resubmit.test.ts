import { router } from "@inertiajs/core";
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import { nextTick } from "vue";

const hoisted = vi.hoisted(() => ({
    forms: [] as Array<Record<string, unknown> & { errors: Record<string, string>; setError: (key: string, value: string) => void }>,
    results: [] as unknown[],
    sent: [] as unknown[],
}));

// Inertia's REAL useForm, not a stub: the defect lives in what it does with its
// defaults after a successful submit, so a stub would only prove the stub. Only
// the page and the http client are hermetic; the visit itself is answered by a
// spy on core's router, which is the instance useForm submits through.
vi.mock("@inertiajs/vue3", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@inertiajs/vue3")>();

    return {
        ...actual,
        useForm: ((...args: Parameters<typeof actual.useForm>) => {
            const form = actual.useForm(...args);
            hoisted.forms.push(form as never);

            return form;
        }) as typeof actual.useForm,
        usePage: () => ({ props: {} }),
        http: { getClient: () => ({ request: () => Promise.resolve({ status: 200, data: "[]", headers: {} }) }) },
    };
});

vi.mock("@/lib/nonVisit", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@/lib/nonVisit")>();

    return {
        ...actual,
        sendJson: (_method: string, _url: string, data: unknown) => {
            hoisted.sent.push(structuredClone(data));

            return Promise.resolve(hoisted.results.shift() ?? { ok: true, data: {} });
        },
    };
});

vi.mock("vue-sonner", () => ({ toast: { warning: vi.fn(), error: vi.fn(), success: vi.fn() } }));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

afterEach(() => {
    vi.restoreAllMocks();
    hoisted.forms.length = 0;
    hoisted.results.length = 0;
    hoisted.sent.length = 0;
});

async function settle(): Promise<void> {
    await nextTick();
    await flushPromises();
    await nextTick();
}

function memberForm(extra: Record<string, unknown> = {}): OrielNode {
    return {
        type: "form",
        props: { action: "/members/1", method: "put", submitLabel: "Save", ...extra },
        children: [
            { type: "text-input", props: { name: "name", label: "Name", default: "Ada" } },
            { type: "fieldset", props: { label: "Team" }, children: [{ type: "text-input", props: { name: "team.name", label: "Team name", default: "Platform" } }] },
        ],
    };
}

/**
 * ADR-0104 rule 6, found live: after a successful submit Inertia replaces the
 * form's defaults with `data()`, which NESTS a dotted name, so its key set lost
 * `team.name` and gained `team`, a key the form holds nothing under. The next
 * submit posted `{"name": ...}` alone and the team's rename was silently dropped.
 */
describe("a dotted field after a successful submit", () => {
    it.each([
        ["a plain form", {}],
        ["a reactive form", { reactive: "/members/1/_oriel/reactive" }],
    ])("is still posted on the next submit, in %s", async (_label, extra) => {
        const bodies: unknown[] = [];

        vi.spyOn(router, "put").mockImplementation((_url, data, options) => {
            bodies.push(structuredClone(data));
            options?.onStart?.({} as never);
            void Promise.resolve(options?.onSuccess?.({ props: {} } as never)).then(() => options?.onFinish?.({} as never));
        });

        const wrapper = mount(OrielNodeRenderer, { props: { node: memberForm(extra) }, attachTo: document.body });
        const team = wrapper.findAll("input").find((element) => (element.element as HTMLInputElement).value === "Platform")!;

        await team.setValue("Platform live");
        await wrapper.find("form").trigger("submit");
        await flushPromises();

        await team.setValue("Platform");
        await wrapper.find("form").trigger("submit");
        await flushPromises();

        expect(bodies).toEqual([
            { name: "Ada", team: { name: "Platform live" } },
            { name: "Ada", team: { name: "Platform" } },
        ]);

        wrapper.unmount();
    });
});

/**
 * The save that does not navigate (ADR-0068) reads what it sent back per field,
 * to know what the server now holds, which errors it answered, and what to put
 * back on a refusal. The body nests a dotted name, so reading it by top-level key
 * found nothing under `team.active` and a relation container's field was never
 * rolled back nor its error retired.
 */
describe("a dotted field on a save that does not navigate", () => {
    function savableTeam(): OrielNode {
        return {
            type: "form",
            props: { action: "/members/1", save: { url: "/members/1/save" }, submitLabel: "Save" },
            children: [
                { type: "text-input", props: { name: "name", label: "Name", default: "Ada" } },
                {
                    type: "fieldset",
                    props: { label: "Team" },
                    children: [
                        { type: "text-input", props: { name: "team.name", label: "Team name", default: "Platform" } },
                        { type: "toggle", props: { name: "team.active", label: "Active", savesOnChange: true } },
                    ],
                },
            ],
        };
    }

    it("puts a refused change back to what the server still holds", async () => {
        hoisted.results.push({ ok: false, failure: { kind: "forbidden", status: 403, body: {} } });

        const wrapper = mount(OrielNodeRenderer, { props: { node: savableTeam() }, attachTo: document.body });
        const toggle = wrapper.find('[role="switch"]');

        expect(toggle.attributes("aria-checked")).toBe("false");

        await toggle.trigger("click");
        await settle();

        expect(hoisted.sent).toEqual([{ name: "Ada", team: { name: "Platform", active: true } }]);
        expect(wrapper.find('[role="switch"]').attributes("aria-checked")).toBe("false");

        wrapper.unmount();
    });

    // The toggle's own error would go on the edit alone (retire-on-edit), so the one
    // asserted is a field the save CARRIED and the reader never touched.
    // A field a reactive answer reveals joins the form's names, so what a save
    // carried for it is known: accepted, it becomes what the server holds, and
    // a later refusal puts that back.
    it("rolls a revealed dotted field back to the value its last accepted save carried", async () => {
        const node: OrielNode = {
            type: "form",
            props: { action: "/members/1", save: { url: "/members/1/save" }, reactive: "/members/1/_oriel/reactive", submitLabel: "Save" },
            children: [{ type: "text-input", props: { name: "kind", label: "Kind", live: true } }],
        };
        const answer: OrielNode = {
            ...node,
            children: [
                node.children![0]!,
                { type: "fieldset", props: { label: "Team" }, children: [{ type: "toggle", props: { name: "team.active", label: "Active", savesOnChange: true } }] },
            ],
        };

        vi.spyOn(router, "post").mockImplementation((_url, _data, options) => {
            options?.onStart?.({} as never);
            options?.onBeforeUpdate?.({ props: { formScope: answer } } as never);
            options?.onFinish?.({} as never);
        });

        const wrapper = mount(OrielNodeRenderer, { props: { node }, attachTo: document.body });

        await wrapper.find("input").setValue("staff");
        await wrapper.find("input").trigger("input");
        await vi.waitFor(() => expect(wrapper.find('[role="switch"]').exists()).toBe(true));

        await wrapper.find('[role="switch"]').trigger("click");
        await settle();

        hoisted.results.push({ ok: false, failure: { kind: "forbidden", status: 403, body: {} } });
        await wrapper.find('[role="switch"]').trigger("click");
        await settle();

        expect(hoisted.sent).toEqual([
            { kind: "staff", team: { active: true } },
            { kind: "staff", team: { active: false } },
        ]);
        expect(wrapper.find('[role="switch"]').attributes("aria-checked")).toBe("true");

        wrapper.unmount();
    });

    it("retires the error an accepted save answered on a field it carried", async () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: savableTeam() }, attachTo: document.body });
        const form = hoisted.forms[hoisted.forms.length - 1]!;

        form.setError("team.name", "Not allowed yet.");
        await nextTick();
        expect(wrapper.text()).toContain("Not allowed yet.");

        await wrapper.find('[role="switch"]').trigger("click");
        await settle();

        expect(hoisted.sent).toHaveLength(1);
        expect(wrapper.text()).not.toContain("Not allowed yet.");

        wrapper.unmount();
    });
});
