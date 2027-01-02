import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent } from "vue";
import { toast } from "vue-sonner";
import OrielTableEditableCell from "@/components/table/OrielTableEditableCell.vue";
import OrielTableEditableSelect from "@/components/table/OrielTableEditableSelect.vue";
import { Select } from "@/components/ui/select";
import { useOrielModals } from "@/composables/orielModals";
import { inlineNotifications, resetInlineBag } from "@/lib/inlineBag";
import { clearXsrfCookie, lastBody as bodyOf, settle, stubXhr, type CapturedRequest } from "./xhr-stub";

// The three editable presentations, their commit semantics, and the tolerance fallback for an
// unknown type. The transport is Inertia's own client, so these drive it through a fake
// XMLHttpRequest rather than stubbing fetch.

function mountCell(column: Record<string, unknown>, cell: unknown) {
    return mount(OrielTableEditableCell, {
        props: {
            column: { key: "field", label: "Field", ...column },
            cell,
            rowKey: "7",
            controlLabel: "Field for Apollo",
            savingLabel: "Saving",
            failedLabel: "Could not save Field",
            expiredLabel: "Your session has expired. Reload the page and try again.",
            optionsLoadingLabel: "Loading…",
            optionsEmptyLabel: "No options",
            optionsNoResultsLabel: "No results found",
        },
    });
}

let requests: CapturedRequest[];

beforeEach(() => {
    resetInlineBag();
    clearXsrfCookie();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    requests = stubXhr();
});

function lastBody(): Record<string, unknown> {
    return bodyOf(requests);
}

// The options debounce is a real setTimeout, which settle() does not reach: it
// flushes microtasks only. One macrotask turn past it, then the usual settle for
// the response the timer fires.
async function debounced(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 1));
    await settle();
}

describe("toggle cell", () => {
    it("commits the ADR-0033 D2 payload the moment it flips", async () => {
        const wrapper = mountCell(
            { type: "toggle", editable: { url: "/tasks/cell" } },
            { value: false },
        );

        await wrapper.get('[data-slot="table-edit-toggle"]').trigger("click");

        await settle();

        expect(requests).toHaveLength(1);
        expect(lastBody()).toEqual({ key: "7", column: "field", value: true });
    });

    it("reads checked the moment it flips, while the request is still in flight, and after it settles", async () => {
        const wrapper = mountCell({ type: "toggle", editable: { url: "/tasks/cell" } }, { value: false });
        const control = () => wrapper.get('[data-slot="table-edit-toggle"]');

        expect(control().attributes("aria-checked")).toBe("false");

        await control().trigger("click");
        await settle();

        expect(requests).toHaveLength(1);
        expect(control().attributes("aria-checked")).toBe("true");

        requests[0]!.respond(200, { value: true });
        await settle();

        expect(control().attributes("aria-checked")).toBe("true");
    });

    it("carries the composed accessible name", () => {
        const wrapper = mountCell({ type: "toggle", editable: { url: "/c" } }, { value: false });

        expect(wrapper.get('[data-slot="table-edit-toggle"]').attributes("aria-label")).toBe("Field for Apollo");
    });

    it("renders inert with no endpoint, and never dispatches", async () => {
        const wrapper = mountCell({ type: "toggle" }, { value: true });
        const control = wrapper.get('[data-slot="table-edit-toggle"]');

        expect(control.attributes("disabled")).toBeDefined();
        await control.trigger("click");

        await settle();

        expect(requests).toHaveLength(0);
    });
});

describe("toggle cell appearance", () => {
    it("draws the on icon in the thumb and paints a non-default on colour on the track", () => {
        const wrapper = mountCell({ type: "toggle", editable: { url: "/c" }, onIcon: "check", onColor: "success" }, { value: true });
        const control = wrapper.get('[data-slot="table-edit-toggle"]');

        expect(control.find("svg").exists()).toBe(true);
        expect(control.attributes("style")).toContain("background-color: var(--color-success)");
    });

    it("draws the off icon and colour while off", () => {
        const wrapper = mountCell({ type: "toggle", editable: { url: "/c" }, offIcon: "circle-x", offColor: "danger" }, { value: false });
        const control = wrapper.get('[data-slot="table-edit-toggle"]');

        expect(control.find("svg").exists()).toBe(true);
        expect(control.attributes("style")).toContain("background-color: var(--color-destructive)");
    });

    it("draws no icon and no track override when none is declared", () => {
        const control = mountCell({ type: "toggle", editable: { url: "/c" } }, { value: true }).get('[data-slot="table-edit-toggle"]');

        expect(control.find("svg").exists()).toBe(false);
        expect(control.attributes("style")).toBeUndefined();
    });
});

describe("select cell", () => {
    const OPTIONS = [
        { value: "todo", label: "To do" },
        { value: "doing", label: "Doing" },
    ];

    it("shows the selected option's label, not its raw value", () => {
        const wrapper = mountCell(
            { type: "select", editable: { url: "/c" }, options: OPTIONS },
            { value: "doing" },
        );

        expect(wrapper.get('[data-slot="table-edit-select"]').text()).toContain("Doing");
    });

    it("names the trigger with the composed label", () => {
        const wrapper = mountCell(
            { type: "select", editable: { url: "/c" }, options: OPTIONS },
            { value: "todo" },
        );

        expect(wrapper.get('[data-slot="table-edit-select"]').attributes("aria-label")).toBe("Field for Apollo");
    });

    it("reads a per-row list off the cell, not the column", () => {
        const wrapper = mountCell(
            {
                type: "select",
                editable: { url: "/c" },
                optionsPerRecord: true,
                // A table-wide list on the same column would be the wrong answer
                // for a per-row column; the marker says the cell owns the list.
                options: [{ value: "wrong", label: "Table wide" }],
            },
            { value: "b", options: [{ value: "b", label: "This row only" }] },
        );

        expect(wrapper.get('[data-slot="table-edit-select"]').text()).toContain("This row only");
        expect(wrapper.html()).not.toContain("Table wide");
    });

    it("fetches a lazy list once, on open, from the row's own url", async () => {
        const wrapper = mountCell(
            {
                type: "select",
                editable: { url: "/c" },
                optionsPerRecord: true,
                optionsUrl: "/tasks/{key}/owner-options",
            },
            { value: 3, selectedOptions: [{ value: 3, label: "Ada Lovelace" }] },
        );

        // The label renders with no request at all: that is the edit-value
        // guarantee, and it is why mounting a table of these costs nothing.
        expect(wrapper.get('[data-slot="table-edit-select"]').text()).toContain("Ada Lovelace");
        expect(requests).toHaveLength(0);

        await wrapper.findComponent(Select).vm.$emit("update:open", true);
        await settle();

        // The request is the behaviour: the row key is substituted, and the term is the empty one
        // the lazy mode asks for.
        expect(requests).toHaveLength(1);
        expect(requests[0]!.method).toBe("GET");
        expect(requests[0]!.url).toBe("/tasks/7/owner-options?search=");

        requests[0]!.respond(200, [
            { value: 3, label: "Ada Lovelace" },
            { value: 4, label: "Grace Hopper" },
        ]);
        await settle();

        // The list itself lives inside reka's portal and is asserted in the
        // browser suite; what proves it ARRIVED here is the trigger, which is
        // rendered: the label still reads from the seeded pair, and a cell whose
        // value had no seeded pair takes its label from the fetched list.
        expect(wrapper.get('[data-slot="table-edit-select"]').text()).toContain("Ada Lovelace");

        // Re-opening asks nothing further: one list per cell, deduped.
        await wrapper.findComponent(Select).vm.$emit("update:open", false);
        await wrapper.findComponent(Select).vm.$emit("update:open", true);
        await settle();

        expect(requests).toHaveLength(1);
    });

    it("names a value the fetched list explains and the cell did not", async () => {
        const wrapper = mountCell(
            {
                type: "select",
                editable: { url: "/c" },
                optionsPerRecord: true,
                optionsUrl: "/tasks/{key}/owner-options",
            },
            // No selectedOptions: the server could not name this value, so the raw value shows
            // until the list can.
            { value: 4 },
        );

        expect(wrapper.get('[data-slot="table-edit-select"]').text()).not.toContain("Grace Hopper");

        await wrapper.findComponent(Select).vm.$emit("update:open", true);
        await settle();
        requests[0]!.respond(200, [{ value: 4, label: "Grace Hopper" }]);
        // Twice: the response resolves through the client's own promise chain
        // before the render it causes.
        await settle();
        await settle();

        expect(wrapper.get('[data-slot="table-edit-select"]').text()).toContain("Grace Hopper");
    });

    // The loading and empty words live inside SelectContent, which reka renders
    // only while the listbox is really open, and emitting update:open on the root
    // does not open it: it only runs the handler this layer is here to pin. Both
    // states are asserted in the playground browser suite, where the listbox
    // opens for real; what this layer owns is the request and the state feeding
    // them, below.
    it("keeps a lazy list pending until its first answer arrives", async () => {
        const wrapper = mountCell(
            {
                type: "select",
                editable: { url: "/c" },
                optionsPerRecord: true,
                optionsUrl: "/tasks/{key}/owner-options",
            },
            { value: null },
        );

        await wrapper.findComponent(Select).vm.$emit("update:open", true);
        await settle();

        expect(requests).toHaveLength(1);

        // An answered request with nothing in it is a row that offers nothing,
        // which is a different thing from a request still in flight, and the
        // second open must not re-ask either way.
        requests[0]!.respond(200, []);
        await settle();

        await wrapper.findComponent(Select).vm.$emit("update:open", true);
        await settle();

        expect(requests).toHaveLength(1);
    });

    it("takes the row's new option set from the answering cell", async () => {
        // The server answers a committed edit with the options the row offers now, and the cell
        // must render that set rather than the one it was first painted with: a status that has
        // just become active offers a different transition set, which no client can derive.
        const wrapper = mountCell(
            {
                type: "select",
                editable: { url: "/tasks/{key}/cell", method: "patch" },
                optionsPerRecord: true,
            },
            { value: "planned", options: [{ value: "planned", label: "Planned" }, { value: "active", label: "Active" }] },
        );

        await wrapper.findComponent(Select).vm.$emit("update:modelValue", "active");
        await settle();

        requests[0]!.respond(200, {
            cell: {
                value: "active",
                options: [{ value: "active", label: "Active" }, { value: "done", label: "Done" }],
            },
        });
        await settle();
        await settle();

        // The trigger reads from the new set, and the value the server confirmed.
        expect(wrapper.get('[data-slot="table-edit-select"]').text()).toContain("Active");

        // A stale set would still name planned; the fresh one cannot.
        await wrapper.findComponent(Select).vm.$emit("update:modelValue", "done");
        await settle();

        expect(requests).toHaveLength(2);
        expect(lastBody()).toEqual({ key: "7", column: "field", value: "done" });
    });

    it("commits a per-row option through the same endpoint", async () => {
        const wrapper = mountCell(
            { type: "select", editable: { url: "/tasks/{key}/cell", method: "patch" }, optionsPerRecord: true },
            { value: "todo", options: [{ value: "doing", label: "Doing" }] },
        );

        await wrapper.findComponent(Select).vm.$emit("update:modelValue", "doing");
        await settle();

        expect(requests).toHaveLength(1);
        expect(requests[0]!.url).toBe("/tasks/7/cell");
        expect(lastBody()).toEqual({ key: "7", column: "field", value: "doing" });
    });
});

describe("text input cell", () => {
    it("commits on blur, once, with the typed value", async () => {
        const wrapper = mountCell(
            { type: "text-input", editable: { url: "/tasks/cell" } },
            { value: "old" },
        );
        const input = wrapper.get('[data-slot="table-edit-input"]');

        await input.setValue("new");
        await input.trigger("blur");

        await settle();

        expect(requests).toHaveLength(1);
        expect(lastBody().value).toBe("new");
    });

    it("commits on Enter", async () => {
        const wrapper = mountCell({ type: "text-input", editable: { url: "/c" } }, { value: "old" });
        const input = wrapper.get('[data-slot="table-edit-input"]');

        await input.setValue("new");
        await input.trigger("keydown", { key: "Enter" });

        await settle();

        expect(requests).toHaveLength(1);
        expect(lastBody().value).toBe("new");
    });

    it("does not commit per keystroke, matching v5's x-model.lazy", async () => {
        const wrapper = mountCell({ type: "text-input", editable: { url: "/c" } }, { value: "" });
        const input = wrapper.get('[data-slot="table-edit-input"]');

        await input.setValue("a");
        await input.setValue("ab");
        await input.setValue("abc");

        await settle();

        expect(requests).toHaveLength(0);
    });

    it("reverts an uncommitted edit on Escape and dispatches nothing", async () => {
        const wrapper = mountCell({ type: "text-input", editable: { url: "/c" } }, { value: "old" });
        const input = wrapper.get('[data-slot="table-edit-input"]');

        await input.setValue("half-typed");
        await input.trigger("keydown", { key: "Escape" });

        await settle();

        expect(requests).toHaveLength(0);
        expect((input.element as HTMLInputElement).value).toBe("old");
    });

    it("does not re-commit on the blur that follows an Enter commit", async () => {
        const wrapper = mountCell({ type: "text-input", editable: { url: "/c" } }, { value: "old" });
        const input = wrapper.get('[data-slot="table-edit-input"]');

        await input.setValue("new");
        await input.trigger("keydown", { key: "Enter" });
        await input.trigger("blur");

        await settle();

        expect(requests).toHaveLength(1);
    });

    it("carries its bounded input type", () => {
        const wrapper = mountCell(
            { type: "text-input", editable: { url: "/c" }, inputType: "number" },
            { value: 3 },
        );

        expect(wrapper.get('[data-slot="table-edit-input"]').attributes("type")).toBe("number");
    });
});

describe("failure messages", () => {
    // Which message the cell chooses, not whether a toast renders: the
    // rendering seam is covered for real in toaster.test.ts.
    it("says the session expired on a 419, with no rejected-value description", async () => {
        const error = vi.spyOn(toast, "error").mockImplementation(() => "");

        const wrapper = mountCell({ type: "toggle", editable: { url: "/c" } }, { value: false });
        await wrapper.get('[data-slot="table-edit-toggle"]').trigger("click");
        await settle();

        requests[0]!.respond(419, { message: "CSRF token mismatch." });
        await vi.waitFor(() => expect(error).toHaveBeenCalled());

        // Laravel's own "CSRF token mismatch." is not a message for a reader,
        // and there is nothing wrong with the value they picked.
        expect(error).toHaveBeenCalledWith("Your session has expired. Reload the page and try again.");
    });

    it("says the session expired on a 401 too, the read-shaped expiry", async () => {
        // The expired treatment covers the whole expired classification, so an auth middleware
        // answering 401 says the same as a 419 rather than falling through to the generic message.
        const error = vi.spyOn(toast, "error").mockImplementation(() => "");

        const wrapper = mountCell({ type: "toggle", editable: { url: "/c" } }, { value: false });
        await wrapper.get('[data-slot="table-edit-toggle"]').trigger("click");
        await settle();

        requests[0]!.respond(401, { message: "Unauthenticated." });
        await vi.waitFor(() => expect(error).toHaveBeenCalled());

        expect(error).toHaveBeenCalledWith("Your session has expired. Reload the page and try again.");
    });

    it("tells the reader to wait on a 429 rather than blaming the value", async () => {
        const error = vi.spyOn(toast, "error").mockImplementation(() => "");

        const wrapper = mountCell({ type: "toggle", editable: { url: "/c" } }, { value: false });
        await wrapper.get('[data-slot="table-edit-toggle"]').trigger("click");
        await settle();

        requests[0]!.respond(429, { message: "Too Many Attempts." }, { "retry-after": "30" });
        await vi.waitFor(() => expect(error).toHaveBeenCalled());

        // The app refused to look at the edit yet, so waiting is the whole
        // instruction; the cell still rolls back like any other failure.
        expect(error).toHaveBeenCalledWith("Too many requests. Wait a moment and try again.");
        expect(wrapper.get('[data-slot="table-edit-toggle"]').attributes("aria-checked")).toBe("false");
    });

    it("says why on a bare 403, since nothing else shows why the value went back", async () => {
        const error = vi.spyOn(toast, "error").mockImplementation(() => "");

        const wrapper = mountCell({ type: "toggle", editable: { url: "/c" } }, { value: false });
        await wrapper.get('[data-slot="table-edit-toggle"]').trigger("click");
        await settle();

        requests[0]!.respond(403, { message: "This action is unauthorized." });
        await vi.waitFor(() => expect(error).toHaveBeenCalled());

        expect(error).toHaveBeenCalledWith("You are not allowed to make that change.");
        expect(wrapper.get('[data-slot="table-edit-toggle"]').attributes("aria-checked")).toBe("false");
    });

    it("leaves a 403 that carried its own toast to that toast", async () => {
        const error = vi.spyOn(toast, "error").mockImplementation(() => "");

        const wrapper = mountCell({ type: "toggle", editable: { url: "/c" } }, { value: false });
        await wrapper.get('[data-slot="table-edit-toggle"]').trigger("click");
        await settle();

        requests[0]!.respond(403, { message: "No.", oriel: { notifications: [{ id: "n1", title: "Not saved", body: "No.", status: "danger" }] } });
        await vi.waitFor(() => expect(inlineNotifications().value).toHaveLength(1));

        expect(error).not.toHaveBeenCalled();
    });

    // A policy's own 404 or 409 is the failure toast, never silence and never "not allowed" (D18).
    it.each([404, 409])("says the generic failure on a bare %i, never that it is not allowed", async (status) => {
        const error = vi.spyOn(toast, "error").mockImplementation(() => "");

        const wrapper = mountCell({ type: "toggle", editable: { url: "/c" } }, { value: false });
        await wrapper.get('[data-slot="table-edit-toggle"]').trigger("click");
        await settle();

        requests[0]!.respond(status, { message: "Gone." });
        await vi.waitFor(() => expect(error).toHaveBeenCalled());

        expect(error).toHaveBeenCalledTimes(1);
        expect(error).toHaveBeenCalledWith("Could not save Field", { description: undefined });
    });

    it.each([404, 409])("leaves a %i that carried its own toast to that toast", async (status) => {
        const error = vi.spyOn(toast, "error").mockImplementation(() => "");

        const wrapper = mountCell({ type: "toggle", editable: { url: "/c" } }, { value: false });
        await wrapper.get('[data-slot="table-edit-toggle"]').trigger("click");
        await settle();

        requests[0]!.respond(status, { oriel: { notifications: [{ id: "n1", title: "Not saved", status: "danger" }] } });
        await vi.waitFor(() => expect(inlineNotifications().value).toHaveLength(1));

        expect(error).not.toHaveBeenCalled();
    });

    it("never puts a 500's message in a toast, which is the exception text under APP_DEBUG", async () => {
        const error = vi.spyOn(toast, "error").mockImplementation(() => "");

        const wrapper = mountCell({ type: "toggle", editable: { url: "/c" } }, { value: false });
        await wrapper.get('[data-slot="table-edit-toggle"]').trigger("click");
        await settle();

        requests[0]!.respond(500, { message: "SQLSTATE[23000]: Integrity constraint violation" });
        await vi.waitFor(() => expect(error).toHaveBeenCalled());

        expect(error).toHaveBeenCalledWith("Could not save Field", { description: undefined });
    });

    it("shows a select cell's refusal as the toast core sent, once", async () => {
        const error = vi.spyOn(toast, "error").mockImplementation(() => "");

        const wrapper = mountCell(
            { type: "select", editable: { url: "/c" }, options: [{ value: "todo", label: "To do" }, { value: "doing", label: "Doing" }] },
            { value: "todo" },
        );

        await wrapper.findComponent(Select).vm.$emit("update:modelValue", "doing");
        await settle();

        requests[0]!.respond(422, {
            message: "x",
            errors: { field: ["Not a valid status."] },
            oriel: { notifications: [{ id: "n1", title: "Could not save", body: "Not a valid status.", status: "danger" }] },
        });
        await vi.waitFor(() => expect(inlineNotifications().value).toHaveLength(1));

        expect(inlineNotifications().value[0]!.title).toBe("Could not save");
        expect(error).not.toHaveBeenCalled();
    });

    it("keeps the 422 path on the validation message", async () => {
        const error = vi.spyOn(toast, "error").mockImplementation(() => "");

        const wrapper = mountCell({ type: "toggle", editable: { url: "/c" } }, { value: false });
        await wrapper.get('[data-slot="table-edit-toggle"]').trigger("click");
        await settle();

        requests[0]!.respond(422, { errors: { field: ["Not allowed."] } });
        await vi.waitFor(() => expect(error).toHaveBeenCalled());

        expect(error).toHaveBeenCalledWith("Could not save Field", { description: "Not allowed." });
    });
});

describe("tolerance", () => {
    it("falls back to read-only text and warns once for an unknown editable type", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

        const wrapper = mountCell({ type: "colour-picker", editable: { url: "/c" } }, { value: "red" });

        expect(wrapper.find('[data-slot="table-edit-input"]').exists()).toBe(false);
        expect(wrapper.text()).toBe("red");
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('Unknown editable column type "colour-picker"'));
    });
});

/**
 * What distinguishes this from the toggle is only the drawn control, so the assertions are the
 * announced role and the native input a `name` brings, which neither primitive emits without one.
 */
describe("checkbox cell", () => {
    it("commits the same payload the toggle does", async () => {
        const wrapper = mountCell(
            { type: "checkbox", editable: { url: "/tasks/cell" } },
            { value: false },
        );

        await wrapper.get('[data-slot="table-edit-checkbox"]').trigger("click");
        await settle();

        expect(requests).toHaveLength(1);
        expect(lastBody()).toEqual({ key: "7", column: "field", value: true });
    });

    // The box is a block level flex box, so the cell's text-align leaves it at the start edge.
    it.each([
        ["center", ["mx-auto"], ["ms-auto"]],
        ["end", ["ms-auto"], ["mx-auto"]],
        [undefined, [], ["mx-auto", "ms-auto"]],
    ])("places the box by the column's %s alignment", (align, present, absent) => {
        const classes = mountCell({ type: "checkbox", align, editable: { url: "/c" } }, { value: true }).get('[data-slot="table-edit-checkbox"]').classes();

        for (const name of present) {
            expect(classes).toContain(name);
        }

        for (const name of absent) {
            expect(classes).not.toContain(name);
        }
    });

    it("announces checkbox rather than switch, which is the whole of why it exists", () => {
        const checkbox = mountCell({ type: "checkbox", editable: { url: "/c" } }, { value: true });
        const toggle = mountCell({ type: "toggle", editable: { url: "/c" } }, { value: true });

        expect(checkbox.get('[data-slot="table-edit-checkbox"]').attributes("role")).toBe("checkbox");
        expect(toggle.get('[data-slot="table-edit-toggle"]').attributes("role")).toBe("switch");
        expect(checkbox.get('[data-slot="table-edit-checkbox"]').attributes("aria-label")).toBe("Field for Apollo");
    });

    // The gate is reka's, and not the name alone: `useFormControl` resolves to
    // `Boolean(el.closest("form"))`, so a named control emits nothing outside a form, correctly,
    // since it has nowhere to post. Both halves are asserted with the element attached, because an
    // unattached ref makes reka's computed default to true and the assertion pass on nothing.
    it("emits a native input on BOTH boolean controls inside a form, once a name is given", () => {
        const inForm = (type: string, editable: Record<string, unknown>) =>
            mount(
                defineComponent({
                    components: { OrielTableEditableCell },
                    setup: () => ({ column: { key: "field", label: "Field", type, editable } }),
                    template: `<form><OrielTableEditableCell :column="column" :cell="{ value: true }" row-key="7"
                        control-label="Field for Apollo" saving-label="Saving" failed-label="x" expired-label="y"
                        options-loading-label="…" options-empty-label="none" /></form>`,
                }),
                { attachTo: document.body },
            );

        for (const type of ["checkbox", "toggle"]) {
            const named = inForm(type, { url: "/c", name: "done" });
            expect(named.find('input[type="checkbox"]').exists()).toBe(true);
            expect(named.find('input[type="checkbox"]').attributes("name")).toBe("done");
            named.unmount();

            // The default control: an ARIA-emulating button with nothing to post.
            const unnamed = inForm(type, { url: "/c" });
            expect(unnamed.find('input[type="checkbox"]').exists()).toBe(false);
            unnamed.unmount();
        }
    });

    it("stops accepting input while a commit is in flight", async () => {
        const wrapper = mountCell({ type: "checkbox", editable: { url: "/c" } }, { value: false });

        await wrapper.get('[data-slot="table-edit-checkbox"]').trigger("click");

        expect(wrapper.get('[data-slot="table-edit-checkbox"]').attributes("data-oriel-pending")).toBe("true");

        await settle();
    });
});

describe("focus across a save", () => {
    // A browser drops a control's focus to the body the moment it is disabled; happy-dom does not, and
    // refuses to blur a disabled control, so focus is moved to a button that is then removed.
    function dropFocus(): void {
        const elsewhere = document.body.appendChild(document.createElement("button"));
        elsewhere.focus();
        elsewhere.remove();
        expect(document.activeElement).toBe(document.body);
    }

    function mountFocused(type: string, value: unknown, selector: string) {
        const wrapper = mountCell({ type, editable: { url: "/c" } }, { value });
        document.body.append(wrapper.element.parentElement ?? wrapper.element);
        const control = wrapper.get<HTMLElement>(selector);
        control.element.focus();
        expect(document.activeElement).toBe(control.element);

        return { wrapper, control };
    }

    it.each([
        ["checkbox", '[data-slot="table-edit-checkbox"]'],
        ["toggle", '[data-slot="table-edit-toggle"]'],
    ])("returns to a %s once the save frees it", async (type, selector) => {
        const { control } = mountFocused(type, false, selector);

        await control.trigger("click");
        dropFocus();

        requests[0]!.respond(200, { value: true });
        await flushPromises();

        expect(document.activeElement).toBe(control.element);
    });

    it("returns to a text input committed with Enter, and never to one the reader left", async () => {
        const { control } = mountFocused("text-input", "a", '[data-slot="table-edit-input"]');

        await control.setValue("b");
        await control.trigger("keydown", { key: "Enter" });
        dropFocus();
        requests[0]!.respond(200, { value: "b" });
        await flushPromises();
        expect(document.activeElement).toBe(control.element);

        await control.setValue("c");
        control.element.blur();
        await flushPromises();
        expect(requests).toHaveLength(2);
        requests[1]!.respond(200, { value: "c" });
        await flushPromises();
        expect(document.activeElement).toBe(document.body);
    });

    it("stays where the reader moved it meanwhile", async () => {
        const { control } = mountFocused("checkbox", false, '[data-slot="table-edit-checkbox"]');
        const other = document.body.appendChild(document.createElement("button"));

        await control.trigger("click");
        other.focus();
        requests[0]!.respond(200, { value: true });
        await flushPromises();

        expect(document.activeElement).toBe(other);
    });
});

describe("searchable select cell (v5's searchableOptions)", () => {
    // The flag swaps the presentation and nothing else: the same option pairs,
    // the same commit path, the same per-row whitelist. What it adds is a filter
    // input, and the three states a filtered list can be in.

    it("swaps the listbox for a combobox, and only when the column asks", () => {
        const searchable = mountCell(
            {
                type: "select",
                editable: { url: "/c" },
                searchableOptions: true,
                options: [
                    { value: "a", label: "Ada Lovelace" },
                    { value: "g", label: "Grace Hopper" },
                ],
            },
            { value: "a" },
        );

        expect(searchable.find('[data-slot="table-edit-select-search"]').exists()).toBe(true);
        expect(searchable.find('[data-slot="table-edit-select"]').exists()).toBe(false);

        // The positive control the suppression above needs: without the flag the
        // listbox is still what renders, so the assertion is reading the flag
        // rather than a combobox that merely failed to mount.
        const plain = mountCell(
            {
                type: "select",
                editable: { url: "/c" },
                options: [{ value: "a", label: "Ada Lovelace" }],
            },
            { value: "a" },
        );

        expect(plain.find('[data-slot="table-edit-select"]').exists()).toBe(true);
        expect(plain.find('[data-slot="table-edit-select-search"]').exists()).toBe(false);
    });

    it("opens from its chevron, as the listbox trigger's own chevron does", async () => {
        const wrapper = mountCell(
            {
                type: "select",
                editable: { url: "/c" },
                searchableOptions: true,
                options: [{ value: "a", label: "Ada Lovelace" }],
            },
            { value: "a" },
        );

        await wrapper.get('[data-slot="table-edit-select-combobox"] svg').trigger("click");

        expect(wrapper.findComponent({ name: "ComboboxRoot" }).props("open")).toBe(true);
    });

    it("carries the composed accessible name on the input the reader focuses", () => {
        const wrapper = mountCell(
            {
                type: "select",
                editable: { url: "/c" },
                searchableOptions: true,
                options: [{ value: "a", label: "Ada Lovelace" }],
            },
            { value: "a" },
        );

        // The name moves with the control: a combobox's input is what takes
        // focus, where the listbox mode named its trigger.
        expect(wrapper.get('[data-slot="table-edit-select-search"]').attributes("aria-label")).toBe(
            "Field for Apollo",
        );
    });

    it("sends the typed term to the row's own options url", async () => {
        const wrapper = mountCell(
            {
                type: "select",
                editable: { url: "/c" },
                optionsPerRecord: true,
                optionsUrl: "/tasks/{key}/owner-options",
                searchableOptions: true,
                optionsSearchDebounce: 0,
            },
            { value: 3, selectedOptions: [{ value: 3, label: "Ada Lovelace" }] },
        );

        await wrapper.findComponent({ name: "ComboboxRoot" }).vm.$emit("update:open", true);
        await settle();

        expect(requests).toHaveLength(1);
        expect(requests[0]!.url).toBe("/tasks/7/owner-options?search=");
        requests[0]!.respond(200, [{ value: 3, label: "Ada Lovelace" }]);
        await settle();

        // The term is something the client does, so the request is the assertion; a DOM-only check
        // would pass on a combobox that filtered locally and never asked the server.
        await wrapper.get('[data-slot="table-edit-select-search"]').setValue("grace");
        await debounced();

        expect(requests).toHaveLength(2);
        expect(requests[1]!.url).toBe("/tasks/7/owner-options?search=grace");
    });

    it("tells a reader which empty list they are looking at", async () => {
        const wrapper = mountCell(
            {
                type: "select",
                editable: { url: "/c" },
                searchableOptions: true,
                options: [{ value: "a", label: "Ada Lovelace" }],
            },
            { value: "a" },
        );

        await wrapper.findComponent({ name: "ComboboxRoot" }).vm.$emit("update:open", true);
        await settle();

        // A term nothing matches is NOT the same fact as a row with nothing to
        // offer, and the two strings are separate so a reader can tell them
        // apart. Asserted through the component's own state because reka renders
        // the list into a portal outside this wrapper.
        await wrapper.get('[data-slot="table-edit-select-search"]').setValue("zzz");
        await settle();

        expect(wrapper.get('[data-slot="table-edit-select-no-results"]').text()).toBe("No results found");
        expect(wrapper.find('[data-slot="table-edit-select-empty"]').exists()).toBe(false);

        // The positive control the suppression above needs: with the term
        // cleared, the same open list shows its options and no status line at
        // all, so the assertion is reading the TERM rather than a list that
        // simply never rendered.
        await wrapper.get('[data-slot="table-edit-select-search"]').setValue("");
        await settle();

        expect(wrapper.find('[data-slot="table-edit-select-no-results"]').exists()).toBe(false);
        expect(wrapper.findAll('[data-slot="table-edit-select-option"]').length).toBeGreaterThan(0);
    });

    it("commits a chosen option through the same endpoint the listbox uses", async () => {
        const wrapper = mountCell(
            {
                type: "select",
                editable: { url: "/c" },
                searchableOptions: true,
                options: [
                    { value: "a", label: "Ada Lovelace" },
                    { value: "g", label: "Grace Hopper" },
                ],
            },
            { value: "a" },
        );

        await wrapper.findComponent({ name: "ComboboxRoot" }).vm.$emit("update:modelValue", "g");
        await settle();

        expect(requests).toHaveLength(1);
        expect(lastBody()).toEqual({ key: "7", column: "field", value: "g" });
    });
});

it("lets a row with nothing to offer still be cleared", async () => {
    // The clear affordance is not a search result: a row offering no candidate can still be
    // emptied, as the listbox mode allows, and gating the placeholder on the list state would make
    // "no candidates" mean "cannot be cleared".
    const wrapper = mountCell(
        {
            type: "select",
            editable: { url: "/c" },
            searchableOptions: true,
            optionsPerRecord: true,
            placeholder: "Unassigned",
        },
        { value: null, options: [] },
    );

    await wrapper.findComponent({ name: "ComboboxRoot" }).vm.$emit("update:open", true);
    await settle();

    // Both are present: the word for a row that offers nothing, AND the choice
    // that empties it.
    expect(wrapper.get('[data-slot="table-edit-select-empty"]').text()).toBe("No options");
    expect(wrapper.get('[data-slot="table-edit-select-option"]').text()).toBe("Unassigned");

    // The positive control: a column that refuses clearing offers neither the
    // placeholder nor anything else, so the presence above is the FLAG rather
    // than an item that renders unconditionally.
    const unclearable = mountCell(
        {
            type: "select",
            editable: { url: "/c" },
            searchableOptions: true,
            optionsPerRecord: true,
            selectablePlaceholder: false,
        },
        { value: null, options: [] },
    );

    await unclearable.findComponent({ name: "ComboboxRoot" }).vm.$emit("update:open", true);
    await settle();

    expect(unclearable.get('[data-slot="table-edit-select-empty"]').text()).toBe("No options");
    expect(unclearable.find('[data-slot="table-edit-select-option"]').exists()).toBe(false);
});

it("keeps naming the value after a pick, not the id behind it", async () => {
    // Invisible to a DOM snapshot taken before a selection: reka rewrites the input from its own
    // resetSearchTerm on every pick and close, and with no displayValue it writes the stringified
    // model, so the cell would show a raw id once a reader chose something. v-model alone cannot
    // cover that, and displayValue alone cannot cover the mount.
    const wrapper = mountCell(
        {
            type: "select",
            editable: { url: "/c" },
            searchableOptions: true,
            options: [
                { value: 1, label: "Ada Lovelace" },
                { value: 2, label: "Grace Hopper" },
            ],
        },
        { value: 1 },
    );

    await settle();

    const input = () => wrapper.get('[data-slot="table-edit-select-search"]').element as HTMLInputElement;

    // At rest, before anything is touched.
    expect(input().value).toBe("Ada Lovelace");

    // reka calls displayValue with the newly picked value on reset; this is that
    // call, and it must answer with a label rather than "2".
    expect(
        (wrapper.findComponent(OrielTableEditableSelect).vm as unknown as { labelForComboValue: (v: unknown) => string }).labelForComboValue(2),
    ).toBe("Grace Hopper");

    // The positive control for the fallback: a value no list explains still
    // reads as itself rather than as an empty cell.
    expect(
        (wrapper.findComponent(OrielTableEditableSelect).vm as unknown as { labelForComboValue: (v: unknown) => string }).labelForComboValue(99),
    ).toBe("99");
});

describe("the SelectColumn tail", () => {
    const TEAM = [
        { value: "a", label: "Ada Lovelace" },
        { value: "g", label: "Grace Hopper", disabled: true },
        { value: "k", label: "Katherine Johnson" },
    ];

    async function openCombo(wrapper: ReturnType<typeof mountCell>): Promise<void> {
        await wrapper.findComponent({ name: "ComboboxRoot" }).vm.$emit("update:open", true);
        await settle();
    }

    it("draws a disabled option as listed but not pickable, and only that one", async () => {
        const wrapper = mountCell({ type: "select", editable: { url: "/c" }, searchableOptions: true, options: TEAM }, { value: "a" });

        await openCombo(wrapper);

        expect(wrapper.get('[data-oriel-option="g"]').attributes("data-disabled")).toBeDefined();
        expect(wrapper.get('[data-oriel-option="a"]').attributes("data-disabled")).toBeUndefined();
    });

    it("keeps a disabled flag the options route sends", async () => {
        const wrapper = mountCell(
            { type: "select", editable: { url: "/c" }, optionsPerRecord: true, optionsUrl: "/o/{key}", searchableOptions: true },
            { value: null },
        );

        await openCombo(wrapper);
        requests[0]!.respond(200, [{ value: 1, label: "Ada" }, { value: 2, label: "Grace", disabled: true }]);
        await settle();
        await settle();

        expect(wrapper.get('[data-oriel-option="2"]').attributes("data-disabled")).toBeDefined();
        expect(wrapper.get('[data-oriel-option="1"]').attributes("data-disabled")).toBeUndefined();
    });

    it("draws a native select that commits the picked value and names its control", async () => {
        const wrapper = mountCell(
            { type: "select", editable: { url: "/c" }, native: true, options: TEAM, placeholder: "Nobody" },
            { value: "a" },
        );

        const select = wrapper.get<HTMLSelectElement>('select[data-slot="native-select"]');

        expect(select.attributes("aria-label")).toBe("Field for Apollo");
        expect(select.element.value).toBe("a");
        expect(wrapper.findAll("option").map((option) => [option.text(), option.attributes("disabled") !== undefined])).toEqual([
            ["Nobody", false],
            ["Ada Lovelace", false],
            ["Grace Hopper", true],
            ["Katherine Johnson", false],
        ]);
        expect(wrapper.find('[data-slot="table-edit-select"]').exists()).toBe(false);

        await select.setValue("k");
        await settle();

        expect(lastBody()).toEqual({ key: "7", column: "field", value: "k" });

        requests[0]!.respond(200, { cell: { value: "k" } });
        await settle();
        await settle();

        await select.setValue("");
        await settle();

        expect(requests).toHaveLength(2);
        expect(lastBody()).toEqual({ key: "7", column: "field", value: null });
    });

    it("names a held value the native list does not carry", () => {
        const wrapper = mountCell(
            { type: "select", editable: { url: "/c" }, native: true, options: TEAM.slice(0, 1) },
            { value: "z", selectedOptions: [{ value: "z", label: "Zelda" }] },
        );

        expect(wrapper.get<HTMLSelectElement>("select").element.selectedOptions[0]!.text.trim()).toBe("Zelda");
    });

    it("keeps the listbox unless the column asks for the native select", () => {
        const wrapper = mountCell({ type: "select", editable: { url: "/c" }, options: TEAM }, { value: "a" });

        expect(wrapper.find("select").exists()).toBe(false);
        expect(wrapper.find('[data-slot="table-edit-select"]').exists()).toBe(true);
    });

    it("opens the listbox on the declared side, without flipping", () => {
        const placed = mountCell({ type: "select", editable: { url: "/c" }, options: TEAM, position: "top" }, { value: "a" });
        const content = placed.findComponent({ name: "SelectContent" });

        expect(content.props()).toMatchObject({ position: "popper", side: "top", avoidCollisions: false });

        // The positive control: unplaced, the listbox keeps reka's own placement and flips.
        const unplaced = mountCell({ type: "select", editable: { url: "/c" }, options: TEAM }, { value: "a" });

        expect(unplaced.findComponent({ name: "SelectContent" }).props()).toMatchObject({ position: "item-aligned", avoidCollisions: true });
    });

    it("opens the combobox on the declared side, without flipping", () => {
        const wrapper = mountCell({ type: "select", editable: { url: "/c" }, options: TEAM, searchableOptions: true, position: "top" }, { value: "a" });

        expect(wrapper.findComponent({ name: "ComboboxContent" }).props()).toMatchObject({ side: "top", avoidCollisions: false });
    });

    it("truncates labels only when the column opts out of wrapping", async () => {
        const truncated = mountCell(
            { type: "select", editable: { url: "/c" }, options: TEAM, searchableOptions: true, wrapOptionLabels: false },
            { value: "a" },
        );

        await openCombo(truncated);

        expect(truncated.get('[data-oriel-option="a"] [data-slot="table-edit-select-option-label"]').classes()).toContain("truncate");

        const wrapped = mountCell({ type: "select", editable: { url: "/c" }, options: TEAM, searchableOptions: true }, { value: "a" });

        await openCombo(wrapped);

        expect(wrapped.get('[data-oriel-option="a"] [data-slot="table-edit-select-option-label"]').classes()).not.toContain("truncate");
    });

    it("pins a truncating listbox to its trigger's width", () => {
        const wrapper = mountCell({ type: "select", editable: { url: "/c" }, options: TEAM, wrapOptionLabels: false }, { value: "a" });

        expect(wrapper.findComponent({ name: "SelectContent" }).props()).toMatchObject({ position: "popper", class: "w-(--reka-select-trigger-width)" });
    });

    it("draws no more options than the declared limit, and still names a value past it", async () => {
        const wrapper = mountCell(
            { type: "select", editable: { url: "/c" }, options: TEAM, searchableOptions: true, optionsLimit: 2, selectablePlaceholder: false },
            { value: "k" },
        );

        await openCombo(wrapper);

        expect(wrapper.findAll('[data-slot="table-edit-select-option"]').map((option) => option.attributes("data-oriel-option"))).toEqual(["a", "g"]);

        await wrapper.findComponent({ name: "ComboboxRoot" }).vm.$emit("update:open", false);
        await settle();

        expect((wrapper.get('[data-slot="table-edit-select-search"]').element as HTMLInputElement).value).toBe("Katherine Johnson");

        // The positive control: undeclared, every option is drawn.
        const unlimited = mountCell({ type: "select", editable: { url: "/c" }, options: TEAM, searchableOptions: true, selectablePlaceholder: false }, { value: "k" });

        await openCombo(unlimited);

        expect(unlimited.findAll('[data-slot="table-edit-select-option"]')).toHaveLength(3);
    });

    it("speaks the column's own words for each state, over the table's", async () => {
        const words = {
            optionsLoadingMessage: "Fetching people…",
            noOptionsMessage: "Nobody to pick",
            noOptionsSearchResultsMessage: "Nobody matches",
            optionsSearchingMessage: "Looking…",
        };
        const wrapper = mountCell(
            { type: "select", editable: { url: "/c" }, optionsPerRecord: true, optionsUrl: "/o/{key}", searchableOptions: true, optionsSearchDebounce: 0, ...words },
            { value: null },
        );

        await openCombo(wrapper);

        expect(wrapper.get('[data-slot="table-edit-select-loading"]').text()).toBe("Fetching people…");

        requests[0]!.respond(200, []);
        await settle();
        await settle();

        expect(wrapper.get('[data-slot="table-edit-select-empty"]').text()).toBe("Nobody to pick");

        await wrapper.get('[data-slot="table-edit-select-search"]').setValue("zz");
        await debounced();

        expect(wrapper.get('[data-slot="table-edit-select-searching"]').text()).toBe("Looking…");

        requests[1]!.respond(200, []);
        await settle();
        await settle();

        expect(wrapper.get('[data-slot="table-edit-select-no-results"]').text()).toBe("Nobody matches");
    });

    it("says the wait, not \"no results\", for a term a 429 cool-off kept from being asked", async () => {
        const wrapper = mountCell(
            { type: "select", editable: { url: "/c" }, optionsPerRecord: true, optionsUrl: "/o/{key}", searchableOptions: true, optionsSearchDebounce: 0 },
            { value: null },
        );

        await openCombo(wrapper);
        requests[0]!.respond(200, []);
        await settle();
        await settle();
        await wrapper.get('[data-slot="table-edit-select-search"]').setValue("zz");
        await debounced();
        requests[1]!.respond(429, { message: "Too Many Attempts." }, { "retry-after": "30" });
        await settle();
        await settle();

        expect(wrapper.get('[data-slot="table-edit-select-throttled"]').text()).toBe("Too many requests. Wait a moment and try again.");
        expect(wrapper.find('[data-slot="table-edit-select-no-results"]').exists()).toBe(false);

        await wrapper.get('[data-slot="table-edit-select-search"]').setValue("zzz");
        await debounced();

        expect(requests).toHaveLength(2);
        expect(wrapper.find('[data-slot="table-edit-select-throttled"]').exists()).toBe(true);
        expect(wrapper.find('[data-slot="table-edit-select-no-results"]').exists()).toBe(false);
    });

    it("shows its loading state, not the last search's matches, while a clear refetches an overtaken first page", async () => {
        const wrapper = mountCell(
            { type: "select", editable: { url: "/c" }, optionsPerRecord: true, optionsUrl: "/o/{key}", searchableOptions: true, optionsSearchDebounce: 0 },
            { value: null },
        );

        await openCombo(wrapper);
        await wrapper.get('[data-slot="table-edit-select-search"]').setValue("ad");
        await debounced();
        requests[1]!.respond(200, [{ value: 2, label: "Ada" }]);
        // The overtaken first page lands stale and is dropped.
        requests[0]!.respond(200, [{ value: 1, label: "Grace" }]);
        await settle();
        await settle();

        expect(wrapper.find('[data-oriel-option="2"]').exists()).toBe(true);

        await wrapper.get('[data-slot="table-edit-select-search"]').setValue("");
        await settle();

        // The refetch is held: the cell is loading, and the old match is gone.
        expect(requests.map((request) => request.url)).toEqual(["/o/7?search=", "/o/7?search=ad", "/o/7?search="]);
        expect(wrapper.find('[data-slot="table-edit-select-loading"]').exists()).toBe(true);
        expect(wrapper.find('[data-oriel-option="2"]').exists()).toBe(false);
    });

    it("leaves its loading state once a failed first page settles", async () => {
        vi.spyOn(toast, "error").mockImplementation(() => 0);
        const wrapper = mountCell(
            { type: "select", editable: { url: "/c" }, optionsPerRecord: true, optionsUrl: "/o/{key}", searchableOptions: true, optionsSearchDebounce: 0 },
            { value: null },
        );

        await openCombo(wrapper);

        expect(wrapper.find('[data-slot="table-edit-select-loading"]').exists()).toBe(true);

        requests[0]!.respond(401, {});
        await settle();
        await settle();

        expect(toast.error).toHaveBeenCalledTimes(1);
        expect(wrapper.find('[data-slot="table-edit-select-loading"]').exists()).toBe(false);
        expect(wrapper.find('[data-slot="table-edit-select-empty"]').exists()).toBe(true);
    });

    it("falls back to the table's words, and to the loading word while searching", async () => {
        const wrapper = mountCell(
            { type: "select", editable: { url: "/c" }, optionsPerRecord: true, optionsUrl: "/o/{key}", searchableOptions: true, optionsSearchDebounce: 0 },
            { value: null },
        );

        await openCombo(wrapper);
        requests[0]!.respond(200, [{ value: 1, label: "Ada" }]);
        await settle();
        await settle();

        await wrapper.get('[data-slot="table-edit-select-search"]').setValue("zz");
        await debounced();

        expect(wrapper.get('[data-slot="table-edit-select-searching"]').text()).toBe("Loading…");
    });
});

describe("the author's input bag (v5's extraInputAttributes on the editable columns)", () => {
    const BAG = { "data-testid": "the-control", onfocus: "void 0", class: "author-class", "aria-label": "Author name" };
    const OPTIONS = [{ value: "a", label: "A" }, { value: "b", label: "B" }];

    // Each editable presentation and the control its bag must reach.
    const CELLS: Array<[string, Record<string, unknown>, unknown, string, string]> = [
        ["a text input", { type: "text-input", editable: { url: "/c" } }, { value: "x" }, "input", "table-edit-input"],
        ["a checkbox", { type: "checkbox", editable: { url: "/c" } }, { value: true }, "button[role='checkbox']", "table-edit-checkbox"],
        ["a listbox select", { type: "select", editable: { url: "/c" }, options: OPTIONS }, { value: "a" }, "button[role='combobox']", "table-edit-select"],
        ["a native select", { type: "select", editable: { url: "/c" }, options: OPTIONS, native: true }, { value: "a" }, "select", "native-select"],
        ["a searchable select", { type: "select", editable: { url: "/c" }, options: OPTIONS, searchableOptions: true }, { value: "a" }, "input[role='combobox']", "table-edit-select-search"],
    ];

    it.each(CELLS)("reaches %s as written, the author's key beating the cell's name, and keeps the cell's own identity", (_name, column, cell, selector, slot) => {
        const wrapper = mountCell({ ...column, extraInputAttributes: BAG }, cell);
        const control = wrapper.get("[data-testid='the-control']");

        expect(control.element.matches(selector)).toBe(true);
        expect(control.attributes("onfocus")).toBe("void 0");
        expect(control.classes()).toContain("author-class");
        expect(control.attributes("aria-label")).toBe("Author name");
        expect(control.attributes("data-slot")).toBe(slot);
        expect(wrapper.findAll("[data-testid='the-control']")).toHaveLength(1);
    });

    it.each(CELLS)("draws nothing of it on %s when the column set none", (_name, column, cell) => {
        const wrapper = mountCell(column, cell);

        expect(wrapper.find("[data-testid]").exists()).toBe(false);
        expect(wrapper.find("[onfocus]").exists()).toBe(false);
    });

    it("keeps the pending marker the cell's own, whatever the bag names", async () => {
        const wrapper = mountCell({ type: "text-input", editable: { url: "/c" }, extraInputAttributes: { "data-oriel-pending": "forged", "data-slot": "stolen" } }, { value: "x" });

        expect(wrapper.find('[data-slot="table-edit-input"]').exists()).toBe(true);
        expect(wrapper.find('[data-slot="stolen"]').exists()).toBe(false);
        expect(wrapper.get('[data-slot="table-edit-input"]').attributes("data-oriel-pending")).not.toBe("forged");
    });

    it("keeps the control disabled while it is saving or has no endpoint, whatever the bag says about disabled", () => {
        const idle = mountCell({ type: "text-input", editable: { url: "/c" }, extraInputAttributes: { disabled: false } }, { value: "x" });
        const inert = mountCell({ type: "text-input", extraInputAttributes: { disabled: false } }, { value: "x" });
        const box = mountCell({ type: "checkbox", extraInputAttributes: { disabled: false } }, { value: true });

        // POSITIVE CONTROL: an editable cell with an endpoint is enabled.
        expect(idle.get('[data-slot="table-edit-input"]').attributes("disabled")).toBeUndefined();
        expect(inert.get('[data-slot="table-edit-input"]').attributes("disabled")).toBeDefined();
        expect(box.get('[data-slot="table-edit-checkbox"]').attributes("disabled")).toBeDefined();
    });
});

describe("the editable select's empty choice and create url", () => {
    function mountSelect(column: Record<string, unknown>, value: unknown = "todo") {
        return mount(OrielTableEditableSelect, {
            props: {
                column: { key: "field", label: "Field", type: "select", editable: { url: "/c" }, options: [{ value: "todo", label: "To do" }], ...column },
                cell: { value },
                serverCell: undefined,
                rowKey: "7",
                controlLabel: "Field for Apollo",
                value,
                pending: false,
                disabled: false,
                optionsLoadingLabel: "Loading…",
                optionsEmptyLabel: "No options",
                optionsNoResultsLabel: "No results found",
            },
            attachTo: document.body,
        });
    }

    it("commits null for the drawn empty choice, never its sentinel", async () => {
        const wrapper = mountSelect({});

        await wrapper.findComponent(Select).vm.$emit("update:open", true);
        await settle();

        const empty = wrapper.findAllComponents({ name: "SelectItem" }).find((item) => item.text() === "—");

        expect(empty).toBeDefined();

        await wrapper.findComponent(Select).vm.$emit("update:modelValue", empty!.props("value"));

        expect(wrapper.emitted("commit")).toEqual([[null]]);
        expect(JSON.stringify(wrapper.emitted())).not.toContain("__oriel_empty__");

        // The positive control: a real option commits its own value through the same handler.
        await wrapper.findComponent(Select).vm.$emit("update:modelValue", "todo");

        expect(wrapper.emitted("commit")).toEqual([[null], ["todo"]]);

        wrapper.unmount();
    });

    it("opens the create modal on the row's own url, with {key} substituted", async () => {
        useOrielModals().stack.value.splice(0);

        const wrapper = mountSelect({
            createOption: { url: "/oriel-projects/{key}/reviewers", label: "Create reviewer", heading: "New reviewer", fields: [] },
        });

        await wrapper.get('[data-slot="table-edit-select-create"]').trigger("click");
        await settle();

        const stack = useOrielModals().stack.value;

        expect(stack).toHaveLength(1);
        expect(stack[0]!.node.props?.action).toBe("/oriel-projects/7/reviewers");
        expect(stack[0]!.node.props?.method).toBe("post");

        useOrielModals().stack.value.splice(0);
        wrapper.unmount();
    });
});
