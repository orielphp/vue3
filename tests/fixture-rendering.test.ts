import { mount } from "@vue/test-utils";
import { nextTick } from "vue";
import { describe, expect, it, vi } from "vitest";

// The form fixtures mount OrielForm, which builds an Inertia form; stub it
// so fixture rendering stays hermetic (no Inertia app, no network).
vi.mock("@inertiajs/vue3", async () => {
    const { makeStubForm } = await import("./oriel-form-stub");

    return {
        useForm: (method: string, url: string, data: Record<string, unknown>) =>
            makeStubForm(method, url, data),
    };
});

import type { OrielEnvelope, OrielNode } from "@/index";
import { OrielNodeRenderer, OrielRenderer } from "@/index";
import { installConsoleGuard } from "./console-guard";
import { fixtureFiles, loadFixture } from "./fixtures";

installConsoleGuard();

/**
 * One rendering assertion per fixture, keyed by path relative to the
 * fixtures dir. The coverage guard below fails when a fixture has no
 * entry here.
 */
const fixtureAssertions: Record<string, () => void | Promise<void>> = {
    "nodes/heading.json": () => {
        const node = loadFixture<OrielNode>("nodes/heading.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const heading = wrapper.find("h1");
        expect(heading.exists()).toBe(true);
        expect(heading.text()).toBe("Oriel link check");
        expect(wrapper.find("h2").exists()).toBe(false);
    },

    "nodes/badge.json": () => {
        const node = loadFixture<OrielNode>("nodes/badge.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const badge = wrapper.find('[data-slot="badge"]');
        expect(badge.exists()).toBe(true);
        expect(badge.classes()).toContain("bg-primary");
        expect(badge.classes()).toContain("text-primary-foreground");
        expect(badge.text()).toBe("Rendered by @oriel/vue3");
    },

    "nodes/badge-color.json": () => {
        const node = loadFixture<OrielNode>("nodes/badge-color.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const badge = wrapper.find('[data-slot="badge"]');
        expect(badge.exists()).toBe(true);
        expect(badge.attributes("class")).toContain("destructive");
        expect(badge.text()).toBe("Overdue");
    },

    "nodes/grid.json": () => {
        const node = loadFixture<OrielNode>("nodes/grid.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const grid = wrapper.find(".grid");
        expect(grid.classes()).toEqual(
            expect.arrayContaining(["grid", "gap-4", "grid-cols-1", "md:grid-cols-2", "xl:grid-cols-4"]),
        );

        const items = grid.element.children;
        expect(items).toHaveLength(3);
        expect(items[0]?.className.split(" ")).toEqual(["col-span-1", "lg:col-span-2"]);
        expect(items[1]?.className.split(" ")).toEqual(["col-span-1", "md:col-span-2", "xl:col-span-3"]);
        expect(items[2]?.className.split(" ")).toEqual(["col-span-full"]);
    },

    "nodes/section.json": () => {
        const node = loadFixture<OrielNode>("nodes/section.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const trigger = wrapper.find('[data-slot="card-title"] h2 button');
        expect(trigger.text()).toContain("Rate limiting");
        expect(trigger.attributes("aria-expanded")).toBe("false");
        expect(wrapper.find('[data-slot="card-description"]').text()).toBe(
            "Prevent abuse by limiting the number of requests per period",
        );

        // collapsed: the content stays in the DOM but is hidden.
        const content = wrapper.find('[data-slot="card-content"]');
        expect(content.exists()).toBe(true);
        expect((content.element as HTMLElement).style.display).toBe("none");
    },

    "nodes/fieldset.json": () => {
        const node = loadFixture<OrielNode>("nodes/fieldset.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const fieldset = wrapper.find("fieldset");
        expect(fieldset.exists()).toBe(true);
        expect(fieldset.find("legend").text()).toBe("Address");

        const grid = fieldset.find(".grid");
        expect(grid.classes()).toEqual(
            expect.arrayContaining(["grid-cols-1", "lg:grid-cols-3"]),
        );
        expect(grid.element.children[0]?.className.split(" ")).toEqual(["col-span-1", "lg:col-span-2"]);
    },

    "pages/layout.json": () => {
        const envelope = loadFixture<OrielEnvelope>("pages/layout.json");
        const wrapper = mount(OrielRenderer, { props: { envelope } });

        const section = wrapper.find('[data-slot="card"]');
        expect(section.find("h2").text()).toBe("Layout demo");

        // The grid inside the section content defaults to the two-column
        // lg-up shorthand.
        const grid = section.find('[data-slot="card-content"]').find(".grid .grid");
        expect(grid.classes()).toEqual(
            expect.arrayContaining(["grid-cols-1", "lg:grid-cols-2"]),
        );

        const fieldsetItem = grid.find("fieldset").element.parentElement;
        expect(fieldsetItem?.className.split(" ")).toEqual(["col-span-full"]);
        expect(grid.find("fieldset legend").text()).toBe("Address");
    },

    "pages/basic-page.json": () => {
        const envelope = loadFixture<OrielEnvelope>("pages/basic-page.json");
        const wrapper = mount(OrielRenderer, { props: { envelope } });

        const stack = wrapper.element as HTMLElement;
        expect(stack.style.gap).toBe("1.5rem");

        const card = wrapper.find('[data-slot="card"]');
        expect(card.exists()).toBe(true);
        expect(card.classes()).toContain("bg-card");

        const header = wrapper.find('[data-slot="card-header"]');
        expect(header.exists()).toBe(true);
        expect(header.find("h2").text()).toBe("Oriel link check");

        const content = wrapper.find('[data-slot="card-content"]');
        expect(content.find(".grid").classes()).toEqual(
            expect.arrayContaining(["grid", "gap-4", "grid-cols-1"]),
        );
        expect(content.text()).toContain("Core (oriel/oriel): dev-main");
        expect(content.text()).toContain("Renderer (@oriel/vue3): 0.0.0");

        const badge = wrapper.find('[data-slot="badge"]');
        expect(badge.exists()).toBe(true);
        expect(badge.text()).toBe("Rendered by @oriel/vue3");

        const vnodeKeys = wrapper
            .findAllComponents(OrielNodeRenderer)
            .map((child) => child.vm.$.vnode.key)
            .filter((key) => key != null);
        expect(vnodeKeys).toContain("core-version");
        expect(vnodeKeys).toContain("renderer-version");
    },

    "nodes/text-color.json": () => {
        const node = loadFixture<OrielNode>("nodes/text-color.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const span = wrapper.find("span");
        expect(span.exists()).toBe(true);
        expect(span.text()).toBe("Last updated just now");
        expect(span.classes()).toContain("text-muted-foreground");
    },

    "nodes/text-input.json": () => {
        const node = loadFixture<OrielNode>("nodes/text-input.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const input = wrapper.find('[data-slot="input"]');
        expect(input.exists()).toBe(true);
        expect(input.attributes("placeholder")).toBe("you@example.com");

        const label = wrapper.find('[data-slot="field-label"]');
        expect(label.text()).toContain("Email address");
        expect(label.text()).toContain("*");
        expect(wrapper.find('[data-slot="field-description"]').text()).toBe("We never share your email.");
    },

    "nodes/textarea.json": () => {
        const node = loadFixture<OrielNode>("nodes/textarea.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const textarea = wrapper.find('[data-slot="textarea"]');
        expect(textarea.exists()).toBe(true);
        expect(textarea.attributes("rows")).toBe("6");
        expect(wrapper.find('[data-slot="field-label"]').text()).toContain("Message");
    },

    "nodes/checkbox.json": () => {
        const node = loadFixture<OrielNode>("nodes/checkbox.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const checkbox = wrapper.find('[data-slot="checkbox"]');
        expect(checkbox.exists()).toBe(true);
        expect(checkbox.attributes("aria-checked")).toBe("true");
        expect(wrapper.find('[data-slot="field-label"]').text()).toContain("Subscribe to the newsletter");
    },

    "nodes/form.json": () => {
        const node = loadFixture<OrielNode>("nodes/form.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find("form").exists()).toBe(true);
        expect(wrapper.find('[data-slot="button"]').text()).toBe("Subscribe");
        expect(wrapper.find('[data-slot="input"]').exists()).toBe(true);
        expect(wrapper.find('[data-slot="checkbox"]').exists()).toBe(true);
    },

    "nodes/select.json": () => {
        const node = loadFixture<OrielNode>("nodes/select.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="select-trigger"]').exists()).toBe(true);
        expect(wrapper.find('[data-slot="field-label"]').text()).toContain("Country");
    },

    "nodes/select-multiple.json": () => {
        const node = loadFixture<OrielNode>("nodes/select-multiple.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // ADR-0031 D4: the chips combobox renders with the default's chip
        // labelled from the options and the remove aria interpolated.
        expect(wrapper.find("[data-oriel-select-combobox]").exists()).toBe(true);

        const chip = wrapper.find('[data-oriel-select-chip="editor"]');
        expect(chip.exists()).toBe(true);
        expect(chip.text()).toContain("Editor");
        expect(chip.find("button").attributes("aria-label")).toBe("Remove Editor");
    },

    "nodes/select-searchable.json": async () => {
        const node = loadFixture<OrielNode>("nodes/select-searchable.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // ADR-0031 D5: the prefilled value's label comes from selectedOptions
        // (the edit-value guarantee), rendered with zero fetches (reka applies
        // displayValue on the post-mount tick).
        await nextTick();

        expect(wrapper.find("[data-oriel-select-combobox]").exists()).toBe(true);
        expect((wrapper.find("input").element as HTMLInputElement).value).toBe("Amara Okafor");
    },

    "nodes/toggle.json": () => {
        const node = loadFixture<OrielNode>("nodes/toggle.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const toggle = wrapper.find('[data-slot="switch"]');
        expect(toggle.exists()).toBe(true);
        expect(toggle.attributes("aria-checked")).toBe("true");
        expect(wrapper.find('[data-slot="field-label"]').text()).toContain("Enable notifications");
    },

    "nodes/action.json": () => {
        const node = loadFixture<OrielNode>("nodes/action.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const button = wrapper.get('[data-slot="button"]');
        expect(button.text()).toContain("Send test notification");
        expect(button.classes()).toContain("bg-primary");
        expect(button.attributes("aria-haspopup")).toBeUndefined();
    },

    "nodes/action-confirm.json": () => {
        const node = loadFixture<OrielNode>("nodes/action-confirm.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const button = wrapper.get("button");
        expect(button.text()).toContain("Reset demo data");
        expect(button.attributes("class")).toContain("destructive");
        expect(button.attributes("aria-haspopup")).toBe("dialog");
    },

    "nodes/action-link.json": () => {
        const node = loadFixture<OrielNode>("nodes/action-link.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const button = wrapper.get('[data-slot="button"]');
        expect(button.text()).toContain("View the docs");
        expect(button.attributes("aria-haspopup")).toBeUndefined();
    },

    "nodes/action-group.json": () => {
        const node = loadFixture<OrielNode>("nodes/action-group.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // A labelless top-level group renders the ghost ellipsis trigger, whose
        // accessible name is the localized openMenu string. The menu content is
        // portalled and only mounts once opened, so the closed trigger is what a
        // shallow render asserts; the open menu is covered by the interaction and
        // browser suites.
        const trigger = wrapper.get("button");
        expect(trigger.attributes("aria-haspopup")).toBe("menu");
        expect(trigger.attributes("aria-label")).toBe("Open menu");
    },

    "pages/actions.json": () => {
        const envelope = loadFixture<OrielEnvelope>("pages/actions.json");
        const wrapper = mount(OrielRenderer, { props: { envelope } });

        expect(wrapper.find('[data-slot="card-header"]').find("h2").text()).toBe("Actions");

        const labels = wrapper.findAll("button").map((button) => button.text());
        expect(labels.some((text) => text.includes("Send test notification"))).toBe(true);
        expect(labels.some((text) => text.includes("Reset demo data"))).toBe(true);
    },

    "nodes/table.json": () => {
        const node = loadFixture<OrielNode>("nodes/table.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="table"]').exists()).toBe(true);

        const headers = wrapper.findAll('[data-slot="table-head"]');
        expect(headers.map((head) => head.text())).toEqual(["Name", "Email", "Role"]);

        // sort is name ascending, so the Name header announces it and the rest are none
        expect(headers[0]!.attributes("aria-sort")).toBe("ascending");
        expect(headers[1]!.attributes("aria-sort")).toBe("none");

        // a sortable column gets a header button, a plain one does not
        expect(headers[0]!.find("button").exists()).toBe(true);
        expect(headers[1]!.find("button").exists()).toBe(false);

        const cells = wrapper.findAll('[data-slot="table-cell"]');
        expect(cells).toHaveLength(9);
        expect(wrapper.text()).toContain("Ada Lovelace");
        expect(wrapper.text()).toContain("grace@example.com");
        expect(wrapper.text()).toContain("Member");
    },

    // ADR-0024 amendment: labels derived server-side from unlabeled keys
    // arrive on the wire like any other label; the renderer just shows them.
    "nodes/table-derived-labels.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-derived-labels.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const headers = wrapper.findAll('[data-slot="table-head"]');
        expect(headers.map((head) => head.text())).toEqual(["Email verified at", "Created at", "Is admin"]);
    },

    "pages/table.json": () => {
        const envelope = loadFixture<OrielEnvelope>("pages/table.json");
        const wrapper = mount(OrielRenderer, { props: { envelope } });

        expect(wrapper.find("h1").text()).toBe("Members");
        expect(wrapper.find('[data-slot="table"]').exists()).toBe(true);
        expect(wrapper.findAll('[data-slot="table-head"]')).toHaveLength(3);
        expect(wrapper.text()).toContain("Katherine Johnson");
    },

    "nodes/table-interactive.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-interactive.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="table"]').exists()).toBe(true);

        // search is enabled, a filter is declared, and record actions are set,
        // so the toolbar and a per-row actions cell all render
        expect(wrapper.find('[data-slot="table-search"] input').exists()).toBe(true);
        expect(wrapper.find('[data-slot="table-filters-trigger"]').exists()).toBe(true);
        expect(wrapper.findAll('[data-slot="table-row-actions"]')).toHaveLength(3);
        expect(wrapper.find('[data-slot="table-row-actions"]').text()).toContain("View");

        // The column manager trigger renders because the table has a toggleable
        // column (ADR-0025); subscribed is toggledHiddenByDefault, so the manager
        // starts it hidden and it is absent from the header. The table opts into
        // reorderableColumns() and avatar is fixed(), so avatar pins to the start
        // edge and the other columns follow (ADR-0025 table-level amendment).
        expect(wrapper.find('[data-slot="table-column-manager-trigger"]').exists()).toBe(true);

        const headers = wrapper.findAll('[data-slot="table-head"]');
        expect(headers.map((head) => head.text())).toEqual([
            "Avatar",
            "Name",
            "Email",
            "Role",
            "Actions",
        ]);
        expect(wrapper.text()).toContain("Ada Lovelace");

        // ADR-0024 column display: role renders as a badge and avatar as an image
        // carrying the per-record alt. (subscribed, the boolean-icon column, is
        // hidden by default here; its rendering is covered by the cell tests.)
        expect(wrapper.text()).toContain("Owner");
        const avatar = wrapper.find("img");
        expect(avatar.exists()).toBe(true);
        expect(avatar.attributes("alt")).toBe("Ada Lovelace");
    },

    "nodes/table-filters.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-filters.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="table"]').exists()).toBe(true);

        // ADR-0030: three filter shapes are declared, so the trigger renders,
        // and the multiple role filter carries a default, so the badge counts
        // it (defaults resolve to a value only on the query path; this static
        // fixture stays value-free and badge-free by ADR-0011 D2 determinism).
        expect(wrapper.find('[data-slot="table-filters-trigger"]').exists()).toBe(true);
        expect(wrapper.find('[data-slot="table-filters-count"]').exists()).toBe(false);
        expect(wrapper.text()).toContain("Ada Lovelace");
    },

    "nodes/table-filter-searchable.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-filter-searchable.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // ADR-0031 D7: searchable filters render; the popover combobox itself
        // is covered in table-filters.test.ts, this pins the fixture mounts.
        expect(wrapper.find('[data-slot="table"]').exists()).toBe(true);
        expect(wrapper.find('[data-slot="table-filters-trigger"]').exists()).toBe(true);
        expect(wrapper.text()).toContain("Ada Lovelace");
    },

    "pages/table-interactive.json": () => {
        const envelope = loadFixture<OrielEnvelope>("pages/table-interactive.json");
        const wrapper = mount(OrielRenderer, { props: { envelope } });

        expect(wrapper.find("h1").text()).toBe("Members");
        expect(wrapper.find('[data-slot="table"]').exists()).toBe(true);
        expect(wrapper.find('[data-slot="table-search"] input').exists()).toBe(true);
    },

    "nodes/table-grouped-actions.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-grouped-actions.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="table"]').exists()).toBe(true);
        expect(wrapper.findAll('[data-slot="table-row-actions"]')).toHaveLength(3);

        // Each row keeps the inline View action beside the kebab group trigger.
        const cell = wrapper.get('[data-slot="table-row-actions"]');
        expect(cell.text()).toContain("View");

        const triggers = cell.findAll("button");
        expect(triggers).toHaveLength(2);
        expect(triggers.some((button) => button.attributes("aria-haspopup") === "menu")).toBe(true);
    },

    "nodes/table-record-url.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-record-url.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const rows = wrapper.findAll('[data-slot="table-row"]');
        // rows[0] is the header row; the two data rows follow.
        const firstDataRow = rows[1]!;

        const link = firstDataRow.get("a");
        expect(link.attributes("href")).toBe("/members/1");
        expect(link.attributes("target")).toBe("_blank");
        expect(link.attributes("rel")).toBe("noopener noreferrer");
        expect(link.text()).toBe("Ada Lovelace");

        // formatStateUsing uppercased the role at serialization (ADR-0017 D4).
        expect(wrapper.text()).toContain("OWNER");
        expect(wrapper.text()).toContain("ADMIN");
    },

    "pages/contact-form.json": () => {
        const envelope = loadFixture<OrielEnvelope>("pages/contact-form.json");
        const wrapper = mount(OrielRenderer, { props: { envelope } });

        expect(wrapper.find('[data-slot="card-header"]').find("h2").text()).toBe("Contact us");
        expect(wrapper.find("form").exists()).toBe(true);
        expect(wrapper.find('[data-slot="button"]').text()).toBe("Send message");
        expect(wrapper.findAll('[data-slot="input"]')).toHaveLength(2);
        expect(wrapper.find('[data-slot="select-trigger"]').exists()).toBe(true);
        expect(wrapper.find('[data-slot="textarea"]').exists()).toBe(true);
        expect(wrapper.find('[data-slot="checkbox"]').exists()).toBe(true);
    },

    "nodes/action-modal.json": () => {
        const node = loadFixture<OrielNode>("nodes/action-modal.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // A form-modal action renders only its trigger button; the modal opens
        // through the host on click (ADR-0018 D2), so its fields are not inline.
        const button = wrapper.get("button");
        expect(button.text()).toBe("Edit");
        expect(wrapper.find("form").exists()).toBe(false);
    },

    "nodes/table-bulk-actions.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-bulk-actions.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="table"]').exists()).toBe(true);

        // The selection checkbox column is renderer injected when a bulk action
        // exists (ADR-0019 D2): a header select-all and one checkbox per row.
        expect(wrapper.find('[data-slot="table-select-page"]').exists()).toBe(true);
        expect(wrapper.findAll('[data-slot="table-select-row"]')).toHaveLength(3);

        // A plain toolbar action is always visible; the bulk affordances stay
        // hidden until a row is selected (ADR-0019 D4).
        expect(wrapper.text()).toContain("New member");
        expect(wrapper.find('[data-slot="bulk-action"]').exists()).toBe(false);
        expect(wrapper.find('[data-slot="table-selection-count"]').exists()).toBe(false);
    },

    "nodes/date-picker.json": () => {
        const node = loadFixture<OrielNode>("nodes/date-picker.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // native false elects the vendored calendar: no native date input, a
        // popover trigger showing the placeholder.
        expect(wrapper.find('[data-slot="field-label"]').text()).toContain("Birthday");
        expect(wrapper.find('input[type="date"]').exists()).toBe(false);
        expect(wrapper.find('[data-slot="popover-trigger"]').exists()).toBe(true);
        expect(wrapper.text()).toContain("Select a date");
    },

    "nodes/radio.json": () => {
        const node = loadFixture<OrielNode>("nodes/radio.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="field-label"]').text()).toContain("Plan");
        expect(wrapper.findAll('[data-slot="radio-group-item"]')).toHaveLength(2);
        expect(wrapper.text()).toContain("For power users");
    },

    "nodes/checkbox-list.json": () => {
        const node = loadFixture<OrielNode>("nodes/checkbox-list.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="field-label"]').text()).toContain("Interests");
        const boxes = wrapper.findAll('[data-slot="checkbox"]');
        expect(boxes).toHaveLength(3);
        // default ["news"] seeds the first option checked.
        expect(boxes[0]!.attributes("aria-checked")).toBe("true");
    },

    "nodes/tags-input.json": () => {
        const node = loadFixture<OrielNode>("nodes/tags-input.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="field-label"]').text()).toContain("Skills");
        // The suggestions ride a listbox that reka opens on focus, so a static
        // mount shows the input rather than the options; assert the input renders.
        // Filtering and commit behaviour are covered by the useTagsCombobox unit
        // tests and the playground browser suite.
        expect(wrapper.find('input[placeholder="Add a skill"]').exists()).toBe(true);
    },

    "nodes/key-value.json": () => {
        const node = loadFixture<OrielNode>("nodes/key-value.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="field-label"]').text()).toContain("Metadata");
        const keys = wrapper.findAll('[aria-label="Property"]');
        expect(keys).toHaveLength(1);
        expect((keys[0]!.element as HTMLInputElement).value).toBe("role");
        // reorderable adds the grip.
        expect(wrapper.find('[aria-label="Reorder row"]').exists()).toBe(true);
    },

    "pages/profile-form.json": () => {
        const envelope = loadFixture<OrielEnvelope>("pages/profile-form.json");
        const wrapper = mount(OrielRenderer, { props: { envelope } });

        expect(wrapper.find('[data-slot="card-header"]').find("h2").text()).toBe("Your profile");
        expect(wrapper.find("form").exists()).toBe(true);
        expect(wrapper.find('button[type="submit"]').text()).toBe("Save profile");
        // birthday is native (no native flag on the wire), so a native date input renders.
        expect(wrapper.find('input[type="date"]').exists()).toBe(true);
        expect(wrapper.findAll('[data-slot="radio-group-item"]')).toHaveLength(3);
        expect(wrapper.findAll('[data-slot="checkbox"]')).toHaveLength(3);
    },
};

describe("fixture rendering", () => {
    for (const [fixture, assertion] of Object.entries(fixtureAssertions)) {
        it(`renders ${fixture}`, assertion);
    }

    it("has a rendering test for every fixture", () => {
        const missing = fixtureFiles().filter(
            (fixture) => !(fixture in fixtureAssertions),
        );

        expect(missing, "fixtures without a rendering test").toEqual([]);
    });
});
