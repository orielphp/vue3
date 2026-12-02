import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick, reactive } from "vue";

/**
 * The created-option channel, client side. The select mints a token when it opens the create
 * modal, the token rides the modal's submit body, and the returning pair is routed to the one
 * select holding it.
 *
 * usePage is stubbed to feed the shared prop the arrival rides, as the toaster test does. Nothing
 * on the routing seam is mocked: the real registry, modal stack and OrielSelect are mounted, so a
 * pair that does not reach the field's state fails these.
 */
const state = vi.hoisted(() => ({ page: undefined as { props: { oriel: { createdOptions: unknown[] } } } | undefined }));

vi.mock("@inertiajs/vue3", async () => {
    const { makeStubForm } = await import("./oriel-form-stub");

    return {
        usePage: () => state.page,
        router: { visit: () => {} },
        useForm: (method: string, url: string, data: Record<string, unknown>) => makeStubForm(method, url, data),
    };
});

import OrielModal from "@/components/OrielModal.vue";
import OrielSelect from "@/components/OrielSelect.vue";
import { useOrielModals } from "@/composables/orielModals";
import { CREATED_OPTION_TOKEN_KEY, resetOptionResults } from "@/lib/optionResults";

// The shared prop has to be genuinely reactive, because the arrival is a prop
// change the field watches; a plain object would leave every assertion here
// passing for the wrong reason.
const shared = reactive({ oriel: { createdOptions: [] as unknown[], updatedOptions: [] as unknown[] } });

state.page = { props: shared };

// Both option forms live in named slots, so the node the field reads its create form from is a
// slot.
const CREATE_NODE = {
    type: "select",
    props: {},
    slots: { "create-option": [{ type: "text-input", props: { name: "name", label: "Name" } }] },
};

function mountSelect(overrides: Record<string, unknown> = {}) {
    return mount(OrielSelect, {
        props: {
            name: "team_id",
            label: "Team",
            options: [{ value: 1, label: "Platform" }],
            searchable: true,
            createOption: { url: "/oriel-teams", label: "Create", heading: "New team" },
            node: CREATE_NODE,
            ...overrides,
        },
    });
}

function tokenOnTopModal(): string | undefined {
    const { stack } = useOrielModals();
    const extras = stack.value.at(-1)?.submitExtras;

    return extras?.[CREATED_OPTION_TOKEN_KEY] as string | undefined;
}

describe("the created-option channel", () => {
    beforeEach(() => {
        shared.oriel.createdOptions = [];
        shared.oriel.updatedOptions = [];
        resetOptionResults();
        useOrielModals().closeAll();
    });

    it("carries the correlation token in the create modal's submit body", async () => {
        const wrapper = mountSelect();

        await wrapper.find("[data-oriel-select-create]").trigger("click");

        const { stack } = useOrielModals();

        expect(stack.value).toHaveLength(1);
        expect(stack.value[0]?.node.props?.action).toBe("/oriel-teams");
        expect(stack.value[0]?.node.props?.method).toBe("post");
        expect(tokenOnTopModal()).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    });

    it("opens the modal over the field's own create form, not over its options", async () => {
        const wrapper = mountSelect();

        await wrapper.find("[data-oriel-select-create]").trigger("click");

        const node = useOrielModals().stack.value[0]?.node;

        // The modal's own children are the create SLOT's contents: the modal host
        // renders a form from children, and the select is where the slot is read.
        expect(node?.children).toHaveLength(1);
        expect(node?.children?.[0]?.props?.name).toBe("name");
        const modal = node?.props?.modal as { heading?: string; submitLabel?: string } | undefined;

        expect(modal?.heading).toBe("New team");
        // The submit label defaults to the localized word the button carries, v5's default for
        // this modal; a generic form default would read wrong, which only a visual review would
        // catch.
        expect(modal?.submitLabel).toBe("Create");
    });

    // The two Oriel-only chrome setters reach the same modal keys an Action's modalWidth() and
    // modalSubmitActionLabel() use, so OrielModal needs no change to honour them.
    it("passes a declared submit label and width straight onto the modal node", async () => {
        const wrapper = mountSelect({
            createOption: { url: "/oriel-teams", label: "Create", heading: "New team", submitLabel: "Add it", width: "2xl" },
        });

        await wrapper.find("[data-oriel-select-create]").trigger("click");

        const modal = useOrielModals().stack.value[0]?.node.props?.modal as { submitLabel?: string; width?: string } | undefined;

        expect(modal?.submitLabel).toBe("Add it");
        expect(modal?.width).toBe("2xl");
    });

    // The whole chain the reader sees: the select's declared label reaches the drawn modal form's
    // second submit, and an undeclared one draws no second submit.
    it.each([
        ["draws the declared create-another submit", "Create & create another", "Create & create another"],
        ["draws no create-another submit when none is declared", undefined, null],
    ])("%s in the create modal's form", async (_name, createAnotherLabel, drawn) => {
        const wrapper = mountSelect({
            createOption: { url: "/oriel-teams", label: "Create", heading: "New team", ...(createAnotherLabel ? { createAnotherLabel } : {}) },
        });

        await wrapper.find("[data-oriel-select-create]").trigger("click");

        const modal = mount(OrielModal, {
            props: { node: useOrielModals().stack.value[0]!.node, chrome: { close: "Close", loading: "Loading", fetchError: "Could not load.", fetchRetry: "Try again" } },
        });
        await nextTick();
        const form = document.body.querySelector('[data-slot="dialog-content"] form');

        expect(form).not.toBeNull();
        expect(form!.querySelector('[data-slot="create-another"]')?.textContent?.trim() ?? null).toBe(drawn);

        modal.unmount();
    });

    it("omits width entirely when none is declared, so the modal keeps its own default", async () => {
        // The negative control beside the assertion above: an absent key rather
        // than a serialized default is what lets OrielModal fall back.
        const wrapper = mountSelect();

        await wrapper.find("[data-oriel-select-create]").trigger("click");

        const modal = useOrielModals().stack.value[0]?.node.props?.modal as Record<string, unknown> | undefined;

        expect(modal).not.toHaveProperty("width");
    });

    it("appends the created pair AND selects it, showing the new label", async () => {
        const wrapper = mountSelect();

        await wrapper.find("[data-oriel-select-create]").trigger("click");

        shared.oriel.createdOptions = [{ token: tokenOnTopModal(), value: 7, label: "Reliability" }];
        await nextTick();
        await nextTick();

        // The property the reader describes is the visible selected label, not merely that some
        // state changed; reka writes the display value through the combobox input.
        expect((wrapper.find("input").element as HTMLInputElement).value).toBe("Reliability");
    });

    it("appends to the array under multiple(), rather than replacing the selection", async () => {
        const wrapper = mountSelect({
            multiple: true,
            default: [1],
            options: [{ value: 1, label: "Platform" }],
        });

        await wrapper.find("[data-oriel-select-create]").trigger("click");

        shared.oriel.createdOptions = [{ token: tokenOnTopModal(), value: 7, label: "Reliability" }];
        await nextTick();
        await nextTick();

        expect(wrapper.find('[data-oriel-select-chip="1"]').text()).toContain("Platform");
        expect(wrapper.find('[data-oriel-select-chip="7"]').text()).toContain("Reliability");
    });

    // The assertion a green DOM cannot fake. A token is consumed on arrival (added to the
    // module-level seen set, deleted from the handler map), so a second create in one open
    // re-sending the first token would short-circuit before the unclaimed-token warning and be
    // dropped in silence.
    it("mints a fresh token after each arrival, so a second create in one open is not dropped", async () => {
        const wrapper = mountSelect({ multiple: true, default: [] });

        await wrapper.find("[data-oriel-select-create]").trigger("click");

        const first = tokenOnTopModal();

        shared.oriel.createdOptions = [{ token: first, value: 7, label: "Reliability" }];
        await nextTick();
        await nextTick();

        // The token on the still-open modal has changed; otherwise the second submit would carry a
        // token the registry already consumed.
        const second = tokenOnTopModal();

        expect(second).toBeDefined();
        expect(second).not.toBe(first);

        shared.oriel.createdOptions = [{ token: second, value: 9, label: "Platform two" }];
        await nextTick();
        await nextTick();

        // Both created options landed, which is what the first one arriving and
        // the second being dropped would look like exactly one of.
        expect(wrapper.find('[data-oriel-select-chip="7"]').text()).toContain("Reliability");
        expect(wrapper.find('[data-oriel-select-chip="9"]').text()).toContain("Platform two");
    });

    it("routes to the select that asked, leaving a second select on the page untouched", async () => {
        const first = mountSelect();
        const second = mountSelect({ name: "other_team_id" });

        // Both selects have a create modal open and a token outstanding, which makes this a
        // routing test: with one token registered, an implementation ignoring the token still
        // lands on the right field.
        await first.find("[data-oriel-select-create]").trigger("click");

        const firstToken = tokenOnTopModal();

        await second.find("[data-oriel-select-create]").trigger("click");

        const secondToken = tokenOnTopModal();

        expect(firstToken).not.toBe(secondToken);

        shared.oriel.createdOptions = [{ token: secondToken, value: 7, label: "Reliability" }];
        await nextTick();
        await nextTick();

        expect((second.find("input").element as HTMLInputElement).value).toBe("Reliability");
        expect((first.find("input").element as HTMLInputElement).value).toBe("");
    });

    it("is idempotent when the same pair arrives twice", async () => {
        const wrapper = mountSelect({ multiple: true, default: [] });

        await wrapper.find("[data-oriel-select-create]").trigger("click");

        const pair = { token: tokenOnTopModal(), value: 7, label: "Reliability" };

        shared.oriel.createdOptions = [pair];
        await nextTick();
        await nextTick();

        shared.oriel.createdOptions = [pair, { ...pair }];
        await nextTick();
        await nextTick();

        // A doubled flash must not append the same option twice.
        expect(wrapper.findAll('[data-oriel-select-chip="7"]')).toHaveLength(1);
    });

    it("drops a pair no select is waiting on, and says so in development", async () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const wrapper = mountSelect();

        shared.oriel.createdOptions = [{ token: "no-such-token-here", value: 7, label: "Reliability" }];
        await nextTick();
        await nextTick();

        expect((wrapper.find("input").element as HTMLInputElement).value).toBe("");
        expect(warn).toHaveBeenCalledWith(expect.stringContaining("no select is waiting on"));

        warn.mockRestore();
    });

    it("stops waiting when the field unmounts, so a late pair reaches nothing", async () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const wrapper = mountSelect();

        await wrapper.find("[data-oriel-select-create]").trigger("click");

        const token = tokenOnTopModal();

        wrapper.unmount();

        const survivor = mountSelect({ name: "survivor" });

        shared.oriel.createdOptions = [{ token, value: 7, label: "Reliability" }];
        await nextTick();
        await nextTick();

        expect((survivor.find("input").element as HTMLInputElement).value).toBe("");
        expect(warn).toHaveBeenCalledWith(expect.stringContaining("no select is waiting on"));

        warn.mockRestore();
    });

    it("renders no affordance and registers nothing when the field declares no create form", async () => {
        // The positive control for the suppression above: the same mount with
        // the chrome present does render the button (asserted throughout this
        // file), so its absence here is the flag, not a broken render.
        const wrapper = mountSelect({ createOption: undefined });

        expect(wrapper.find("[data-oriel-select-create]").exists()).toBe(false);
        expect(wrapper.find("[data-oriel-select-combobox]").exists()).toBe(true);
    });
});

/**
 * The edited half of the channel. The instruction differs: an arriving edit replaces the label of
 * an option already there and leaves the selection alone, where a create appends and selects.
 */
describe("the edited-option channel", () => {
    function mountEditable(overrides: Record<string, unknown> = {}) {
        return mountSelect({
            searchable: false,
            default: 1,
            editOption: { url: "/oriel-teams/{key}", label: "Edit", heading: "Rename team", submitLabel: "Save" },
            node: {
                type: "select",
                props: {},
                slots: {
                    "create-option": [{ type: "text-input", props: { name: "name", label: "Name" } }],
                    "edit-option": [{ type: "text-input", props: { name: "name", label: "Name" } }],
                },
            },
            ...overrides,
        });
    }

    beforeEach(() => {
        shared.oriel.createdOptions = [];
        shared.oriel.updatedOptions = [];
        resetOptionResults();
        useOrielModals().closeAll();
    });

    it("asks for no prefill on the CREATE modal, which opens on field defaults", async () => {
        // The positive control for the assertion above: a create modal that fetched
        // its own url would be reading a collection endpoint on open.
        const wrapper = mountEditable();

        await wrapper.find("[data-oriel-select-create]").trigger("click");

        expect(useOrielModals().stack.value[0]?.prefillUrl).toBeUndefined();
    });

    it("substitutes the selected value into the url, which the wire left as {key}", async () => {
        const wrapper = mountEditable();

        await wrapper.find("[data-oriel-select-edit]").trigger("click");

        const node = useOrielModals().stack.value[0]?.node;

        expect(node?.props?.action).toBe("/oriel-teams/1");
        expect(tokenOnTopModal()).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    });

    it("asks the modal to PREFILL, and hands it the url to fetch", async () => {
        // The fill is a request the client makes, so the instruction that makes it is asserted.
        // The prefillUrl on the modal instance is asserted separately, because a node marker
        // alone, unresolved into the open() call, would declare a prefill and fetch nothing.
        const wrapper = mountEditable();

        await wrapper.find("[data-oriel-select-edit]").trigger("click");

        expect(useOrielModals().stack.value[0]?.prefillUrl).toBe("/oriel-teams/1");

        const modal = useOrielModals().stack.value[0]?.node.props?.modal as
            | { heading?: string; submitLabel?: string; prefill?: boolean }
            | undefined;

        expect(modal?.prefill).toBe(true);
        expect(modal?.heading).toBe("Rename team");
        // Labelled Edit and submitted with Save, which is v5's own pairing on this
        // modal and the one place the two option modals differ in chrome.
        expect(modal?.submitLabel).toBe("Save");
    });

    it("opens the modal over the EDIT slot, not over the create one", async () => {
        const wrapper = mountEditable({
            node: {
                type: "select",
                props: {},
                slots: {
                    "create-option": [{ type: "text-input", props: { name: "name", label: "Name" } }],
                    "edit-option": [{ type: "text-input", props: { name: "renamed_to", label: "New name" } }],
                },
            },
        });

        await wrapper.find("[data-oriel-select-edit]").trigger("click");

        expect(useOrielModals().stack.value[0]?.node.children?.[0]?.props?.name).toBe("renamed_to");
    });

    it("replaces the label of the option it names, in the list the reader reads it from", async () => {
        const wrapper = mountEditable();

        await wrapper.find("[data-oriel-select-edit]").trigger("click");

        shared.oriel.updatedOptions = [{ token: tokenOnTopModal(), value: 1, label: "Platform renamed" }];
        await nextTick();
        await nextTick();

        // The property under test is the visible label of the selection. The plain listbox renders
        // its trigger from the item it was given, so replacing only the label map would pass a
        // weaker assertion and fail this one.
        expect(wrapper.find('[data-oriel-select="team_id"]').text()).toContain("Platform renamed");
    });

    it("keeps the selected VALUE across an edit, which is v5's semantics", async () => {
        const wrapper = mountEditable();

        await wrapper.find("[data-oriel-select-edit]").trigger("click");

        shared.oriel.updatedOptions = [{ token: tokenOnTopModal(), value: 1, label: "Platform renamed" }];
        await nextTick();
        await nextTick();

        // The label changed and the key did not, so a form submitted now still posts
        // the same team. The negative control is the created case above, which does
        // move the selection.
        expect(wrapper.find('[data-oriel-select="team_id"]').text()).not.toContain("Platform,");
        await wrapper.find("[data-oriel-select-edit]").trigger("click");
        expect(useOrielModals().stack.value.at(-1)?.node.props?.action).toBe("/oriel-teams/1");
    });

    it("still opens the list on click after an edit remounted the combobox (R2-02)", async () => {
        const wrapper = mountEditable({ searchable: true });
        const opens = () => wrapper.get("input").attributes("aria-expanded");

        // The positive control: a click opens the list of a select no edit has remounted.
        const control = mountEditable({ searchable: true });

        await control.get("input").trigger("click");
        expect(control.get("input").attributes("aria-expanded")).toBe("true");
        expect(opens()).toBe("false");

        await wrapper.find("[data-oriel-select-edit]").trigger("click");
        shared.oriel.updatedOptions = [{ token: tokenOnTopModal(), value: 1, label: "Platform renamed" }];
        await nextTick();
        await nextTick();

        await wrapper.get("input").trigger("click");

        expect(opens()).toBe("true");
    });

    it("routes an edited pair to the select that asked, leaving one still waiting untouched", async () => {
        // The same non-degenerate staging as the created case: the edit path mints its own token
        // and registers its own handler, so a router taking the first pending handler would land
        // the edit on the wrong field even with the create case green.
        const first = mountEditable();
        const second = mountEditable({ name: "other_team_id" });

        await first.find("[data-oriel-select-edit]").trigger("click");

        const firstToken = tokenOnTopModal();

        await second.find("[data-oriel-select-edit]").trigger("click");

        const secondToken = tokenOnTopModal();

        expect(firstToken).not.toBe(secondToken);

        shared.oriel.updatedOptions = [{ token: secondToken, value: 1, label: "Renamed by the second" }];
        await nextTick();
        await nextTick();

        expect(second.find('[data-oriel-select="other_team_id"]').text()).toContain("Renamed by the second");
        expect(first.find('[data-oriel-select="team_id"]').text()).toContain("Platform");
        expect(first.find('[data-oriel-select="team_id"]').text()).not.toContain("Renamed by the second");
    });

    it("takes the instruction from the KEY, not from the modal that was opened", async () => {
        // The two-keys decision, from the consuming side: both handlers are registered per token
        // and the share key picks one, so the key does real work. Here the reader opened the edit
        // modal and the route flashed a created pair, as a route that creates a record does, so it
        // appends and selects.
        const wrapper = mountEditable();

        await wrapper.find("[data-oriel-select-edit]").trigger("click");

        shared.oriel.createdOptions = [{ token: tokenOnTopModal(), value: 9, label: "A different team" }];
        await nextTick();
        await nextTick();

        expect(wrapper.find('[data-oriel-select="team_id"]').text()).toContain("A different team");
    });

    it("replaces rather than appends when a CREATE modal's route flashes an edited pair", async () => {
        // The mirror of the case above, and the positive control for it: the same
        // select, the other modal, the other key. Option 1 is renamed in place and no
        // second option appears, so the two keys are distinguishable in both
        // directions rather than in one.
        const wrapper = mountEditable();

        await wrapper.find("[data-oriel-select-create]").trigger("click");

        shared.oriel.updatedOptions = [{ token: tokenOnTopModal(), value: 1, label: "Platform renamed" }];
        await nextTick();
        await nextTick();

        const trigger = wrapper.find('[data-oriel-select="team_id"]');

        expect(trigger.text()).toContain("Platform renamed");
        expect(trigger.text()).not.toContain("Platform,");
    });

    it("renders no edit affordance while nothing is selected, and one as soon as something is", async () => {
        // v5's `visible(fn () => filled($this->getState()))`, and its own positive
        // control: an edit modal with no selection has no url to build.
        const wrapper = mountEditable({ default: "" });

        expect(wrapper.find("[data-oriel-select-edit]").exists()).toBe(false);
        expect(wrapper.find("[data-oriel-select-create]").exists()).toBe(true);

        const selected = mountEditable({ default: 1 });

        expect(selected.find("[data-oriel-select-edit]").exists()).toBe(true);
    });

    it("renders no edit affordance when the field declares no edit form", async () => {
        const wrapper = mountEditable({ editOption: undefined });

        expect(wrapper.find("[data-oriel-select-edit]").exists()).toBe(false);
    });

});
