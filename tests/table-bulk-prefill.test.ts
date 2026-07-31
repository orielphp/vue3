import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";

// ADR-0050 D1, and standing rule 9: what this feature DOES is issue a particular
// GET, so the assertions are about the request, not about the DOM the server
// could produce identically either way. The prefill fetch is spied through the
// same Inertia http client seam OrielModal uses, so the url asserted here is the
// url the client would really put on the wire.
const hoisted = vi.hoisted(() => ({
    httpGet: vi.fn((_url: string) => Promise.resolve<Record<string, unknown>>({})),
    visit: vi.fn(),
    forms: [] as { data: () => Record<string, unknown> }[],
}));

vi.mock("vue-sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

vi.mock("@inertiajs/vue3", async () => {
    const { makeStubForm } = await import("./oriel-form-stub");

    return {
        router: { visit: (...args: unknown[]) => hoisted.visit(...args) },
        http: {
            getClient: () => ({
                request: ({ url }: { url: string }) =>
                    hoisted.httpGet(url).then((data: unknown) => ({ status: 200, data: JSON.stringify(data), headers: {} })),
            }),
        },
        usePage: () => ({ props: {} }),
        useForm: (method: string, url: string, data: Record<string, unknown>) => {
            const form = makeStubForm(method, url, data);
            hoisted.forms.push(form);

            return form;
        },
    };
});

import { h } from "vue";
import type { OrielNode } from "@/index";
import { OrielModalHost, useOrielModals } from "@/index";
import { resolveBulkPrefillUrl } from "@/composables/orielModals";
import OrielBulkAction from "@/components/table/OrielBulkAction.vue";
import type { SelectionPayload } from "@/composables/orielSelection";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

const modals = useOrielModals();

/** A bulk action with a form and the ADR-0018 A4 prefill marker. */
function prefillingBulkAction(prefill: boolean | string = true): OrielNode {
    return {
        type: "bulk-action",
        props: {
            label: "Change role",
            action: "/users/change-role",
            modal: { heading: "Change role", prefill },
        },
        children: [{ type: "text-input", props: { name: "role" } }],
    };
}

/**
 * The button AND the modal host, because the click only pushes onto the modal
 * stack and it is the host's OrielModal that owns the prefill fetch. Mounting
 * one without the other would observe no request at all and pass the
 * no-request tests for the wrong reason.
 */
function mountBulkAction(node: OrielNode, payload: SelectionPayload) {
    return mount(
        {
            setup() {
                return () => [
                    h(OrielBulkAction, { node, payload: () => payload, count: 2 }),
                    h(OrielModalHost),
                ];
            },
        },
        { attachTo: document.body },
    );
}

beforeEach(() => {
    hoisted.httpGet.mockClear();
    hoisted.httpGet.mockImplementation(() => Promise.resolve({}));
    hoisted.visit.mockReset();
    hoisted.forms.length = 0;
    modals.closeAll();
    window.history.replaceState({}, "", "/users");
});

describe("the bulk prefill url", () => {
    it("carries an explicit record list, one parameter per key", () => {
        const url = resolveBulkPrefillUrl(prefillingBulkAction(), { mode: "explicit", records: ["7", "9"] });

        expect(url).toBe("/users/change-role?mode=explicit&records%5B%5D=7&records%5B%5D=9");

        // Decoded, so the shape a Laravel request sees is legible in the test.
        const params = new URL(url!, "http://localhost").searchParams;
        expect(params.get("mode")).toBe("explicit");
        expect(params.getAll("records[]")).toEqual(["7", "9"]);
        expect(params.getAll("deselected[]")).toEqual([]);
    });

    // The mode that distinguishes this feature: a selection of any size travels
    // as a fixed handful of parameters, because it is described by its exceptions.
    it("carries select-all-matching as a mode and an except-list", () => {
        const url = resolveBulkPrefillUrl(prefillingBulkAction(), { mode: "all", deselected: ["3"] });

        const params = new URL(url!, "http://localhost").searchParams;
        expect(params.get("mode")).toBe("all");
        expect(params.getAll("deselected[]")).toEqual(["3"]);
        expect(params.getAll("records[]")).toEqual([]);
    });

    it("carries an empty except-list when nothing is deselected, so all mode is unambiguous", () => {
        const params = new URL(
            resolveBulkPrefillUrl(prefillingBulkAction(), { mode: "all", deselected: [] })!,
            "http://localhost",
        ).searchParams;

        expect(params.get("mode")).toBe("all");
        expect(params.getAll("deselected[]")).toEqual([]);
    });

    // The table's own state rides along exactly as it does on the bulk POST, so
    // the server resolves the selection against the rows the reader is looking at.
    it("inherits the page query string, so the server sees the same search and filters", () => {
        window.history.replaceState({}, "", "/users?search=ada&filter%5Brole%5D=admin&page=2");

        const params = new URL(
            resolveBulkPrefillUrl(prefillingBulkAction(), { mode: "all", deselected: ["3"] })!,
            "http://localhost",
        ).searchParams;

        expect(params.get("search")).toBe("ada");
        expect(params.get("filter[role]")).toBe("admin");
        expect(params.get("mode")).toBe("all");
    });

    it("lets the prefill url's own parameter win over an inherited one", () => {
        window.history.replaceState({}, "", "/users?search=ada");

        const params = new URL(
            resolveBulkPrefillUrl(prefillingBulkAction("/users/change-role/prefill?search=grace"), {
                mode: "explicit",
                records: ["7"],
            })!,
            "http://localhost",
        ).searchParams;

        expect(params.get("search")).toBe("grace");
    });

    it("uses a custom prefill url when the marker is a string", () => {
        const url = resolveBulkPrefillUrl(prefillingBulkAction("/users/role-defaults"), {
            mode: "explicit",
            records: ["7"],
        });

        expect(url?.startsWith("/users/role-defaults?")).toBe(true);
    });

    // The zero-fetch default (ADR-0018 A2) is unchanged: no marker, no request.
    // The positive control for this suppression is every test above.
    it("returns nothing when the action declares no prefill", () => {
        const node: OrielNode = {
            type: "bulk-action",
            props: { label: "Change role", action: "/users/change-role", modal: { heading: "Change role" } },
            children: [{ type: "text-input", props: { name: "role" } }],
        };

        expect(resolveBulkPrefillUrl(node, { mode: "explicit", records: ["7"] })).toBeUndefined();
    });
});

describe("a prefilling bulk action end to end", () => {
    it("issues exactly one GET carrying the selection when its modal opens", async () => {
        const wrapper = mountBulkAction(prefillingBulkAction(), { mode: "explicit", records: ["7", "9"] });

        await wrapper.get('[data-slot="bulk-action"]').trigger("click");
        await flushPromises();

        expect(hoisted.httpGet).toHaveBeenCalledTimes(1);

        const params = new URL(hoisted.httpGet.mock.calls[0]![0], "http://localhost").searchParams;
        expect(params.get("mode")).toBe("explicit");
        expect(params.getAll("records[]")).toEqual(["7", "9"]);

        // A prefill is a READ. Opening the modal must not visit anything.
        expect(hoisted.visit).not.toHaveBeenCalled();

        wrapper.unmount();
    });

    it("issues the except-mode GET from the same click path", async () => {
        const wrapper = mountBulkAction(prefillingBulkAction(), { mode: "all", deselected: ["3"] });

        await wrapper.get('[data-slot="bulk-action"]').trigger("click");
        await flushPromises();

        const params = new URL(hoisted.httpGet.mock.calls[0]![0], "http://localhost").searchParams;
        expect(params.get("mode")).toBe("all");
        expect(params.getAll("deselected[]")).toEqual(["3"]);

        wrapper.unmount();
    });

    it("makes no request at all for a bulk form with no prefill marker", async () => {
        const node: OrielNode = {
            type: "bulk-action",
            props: { label: "Change role", action: "/users/change-role", modal: { heading: "Change role" } },
            children: [{ type: "text-input", props: { name: "role" } }],
        };

        const wrapper = mountBulkAction(node, { mode: "explicit", records: ["7"] });

        await wrapper.get('[data-slot="bulk-action"]').trigger("click");
        await flushPromises();

        expect(hoisted.httpGet).not.toHaveBeenCalled();

        wrapper.unmount();
    });

    // ADR-0050 D2: Oriel owns no merge. A key the endpoint OMITS is how "these
    // records disagree" is said, and it must land on the field's own default
    // rather than on anything the prefill invented. This is the client half of
    // that contract; the resolution half is pinned in the core suite.
    it("leaves a field the prefill omits at its default, which is the differing-values contract", async () => {
        hoisted.httpGet.mockImplementation(() => Promise.resolve({ role: "admin" }));

        const node: OrielNode = {
            type: "bulk-action",
            props: {
                label: "Change role",
                action: "/users/change-role",
                modal: { heading: "Change role", prefill: true },
            },
            children: [
                { type: "text-input", props: { name: "role" } },
                { type: "text-input", props: { name: "title" } },
            ],
        };

        const wrapper = mountBulkAction(node, { mode: "explicit", records: ["7", "9"] });

        await wrapper.get('[data-slot="bulk-action"]').trigger("click");
        await flushPromises();

        // Asserted on the form's own state rather than on rendered input values,
        // because the Inertia form here is the shared stub and does not bind to
        // the DOM. The state is where the contract lives anyway: `role` carries
        // the prefilled value and `title`, which the endpoint omitted, carries
        // the text-input registry default. The rendered half is pinned in the
        // playground browser suite.
        const data = hoisted.forms.at(-1)!.data();

        expect(data.role).toBe("admin");
        expect(data.title).toBe("");

        wrapper.unmount();
    });

    // The error-bag lifecycle against a prefilled value. A prefill is applied
    // ONCE, into the form's initial data, so it is not a live source that could
    // re-assert itself over a verdict: after a rejected submit the prefilled
    // value and the error on the same field coexist, and the reader sees what was
    // rejected rather than a field silently reset to the server's suggestion.
    it("keeps a prefilled value beside the error a rejected submit put on it", async () => {
        hoisted.httpGet.mockImplementation(() => Promise.resolve({ role: "admin" }));

        const wrapper = mountBulkAction(prefillingBulkAction(), { mode: "explicit", records: ["7", "9"] });

        await wrapper.get('[data-slot="bulk-action"]').trigger("click");
        await flushPromises();

        const form = hoisted.forms.at(-1)! as unknown as Record<string, unknown>;
        form.failNextSubmit = true;
        (form.errors as Record<string, string>).role = "The role is invalid.";

        // The dialog content is teleported, so the form is in the document
        // rather than in the wrapper tree.
        document.body.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
        await flushPromises();

        expect(hoisted.forms.at(-1)!.data().role).toBe("admin");
        expect((form.errors as Record<string, string>).role).toBe("The role is invalid.");

        // And the modal is still open to show both, which is the property that
        // would break if a failure took the close branch.
        expect(modals.stack.value).toHaveLength(1);

        wrapper.unmount();
    });

    // keepOpen() resets to the form's INITIAL data, and a prefill is part of
    // that. So a prefilled create-another loop returns to the server's suggested
    // values rather than to blank fields, which is what a reader repeating a bulk
    // edit expects, and is worth pinning because "reset" could just as easily
    // have meant "empty".
    it("resets a keepOpen bulk form back to its prefilled values, not to blank", async () => {
        hoisted.httpGet.mockImplementation(() => Promise.resolve({ role: "admin" }));

        const node = prefillingBulkAction();
        node.props!.modal = { ...(node.props!.modal as Record<string, unknown>), keepOpen: true };

        const wrapper = mountBulkAction(node, { mode: "all", deselected: [] });

        await wrapper.get('[data-slot="bulk-action"]').trigger("click");
        await flushPromises();

        const form = hoisted.forms.at(-1)! as unknown as Record<string, unknown>;
        form.role = "member";

        // The dialog content is teleported, so the form is in the document
        // rather than in the wrapper tree.
        document.body.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
        await flushPromises();

        expect(hoisted.forms.at(-1)!.data().role).toBe("admin");
        expect(modals.stack.value).toHaveLength(1);

        wrapper.unmount();
    });
});
