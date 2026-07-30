import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick, reactive } from "vue";

/**
 * ADR-0046: the created-option channel, client side. The select mints a token
 * when it opens the create modal, the token rides the modal's submit body, and
 * the pair that comes back is routed to the ONE select still holding it.
 *
 * usePage is stubbed to feed the shared prop the arrival rides, exactly as the
 * toaster test does. Nothing on the routing seam itself is mocked: the real
 * registry, the real modal stack, and the real OrielSelect are mounted, so a
 * pair that does not actually reach the field's state fails these.
 */
const state = vi.hoisted(() => ({ page: undefined as { props: { oriel: { createdOptions: unknown[] } } } | undefined }));

vi.mock("@inertiajs/vue3", () => ({
    usePage: () => state.page,
    router: { visit: () => {} },
    useForm: () => ({}),
}));

import OrielSelect from "@/components/OrielSelect.vue";
import { useOrielModals } from "@/composables/orielModals";
import { CREATED_OPTION_TOKEN_KEY, resetCreatedOptions } from "@/lib/createdOptions";

// The shared prop has to be genuinely reactive, because the arrival is a prop
// change the field watches; a plain object would leave every assertion here
// passing for the wrong reason.
const shared = reactive({ oriel: { createdOptions: [] as unknown[] } });

state.page = { props: shared };

const CREATE_NODE = {
    type: "select",
    props: {},
    children: [{ type: "text-input", props: { name: "name", label: "Name" } }],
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
        resetCreatedOptions();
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

        expect(node?.children).toHaveLength(1);
        expect(node?.children?.[0]?.props?.name).toBe("name");
        const modal = node?.props?.modal as { heading?: string; submitLabel?: string } | undefined;

        expect(modal?.heading).toBe("New team");
        // The submit label defaults to the same localized word the button
        // carries, which is v5's default for this modal. Without it the generic
        // form default showed, which the visual review caught and no assertion
        // would have.
        expect(modal?.submitLabel).toBe("Create");
    });

    it("appends the created pair AND selects it, showing the new label", async () => {
        const wrapper = mountSelect();

        await wrapper.find("[data-oriel-select-create]").trigger("click");

        shared.oriel.createdOptions = [{ token: tokenOnTopModal(), value: 7, label: "Reliability" }];
        await nextTick();
        await nextTick();

        // Rule 11: the property the reader describes is the VISIBLE selected
        // label, not merely that some state changed. reka writes the display
        // value through the combobox input.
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

    it("routes to the select that asked, leaving a second select on the page untouched", async () => {
        const first = mountSelect();
        const second = mountSelect({ name: "other_team_id" });

        // BOTH selects have a create modal open and a token outstanding. That is
        // what makes this a routing test: with only one token registered, any
        // implementation that ignores the token entirely still lands on the right
        // field, which is exactly how a mutation that consumed the first pending
        // handler survived the first version of this case.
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
