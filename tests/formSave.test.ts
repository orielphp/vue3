import { mount } from "@vue/test-utils";
import { computed, defineComponent, h, nextTick, ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({
    forms: [] as unknown[],
    sent: [] as Array<{ method: string; url: string; data: unknown }>,
    // The queue of results sendJson answers with, one per call, so a test can
    // stage a 403 or a 422 without knowing anything about axios.
    results: [] as unknown[],
    toastWarning: vi.fn(),
    router: { post: vi.fn(), reload: vi.fn(), visit: vi.fn(), get: vi.fn() },
}));

vi.mock("@inertiajs/vue3", async () => {
    const { makeStubForm } = await import("./oriel-form-stub");

    return {
        useForm: (method: string, url: string, data: Record<string, unknown>) => {
            const form = makeStubForm(method, url, data);
            hoisted.forms.push(form);

            return form;
        },
        usePage: () => ({ props: {} }),
        router: hoisted.router,
    };
});

// The seam is stubbed, not the module above it, so the body, coalescing and response handling
// really run and only the socket is fake. `classifyStatus` stays real, since the point of the
// `forbidden` kind is which status maps to it.
vi.mock("@/lib/nonVisit", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@/lib/nonVisit")>();

    return {
        ...actual,
        sendJson: (method: string, url: string, data: unknown) => {
            hoisted.sent.push({ method, url, data });

            return Promise.resolve(hoisted.results.shift() ?? { ok: true, data: {} });
        },
    };
});

vi.mock("vue-sonner", () => ({ toast: { warning: hoisted.toastWarning, error: vi.fn(), success: vi.fn() } }));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import OrielRegion from "@/components/OrielRegion";
import { orielRegionsKey } from "@/composables/orielPage";
import { inlineNotifications, resetInlineBag } from "@/lib/inlineBag";
import type { StubForm } from "./oriel-form-stub";

const SAVABLE: OrielNode = {
    type: "form",
    props: {
        action: "/settings",
        save: { url: "/settings/save", method: "patch" },
        submitLabel: "Submit",
    },
    children: [
        { type: "toggle", props: { name: "notifications_enabled", label: "Notify", savesOnChange: true } },
        { type: "text-input", props: { name: "name", label: "Name", savesOnChange: true, savesOnBlur: true } },
        { type: "text-input", props: { name: "quiet", label: "Quiet" } },
        { type: "action", props: { label: "Save access", savesForm: true, variant: "button" } },
    ],
};

function renderSavable(node: OrielNode = SAVABLE) {
    return mount(OrielNodeRenderer, { props: { node } });
}

function currentForm(): StubForm {
    return hoisted.forms[hoisted.forms.length - 1] as StubForm;
}

/** Lets the save's promise chain settle; it is two microtask hops deep. */
async function settle(): Promise<void> {
    await nextTick();
    await Promise.resolve();
    await Promise.resolve();
    await nextTick();
}

beforeEach(() => {
    hoisted.forms.length = 0;
    hoisted.sent.length = 0;
    hoisted.results.length = 0;
    hoisted.toastWarning.mockClear();
    resetInlineBag();
});

describe("the non-navigating form save (ADR-0068)", () => {
    it("sends nothing until a trigger fires", async () => {
        renderSavable();
        await settle();

        expect(hoisted.sent).toHaveLength(0);
    });

    // The REQUEST is the behaviour under test, because the DOM looks identical whether a save
    // left or not.
    it("commits to the declared endpoint with the declared verb", async () => {
        const wrapper = renderSavable();

        await wrapper.find('[data-slot="switch"]').trigger("click");
        await settle();

        expect(hoisted.sent).toHaveLength(1);
        expect(hoisted.sent[0]?.method).toBe("patch");
        expect(hoisted.sent[0]?.url).toBe("/settings/save");
    });

    // The body is the submit's body: the assertion that composition rather than competition is
    // real.
    it("sends the whole form state, not only the field that triggered it", async () => {
        const wrapper = renderSavable();
        const form = currentForm();
        form.name = "Ada";
        form.quiet = "untouched";

        await wrapper.find('[data-slot="switch"]').trigger("click");
        await settle();

        expect(hoisted.sent[0]?.data).toEqual({
            notifications_enabled: true,
            name: "Ada",
            quiet: "untouched",
        });
    });

    it("does not commit when a field carries no trigger", async () => {
        const wrapper = renderSavable();
        const inputs = wrapper.findAll('[data-slot="input"]');

        // The positive control sits beside the suppression: `name` DOES commit on
        // blur, so an untriggered `quiet` staying silent means the trigger is read
        // rather than that saving is broken.
        await inputs[1]?.setValue("typed");
        await inputs[1]?.trigger("blur");
        await settle();

        expect(hoisted.sent).toHaveLength(0);

        await inputs[0]?.setValue("Ada");
        await inputs[0]?.trigger("blur");
        await settle();

        expect(hoisted.sent).toHaveLength(1);
    });

    it("waits for blur when the trigger says onBlur, and does not fire on the keystroke", async () => {
        const wrapper = renderSavable();
        const input = wrapper.findAll('[data-slot="input"]')[0];

        await input?.setValue("Ad");
        await settle();

        expect(hoisted.sent).toHaveLength(0);

        await input?.trigger("blur");
        await settle();

        expect(hoisted.sent).toHaveLength(1);
    });

    it("commits from an action carrying savesForm, which sends no visit of its own", async () => {
        const wrapper = renderSavable();
        const button = wrapper.findAll("button").find((candidate) => candidate.text().includes("Save access"));

        expect(button).toBeDefined();
        await button?.trigger("click");
        await settle();

        expect(hoisted.sent).toHaveLength(1);
        expect(hoisted.sent[0]?.url).toBe("/settings/save");
    });

    // A confirmed save takes the click's path, act(), never a visit, which would send nothing for
    // an action with no url.
    it("commits from a confirming savesForm action once it is confirmed, and not before", async () => {
        const confirming: OrielNode = {
            ...SAVABLE,
            children: [
                ...(SAVABLE.children ?? []).slice(0, 3),
                { type: "action", props: { label: "Save access", savesForm: true, variant: "button", confirm: true, modal: { heading: "Save access?", submitLabel: "Save" } } },
            ],
        };
        const wrapper = mount(OrielNodeRenderer, { props: { node: confirming }, attachTo: document.body });

        wrapper.findAll("button").find((candidate) => candidate.text().includes("Save access"))!.element.click();
        await settle();

        expect(hoisted.sent).toHaveLength(0);

        [...document.body.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')].find((candidate) => candidate.textContent?.trim() === "Save")!.click();
        await settle();

        expect(hoisted.sent).toHaveLength(1);
        expect(hoisted.sent[0]?.url).toBe("/settings/save");

        wrapper.unmount();
        document.body.innerHTML = "";
    });

    // A group item checks savesForm before its visit, which would send nothing for an action with
    // no url.
    it("commits from a savesForm item in an action group, plain and once confirmed", async () => {
        const grouped: OrielNode = {
            ...SAVABLE,
            children: [
                ...(SAVABLE.children ?? []).slice(0, 3),
                {
                    type: "action-group",
                    props: { label: "More", translations: { openMenu: "Open menu" } },
                    children: [
                        { type: "action", props: { label: "Group save", savesForm: true } },
                        { type: "action", props: { label: "Group confirm save", savesForm: true, confirm: true, modal: { heading: "Save it?", submitLabel: "Save" } } },
                    ],
                },
            ],
        };
        const wrapper = mount(OrielNodeRenderer, { props: { node: grouped }, attachTo: document.body });
        const select = async (label: string): Promise<void> => {
            wrapper.findAll("button").find((candidate) => candidate.text().includes("More"))!.element.click();
            await settle();
            [...document.body.querySelectorAll<HTMLElement>('[data-slot="dropdown-menu-item"]')].find((item) => item.textContent?.trim() === label)!.click();
            await settle();
        };

        await select("Group save");
        expect(hoisted.sent).toHaveLength(1);

        await select("Group confirm save");
        expect(hoisted.sent).toHaveLength(1);

        [...document.body.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')].find((candidate) => candidate.textContent?.trim() === "Save")!.click();
        await settle();
        expect(hoisted.sent).toHaveLength(2);
        expect(hoisted.sent.map((request) => request.url)).toEqual(["/settings/save", "/settings/save"]);

        wrapper.unmount();
        document.body.innerHTML = "";
    });

    // The coalescing contract. A dropped second save is a LOST UPDATE, which is
    // why this is not the plain in-flight guard a poll uses.
    it("coalesces a trigger that fires mid-flight into one further save, carrying the newest state", async () => {
        let release: ((value: unknown) => void) | undefined;
        hoisted.results.push(new Promise((resolve) => {
            release = resolve;
        }));

        const wrapper = renderSavable();
        const form = currentForm();
        const toggle = wrapper.find('[data-slot="switch"]');

        await toggle.trigger("click");
        await nextTick();

        expect(hoisted.sent).toHaveLength(1);

        // A second change while the first is still open.
        form.name = "Ada";
        await toggle.trigger("click");
        await settle();

        // Still one: the second was queued, not sent and not dropped.
        expect(hoisted.sent).toHaveLength(1);

        release?.({ ok: true, data: {} });
        await settle();

        expect(hoisted.sent).toHaveLength(2);
        expect((hoisted.sent[1]?.data as Record<string, unknown>).name).toBe("Ada");
    });

    // The apply-button shape: one field posts and the server answers a value into
    // the page.
    it("writes the server's answer back over the named fields only", async () => {
        hoisted.results.push({ ok: true, data: { state: { quiet: "server said so" } } });

        const wrapper = renderSavable();
        const form = currentForm();
        form.name = "typed while in flight";

        await wrapper.find('[data-slot="switch"]').trigger("click");
        await settle();

        expect(form.quiet).toBe("server said so");
        // Untouched by the patch, so a keystroke that raced the request survives it.
        expect(form.name).toBe("typed while in flight");
    });

    it("delivers the response's inline notifications, since nothing navigated", async () => {
        hoisted.results.push({
            ok: true,
            data: { oriel: { notifications: [{ id: "n1", title: "Saved" }] } },
        });

        const wrapper = renderSavable();
        await wrapper.find('[data-slot="switch"]').trigger("click");
        await settle();

        expect(inlineNotifications().value.map((entry) => entry.title)).toEqual(["Saved"]);
    });

    // The reader's half of the refusal: a refusal that says nothing looks exactly like a feature
    // that does not work.
    it("speaks the refusal message on a 403 rather than failing silently", async () => {
        hoisted.results.push({
            ok: false,
            failure: { kind: "forbidden", status: 403, body: {} },
        });

        const wrapper = renderSavable();
        await wrapper.find('[data-slot="switch"]').trigger("click");
        await settle();

        expect(hoisted.toastWarning).toHaveBeenCalledWith("You are not allowed to make that change.");
    });

    // A policy's own 404 or 409 on the save is a failure the reader is told of, never silence and
    // never "not allowed" (D18).
    it.each([404, 409])("says the generic failure on a bare %i", async (status) => {
        hoisted.results.push({ ok: false, failure: { kind: "fatal", status, body: {} } });

        const wrapper = renderSavable();
        await wrapper.find('[data-slot="switch"]').trigger("click");
        await settle();

        expect(hoisted.toastWarning).toHaveBeenCalledTimes(1);
        expect(hoisted.toastWarning).toHaveBeenCalledWith("Could not save your changes.");
    });

    it.each([
        ["403", "forbidden"],
        ["404", "fatal"],
        ["409", "fatal"],
    ])("leaves a %s that carried its own toast to that toast, alone", async (status, kind) => {
        hoisted.results.push({
            ok: false,
            failure: { kind, status: Number(status), body: { oriel: { notifications: [{ id: "n", title: "Not saved", status: "danger" }] } } },
        });

        const wrapper = renderSavable();
        await wrapper.find('[data-slot="switch"]').trigger("click");
        await settle();

        expect(inlineNotifications().value.map((entry) => entry.title)).toEqual(["Not saved"]);
        expect(hoisted.toastWarning).not.toHaveBeenCalled();
    });

    // D40: the server's toast alone on every write, a throttle included. Only an expired session
    // speaks over it, since the application never saw that write.
    it.each([
        ["a bare 429", "throttled", 429, false, ["Too many requests. Wait a moment and try again."]],
        ["a 429 with a server toast", "throttled", 429, true, []],
        ["a bare 419", "expired", 419, false, ["Your session has expired. Reload the page and try again."]],
        ["a 419 with a server toast", "expired", 419, true, ["Your session has expired. Reload the page and try again."]],
    ])("answers %s with the client's own toasts %j", async (_name, kind, status, withToast, spoken) => {
        hoisted.results.push({
            ok: false,
            failure: { kind, status, body: withToast ? { oriel: { notifications: [{ id: "n", title: "From the server", status: "danger" }] } } : {} },
        });

        const wrapper = renderSavable();
        await wrapper.find('[data-slot="switch"]').trigger("click");
        await settle();

        expect(hoisted.toastWarning.mock.calls.map(([message]) => message)).toEqual(spoken);
        expect(inlineNotifications().value.map((entry) => entry.title)).toEqual(withToast ? ["From the server"] : []);
    });

    it("stays silent on a 500, which is the classification's own rule", async () => {
        hoisted.results.push({ ok: false, failure: { kind: "fatal", status: 500, body: {} } });

        const wrapper = renderSavable();
        await wrapper.find('[data-slot="switch"]').trigger("click");
        await settle();

        expect(hoisted.toastWarning).not.toHaveBeenCalled();
    });

    it("puts a 422 into the form's own error bag, where the field shows it", async () => {
        hoisted.results.push({
            ok: false,
            failure: { kind: "validation", status: 422, body: { errors: { name: ["Too short."] } } },
        });

        const wrapper = renderSavable();
        await wrapper.find('[data-slot="switch"]').trigger("click");
        await settle();

        expect(currentForm().errors.name).toBe("Too short.");
        // A validation failure has its message beside the field, so no toast.
        expect(hoisted.toastWarning).not.toHaveBeenCalled();
    });

    it("retires the errors an accepted save answered, and leaves the others standing", async () => {
        const wrapper = renderSavable();
        const form = currentForm();
        form.errors.name = "Too short.";
        form.errors.unrelated = "Still true.";

        await wrapper.find('[data-slot="switch"]').trigger("click");
        await settle();

        expect(form.errors.name).toBeUndefined();
        expect(form.errors.unrelated).toBe("Still true.");
    });

    // The refusal's reader-facing half. A screen still showing the reader's own
    // change after the server refused it is a lie the reader acts on.
    it("puts a refused change back to what the server still holds", async () => {
        // Held open deliberately, so the positive control is real: the value must be
        // observed AS the reader set it while the request is in flight, or a test that
        // only checks the end state would pass on a click that did nothing at all.
        let release: ((value: unknown) => void) | undefined;
        hoisted.results.push(new Promise((resolve) => {
            release = resolve;
        }));

        const wrapper = renderSavable();
        const form = currentForm();

        expect(form.notifications_enabled).toBe(false);

        await wrapper.find('[data-slot="switch"]').trigger("click");
        await nextTick();

        expect(form.notifications_enabled).toBe(true);

        release?.({ ok: false, failure: { kind: "forbidden", status: 403, body: {} } });
        await settle();

        expect(form.notifications_enabled).toBe(false);
    });

    it("keeps the reader's input on a 422, because there is something to fix", async () => {
        hoisted.results.push({
            ok: false,
            failure: { kind: "validation", status: 422, body: { errors: { notifications_enabled: ["No."] } } },
        });

        const wrapper = renderSavable();
        const form = currentForm();

        await wrapper.find('[data-slot="switch"]').trigger("click");
        await settle();

        expect(form.notifications_enabled).toBe(true);
        expect(form.errors.notifications_enabled).toBe("No.");
    });

    it("does not roll back a field the reader typed into while the request was in flight", async () => {
        let release: ((value: unknown) => void) | undefined;
        hoisted.results.push(new Promise((resolve) => {
            release = resolve;
        }));

        const wrapper = renderSavable();
        const form = currentForm();

        await wrapper.find('[data-slot="switch"]').trigger("click");
        await nextTick();

        // Typed AFTER the request left, so it is not the value that was refused.
        form.name = "typed mid-flight";

        release?.({ ok: false, failure: { kind: "forbidden", status: 403, body: {} } });
        await settle();

        expect(form.notifications_enabled).toBe(false);
        expect(form.name).toBe("typed mid-flight");
    });

    it("puts a refused change back on a form that also holds a BigInt", async () => {
        hoisted.results.push({ ok: false, failure: { kind: "forbidden", status: 403, body: {} } });

        const wrapper = renderSavable({
            ...SAVABLE,
            // First, so a comparison that throws on it stops the rollback before the toggle.
            children: [{ type: "hidden", props: { name: "owner_id", default: 9007199254740993n } }, ...(SAVABLE.children ?? [])],
        });
        const form = currentForm();

        await wrapper.find('[data-slot="switch"]').trigger("click");
        await settle();

        expect(form.notifications_enabled).toBe(false);
        expect(form.owner_id).toBe(9007199254740993n);
    });

    it("advances the known-good state on success, so a later refusal rolls back to it", async () => {
        const wrapper = renderSavable();
        const toggle = wrapper.find('[data-slot="switch"]');
        const form = currentForm();

        // First save accepted: true becomes the value the server holds.
        await toggle.trigger("click");
        await settle();
        expect(form.notifications_enabled).toBe(true);

        // Second save refused: it rolls back to TRUE, not to the creation-time false.
        hoisted.results.push({ ok: false, failure: { kind: "forbidden", status: 403, body: {} } });
        await toggle.trigger("click");
        await settle();

        expect(form.notifications_enabled).toBe(true);
    });

    it("ignores a trigger on a form that declares no save endpoint", async () => {
        const wrapper = renderSavable({
            type: "form",
            props: { action: "/settings", submitLabel: "Submit" },
            children: [{ type: "toggle", props: { name: "on", label: "On", savesOnChange: true } }],
        });

        await wrapper.find('[data-slot="switch"]').trigger("click");
        await settle();

        expect(hoisted.sent).toHaveLength(0);
    });
});

/** OrielDeferredRegionTest "saves without navigating from a form inside a deferred region". */
describe("a savable form that arrives in a deferred region", () => {
    it("saves through the non-visit seam once it has arrived, and sends no visit", async () => {
        const regions = ref<Record<string, OrielNode[]>>({ settings: [{ type: "text", props: { content: "Loading" } }] });
        const Tree = defineComponent({ setup: () => () => h("div", [h(OrielRegion, { name: "settings" })]) });
        const wrapper = mount(Tree, { global: { provide: { [orielRegionsKey as symbol]: computed(() => regions.value) } } });

        regions.value = { settings: [SAVABLE] };
        await nextTick();
        Object.values(hoisted.router).forEach((spy) => spy.mockClear());

        await wrapper.get('[data-slot="switch"]').trigger("click");
        await settle();

        expect(hoisted.sent).toEqual([{ method: "patch", url: "/settings/save", data: expect.objectContaining({ notifications_enabled: true }) }]);
        Object.values(hoisted.router).forEach((spy) => expect(spy).not.toHaveBeenCalled());
    });
});
