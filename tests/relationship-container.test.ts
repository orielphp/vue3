import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { reactive } from "vue";

const hoisted = vi.hoisted(() => ({
    submitted: [] as unknown[],
    sent: [] as Array<{ method: string; url: string; data: unknown }>,
}));

// A stub form that applies its transform on submit, the way Inertia's does, so
// the body the server receives is what is asserted.
vi.mock("@inertiajs/vue3", () => ({
    router: { post: vi.fn(), reload: vi.fn(), visit: vi.fn(), get: vi.fn() },
    usePage: () => ({ props: {} }),
    useForm: (_method: string, _url: string, data: Record<string, unknown>) => {
        const keys = Object.keys(data);
        let transform = (value: Record<string, unknown>): Record<string, unknown> => value;
        const form = reactive({
            ...data,
            errors: {} as Record<string, string>,
            processing: false,
            transform: (callback: (value: Record<string, unknown>) => Record<string, unknown>) => {
                transform = callback;
            },
            defaults: () => {},
            data: () => Object.fromEntries(keys.map((key) => [key, (form as Record<string, unknown>)[key]])),
            setError: () => {},
            clearErrors: () => {},
            validate: () => {},
            submit() {
                hoisted.submitted.push(transform(form.data()));
            },
            reset: () => {},
            setValidationTimeout: () => {},
        });

        return form;
    },
    http: { getClient: () => ({ request: () => Promise.resolve({ status: 200, data: "[]", headers: {} }) }) },
}));

vi.mock("@/lib/nonVisit", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@/lib/nonVisit")>();

    return {
        ...actual,
        sendJson: (method: string, url: string, data: unknown) => {
            hoisted.sent.push({ method, url, data });

            return Promise.resolve({ ok: true, data: {} });
        },
    };
});

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

/**
 * ADR-0104, the renderer half: a container bound to a relation carries its
 * path as `statePath`, its fields are named under it (`team.name`), and they are
 * posted as ONE nested object. Laravel's validator escapes a dot in a body key,
 * so a flat `team.name` key never reaches the `team.name` rule.
 */
function memberForm(extra: Record<string, unknown> = {}): OrielNode {
    return {
        type: "form",
        props: { action: "/members/1", submitLabel: "Save", ...extra },
        children: [
            { type: "text-input", props: { name: "name", label: "Name", default: "Ada" } },
            {
                type: "section",
                props: { heading: "Team", statePath: "team" },
                children: [
                    { type: "grid", props: { columns: 2 }, children: [{ type: "text-input", props: { name: "team.name", label: "Team name", default: "Platform" } }] },
                    { type: "text-input", props: { name: "team.slug", label: "Slug", default: "platform" } },
                ],
            },
        ],
    };
}

beforeEach(() => {
    hoisted.submitted = [];
    hoisted.sent = [];
});

describe("a container bound to a relation", () => {
    it("posts its fields as one object under its path, and the rest as they are", async () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: memberForm() }, attachTo: document.body });

        await wrapper.find("form").trigger("submit");
        await flushPromises();

        expect(hoisted.submitted).toEqual([{ name: "Ada", team: { name: "Platform", slug: "platform" } }]);
    });

    it("posts a form holding none exactly as before", async () => {
        // The positive control: a dotted field name outside any relation
        // container is left flat, as it always was.
        const node: OrielNode = {
            type: "form",
            props: { action: "/x", submitLabel: "Save" },
            children: [{ type: "text-input", props: { name: "meta.code", label: "Code", default: "X" } }],
        };
        const wrapper = mount(OrielNodeRenderer, { props: { node }, attachTo: document.body });

        await wrapper.find("form").trigger("submit");
        await flushPromises();

        expect(hoisted.submitted).toEqual([{ "meta.code": "X" }]);
    });

    it("sends the same nested body on a save that does not navigate (ADR-0068)", async () => {
        const node = memberForm({ save: { url: "/members/1/save" } });

        node.children!.push({ type: "toggle", props: { name: "active", label: "Active", savesOnChange: true } });

        const wrapper = mount(OrielNodeRenderer, { props: { node }, attachTo: document.body });

        await wrapper.find('[role="switch"]').trigger("click");
        await flushPromises();

        expect(hoisted.sent).toHaveLength(1);
        expect(hoisted.sent[0]!.data).toEqual({ name: "Ada", team: { name: "Platform", slug: "platform" }, active: true });
    });
});
