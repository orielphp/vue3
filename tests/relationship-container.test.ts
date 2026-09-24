import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { reactive } from "vue";

const hoisted = vi.hoisted(() => ({
    submitted: [] as unknown[],
    sent: [] as Array<{ method: string; url: string; data: unknown }>,
}));

// A stub form that builds its data the way Inertia's does, `set(carry, key,
// get(this, key))` in `@inertiajs/vue3`'s useForm, so a dotted field name
// arrives NESTED; and applies its transform on submit, so the body the server
// receives is what is asserted.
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
            data: () => {
                const carry: Record<string, unknown> = {};

                for (const key of keys) {
                    const segments = key.split(".");
                    let node = carry;

                    for (const segment of segments.slice(0, -1)) {
                        node = (node[segment] ??= {}) as Record<string, unknown>;
                    }

                    node[segments[segments.length - 1]!] = (form as Record<string, unknown>)[key];
                }

                return carry;
            },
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
 * ADR-0104, the renderer half: a container bound to a relation names its fields
 * under the relation (`team.name`), and Inertia's own form data nests a dotted
 * name, so they are posted as ONE nested object, the shape Laravel validates. A
 * reactive form posts only the fields it draws, and that filter must look INTO a
 * nested object: filtering its top-level keys by field name dropped every dotted
 * field, relation containers included.
 */
function memberForm(extra: Record<string, unknown> = {}): OrielNode {
    return {
        type: "form",
        props: { action: "/members/1", submitLabel: "Save", ...extra },
        children: [
            { type: "text-input", props: { name: "name", label: "Name", default: "Ada" } },
            {
                type: "section",
                props: { heading: "Team" },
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
    it("keeps its drawn fields, and only those, when a reactive form filters its body to what it draws", async () => {
        const node = memberForm({ reactive: "/members/1/_oriel/reactive" });
        const section = node.children![1]!;
        const grid = section.children![0]!;
        const liveName: OrielNode = { ...grid, children: [{ type: "text-input", props: { name: "team.name", label: "Team name", default: "Platform", live: true } }] };

        node.children = [node.children![0]!, { ...section, children: [liveName, section.children![1]!] }];

        // The form's own answer hides the slug, as its condition would.
        const answer: OrielNode = { ...node, children: [node.children[0]!, { ...section, children: [liveName] }] };
        const { router } = await import("@inertiajs/vue3");

        vi.mocked(router.post).mockImplementation((_url, _body, options) => {
            options?.onStart?.({} as never);
            options?.onBeforeUpdate?.({ props: { formScope: answer } } as never);
            options?.onFinish?.({} as never);
        });

        const wrapper = mount(OrielNodeRenderer, { props: { node }, attachTo: document.body });
        const input = wrapper.findAll("input").find((element) => (element.element as HTMLInputElement).value === "Platform")!;

        await input.setValue("Core");
        await input.trigger("input");
        await vi.waitFor(() => expect(router.post).toHaveBeenCalled());
        await flushPromises();

        expect(wrapper.text()).not.toContain("Slug");

        await wrapper.find("form").trigger("submit");
        await flushPromises();

        expect(hoisted.submitted).toEqual([{ name: "Ada", team: { name: "Core" } }]);
    });

    it("posts its fields as one object under its path, and the rest as they are", async () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: memberForm() }, attachTo: document.body });

        await wrapper.find("form").trigger("submit");
        await flushPromises();

        expect(hoisted.submitted).toEqual([{ name: "Ada", team: { name: "Platform", slug: "platform" } }]);
    });

    it("posts a dotted field outside any relation container nested too, as Inertia always has", async () => {
        const node: OrielNode = {
            type: "form",
            props: { action: "/x", submitLabel: "Save" },
            children: [{ type: "text-input", props: { name: "meta.code", label: "Code", default: "X" } }],
        };
        const wrapper = mount(OrielNodeRenderer, { props: { node }, attachTo: document.body });

        await wrapper.find("form").trigger("submit");
        await flushPromises();

        expect(hoisted.submitted).toEqual([{ meta: { code: "X" } }]);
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
