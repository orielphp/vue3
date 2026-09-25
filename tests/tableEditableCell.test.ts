import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent } from "vue";
import { toast } from "vue-sonner";
import OrielTableEditableCell from "@/components/table/OrielTableEditableCell.vue";
import { Select } from "@/components/ui/select";
import { resetInlineBag } from "@/lib/inlineBag";
import { clearXsrfCookie, lastBody as bodyOf, settle, stubXhr, type CapturedRequest } from "./xhr-stub";

// ADR-0033 C1/C2: the three editable presentations, their commit semantics, and
// the tolerance fallback for a type the renderer does not know. The transport
// is Inertia's own client (the 2026-07-25 amendment), so these drive it through
// a fake XMLHttpRequest rather than stubbing fetch.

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

    // ---- ADR-0061 V1: per-row and lazy option sources ----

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

        // Rule 9: the REQUEST is the behaviour. The row key is substituted, and
        // the term is the empty one the lazy mode asks for.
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
            // No selectedOptions: the server could not name this value, so the
            // raw value shows until the list can (ADR-0031 D5's honest omission).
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
    // does not open it — it only runs the handler this layer is here to pin. Both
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
        // The defect the live pass found: the server answers a committed edit with
        // the options the row offers NOW, and the cell used to keep rendering the
        // set it was first painted with. A status that has just become active
        // offers a different transition set, and no client can derive that.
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
        // ADR-0035 Part B widened the treatment from 419 to the shared expired
        // classification, so an auth middleware answering 401 says the same thing
        // rather than falling through to the generic failure message.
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
 * ADR-0094, executing ADR-0083 D3. What distinguishes this from the toggle is
 * ONLY the drawn control, so the assertions are the two things the refusal
 * argument turned on: the announced role, and the native input a `name` brings
 * with it — which neither primitive emits without one.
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

    it("announces checkbox rather than switch, which is the whole of why it exists", () => {
        const checkbox = mountCell({ type: "checkbox", editable: { url: "/c" } }, { value: true });
        const toggle = mountCell({ type: "toggle", editable: { url: "/c" } }, { value: true });

        expect(checkbox.get('[data-slot="table-edit-checkbox"]').attributes("role")).toBe("checkbox");
        expect(toggle.get('[data-slot="table-edit-toggle"]').attributes("role")).toBe("switch");
        expect(checkbox.get('[data-slot="table-edit-checkbox"]').attributes("aria-label")).toBe("Field for Apollo");
    });

    // THE GATE IS reka's AND IT IS NOT THE NAME ALONE, which a live check found
    // and this test would otherwise have got right for the wrong reason.
    // `useFormControl` resolves to `Boolean(el.closest("form"))`, so a named
    // control still emits nothing outside a form — which is correct, a control
    // with nowhere to post has nothing to contribute. Both halves are asserted
    // with the element really attached, because an unattached ref makes reka's
    // own computed default to true and the assertion pass on nothing.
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

            // The control before this change, and still the default: an
            // ARIA-emulating button with nothing to post.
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

        // Rule 9: the term is something the CLIENT does, so the REQUEST is the
        // assertion. A DOM-only check would pass on a combobox that filtered
        // locally and never asked the server at all, which is the whole
        // difference between this member and a cosmetic input.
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
    // The clear affordance is not a search result. A row that offers no
    // candidate can still be emptied, which is what the listbox mode beside this
    // one has always done, and gating the placeholder on the list state would
    // have made "no candidates" quietly mean "cannot be cleared".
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
    // The defect this pins was found in the browser and is invisible to a DOM
    // snapshot taken before a selection: reka rewrites the input from its own
    // resetSearchTerm on every pick and close, and with no displayValue it writes
    // the stringified MODEL, so the cell showed a raw id the moment a reader
    // chose something. v-model alone cannot cover that, and displayValue alone
    // cannot cover the mount.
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
        (wrapper.vm as unknown as { labelForComboValue: (v: unknown) => string }).labelForComboValue(2),
    ).toBe("Grace Hopper");

    // The positive control for the fallback: a value no list explains still
    // reads as itself rather than as an empty cell.
    expect(
        (wrapper.vm as unknown as { labelForComboValue: (v: unknown) => string }).labelForComboValue(99),
    ).toBe("99");
});
