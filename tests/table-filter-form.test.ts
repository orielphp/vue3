import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import { Select } from "@/components/ui/select";
import OrielTableFilterSchema from "@/components/table/OrielTableFilterSchema.vue";
import OrielTableFilters from "@/components/table/OrielTableFilters.vue";
import type { FilterFields, TableFilterState } from "@/composables/orielTableState";
import type { TableTr } from "@/lib/tableTranslations";
import { installConsoleGuard } from "./console-guard";

// ADR-0051 D1/D4a: the filter form BODY (extracted from the toolbar's popover)
// and the standalone form context a schema filter renders through. Mounted
// directly (no OrielNodeRenderer, no Inertia mock): OrielTableFilters and
// OrielTableFilterSchema drive their whole surface off callback props, so a
// bare @vue/test-utils mount exercises exactly the same wiring the popover,
// a future modal, or a future inline block would each drive it through.
installConsoleGuard();

const tr: TableTr = (_key, fallback) => fallback;

const ROLE_FILTER: TableFilterState = {
    name: "role",
    label: "Role",
    options: [
        { value: "admin", label: "Admin" },
        { value: "member", label: "Member" },
    ],
};

const BASE_FILTER: TableFilterState = { name: "recent", label: "Recent signups", type: "base" };

const TERNARY_FILTER: TableFilterState = {
    name: "verified",
    label: "Verified",
    type: "ternary",
    trueLabel: "Yes",
    falseLabel: "No",
};

const PUBLISHED_FILTER: TableFilterState = {
    name: "published",
    label: "Published",
    type: "base",
    schema: [
        { type: "text-input", props: { name: "from", label: "From" } },
        { type: "text-input", props: { name: "to", label: "To" } },
    ],
};

interface MountOptions {
    filters?: TableFilterState[];
    pending?: Record<string, FilterFields>;
    liveFilters?: boolean;
    appliedFilterCount?: number;
    heading?: string;
    resetPosition?: string;
}

function mountFilters(options: MountOptions = {}) {
    const setPending = vi.fn();
    const onApply = vi.fn();
    const onReset = vi.fn();

    const wrapper = mount(OrielTableFilters, {
        props: {
            filters: options.filters ?? [ROLE_FILTER],
            pending: options.pending ?? {},
            setPending,
            liveFilters: options.liveFilters ?? false,
            appliedFilterCount: options.appliedFilterCount ?? 0,
            onApply,
            onReset,
            tr,
            heading: options.heading,
            resetPosition: options.resetPosition,
        },
    });

    return { wrapper, setPending, onApply, onReset };
}

describe("OrielTableFilters mounted bare (ADR-0051)", () => {
    it("renders its controls with no popover, dialog, or any other ancestor at all", () => {
        const { wrapper } = mountFilters({ filters: [ROLE_FILTER, BASE_FILTER] });

        expect(wrapper.find('[data-slot="table-filter-role"]').exists()).toBe(true);
        expect(wrapper.find('[data-slot="table-filter-checkbox"]').exists()).toBe(true);
    });

    it("renders a schema filter's own fields and skips the built-in checkbox for it, while a plain base filter beside it still gets one (positive control)", () => {
        const { wrapper } = mountFilters({ filters: [PUBLISHED_FILTER, BASE_FILTER] });

        expect(wrapper.find("[data-oriel-filter-schema]").exists()).toBe(true);
        expect(wrapper.findAll('[data-slot="input"]')).toHaveLength(2);
        // Exactly one checkbox exists, and it belongs to the schema-less filter.
        expect(wrapper.findAll('[data-slot="table-filter-checkbox"]')).toHaveLength(1);
    });

    it("writes a schema field into the pending map under its own field name", async () => {
        const { wrapper, setPending } = mountFilters({ filters: [PUBLISHED_FILTER] });

        await wrapper.find('[data-slot="input"]').setValue("2026-02-01");

        expect(setPending).toHaveBeenCalledWith("published", { from: "2026-02-01" });
    });

    it("writes the base filter's isActive field, not a bare boolean", async () => {
        const { wrapper, setPending } = mountFilters({ filters: [BASE_FILTER] });

        await wrapper.find('[data-slot="table-filter-checkbox"]').trigger("click");

        expect(setPending).toHaveBeenCalledWith("recent", { isActive: "1" });
    });

    it("writes the ternary filter's value field", () => {
        const { wrapper, setPending } = mountFilters({ filters: [TERNARY_FILTER] });

        wrapper.findComponent(Select).vm.$emit("update:modelValue", "0");

        expect(setPending).toHaveBeenCalledWith("verified", { value: "0" });
    });

    it("writes the single select's value field", () => {
        const { wrapper, setPending } = mountFilters({ filters: [ROLE_FILTER] });

        wrapper.findComponent(Select).vm.$emit("update:modelValue", "admin");

        expect(setPending).toHaveBeenCalledWith("role", { value: "admin" });
    });

    it("writes a multiple select's values as a real array, never a comma-joined string", async () => {
        const MULTI = { ...ROLE_FILTER, multiple: true };
        const { wrapper, setPending } = mountFilters({ filters: [MULTI] });

        await wrapper.findAll('[data-slot="table-filter-member"]')[0]!.trigger("click");
        expect(setPending).toHaveBeenLastCalledWith("role", { values: ["admin"] });

        // The parent owns the buffer; simulate it reflecting the previous
        // write back down as props, exactly as OrielTableToolbar's own
        // pendingFilters ref would.
        await wrapper.setProps({ filters: [MULTI], pending: { role: { values: ["admin"] } } });
        await wrapper.findAll('[data-slot="table-filter-member"]')[1]!.trigger("click");

        expect(setPending).toHaveBeenLastCalledWith("role", { values: ["admin", "member"] });

        for (const call of setPending.mock.calls) {
            expect(Array.isArray(call[1]?.values) || call[1]?.values === null).toBe(true);
        }
    });

    it("shows Apply only under deferred filters, never under liveFilters", () => {
        expect(mountFilters({ liveFilters: false }).wrapper.find('[data-slot="table-filters-apply"]').exists()).toBe(true);
        expect(mountFilters({ liveFilters: true }).wrapper.find('[data-slot="table-filters-apply"]').exists()).toBe(false);
    });

    it("shows Reset only when a filter is active", () => {
        expect(mountFilters({ appliedFilterCount: 0 }).wrapper.find('[data-slot="table-filters-reset"]').exists()).toBe(false);
        expect(mountFilters({ appliedFilterCount: 1 }).wrapper.find('[data-slot="table-filters-reset"]').exists()).toBe(true);
    });

    // ADR-0097: v5's header by default, beside the heading, and beside Apply
    // only when the table asked for the footer.
    it("puts Reset in the header row by default, above the controls", () => {
        const { wrapper } = mountFilters({ appliedFilterCount: 1, heading: "Filters" });
        const html = wrapper.html();

        expect(wrapper.find('[data-slot="table-filters-header"] [data-slot="table-filters-reset"]').exists()).toBe(true);
        expect(wrapper.find('[data-slot="table-filters-footer"] [data-slot="table-filters-reset"]').exists()).toBe(false);
        expect(html.indexOf('data-slot="table-filters-reset"')).toBeLessThan(html.indexOf("data-oriel-table-filters-grid"));
    });

    it("puts Reset beside Apply, below the controls, under resetPosition footer", () => {
        const { wrapper } = mountFilters({ appliedFilterCount: 1, heading: "Filters", resetPosition: "footer" });
        const html = wrapper.html();

        expect(wrapper.find('[data-slot="table-filters-footer"] [data-slot="table-filters-reset"]').exists()).toBe(true);
        expect(wrapper.find('[data-slot="table-filters-header"] [data-slot="table-filters-reset"]').exists()).toBe(false);
        expect(html.indexOf('data-slot="table-filters-reset"')).toBeGreaterThan(html.indexOf("data-oriel-table-filters-grid"));
        // The heading keeps its row without the reset.
        expect(wrapper.find('[data-slot="table-filters-header"]').text()).toBe("Filters");
    });

    it("draws the header row with no heading once a reset needs it, and not before", () => {
        expect(mountFilters({ appliedFilterCount: 0 }).wrapper.find('[data-slot="table-filters-header"]').exists()).toBe(false);
        // POSITIVE CONTROL: the same bare mount with a filter active has one.
        expect(mountFilters({ appliedFilterCount: 1 }).wrapper.find('[data-slot="table-filters-header"]').exists()).toBe(true);
    });

    it("draws no empty footer row when live filters leave it nothing to hold", () => {
        expect(mountFilters({ liveFilters: true, appliedFilterCount: 1 }).wrapper.find('[data-slot="table-filters-footer"]').exists()).toBe(false);
        // POSITIVE CONTROLS: Apply fills it when deferred, the footer reset when live.
        expect(mountFilters({ liveFilters: false }).wrapper.find('[data-slot="table-filters-footer"]').exists()).toBe(true);
        expect(mountFilters({ liveFilters: true, appliedFilterCount: 1, resetPosition: "footer" }).wrapper.find('[data-slot="table-filters-footer"]').exists()).toBe(true);
    });
});

describe("OrielTableFilterSchema's standalone form context (ADR-0051)", () => {
    it("renders the filter's schema nodes through OrielNodeRenderer, with no error bag and no validation surface", () => {
        const setFields = vi.fn();
        const wrapper = mount(OrielTableFilterSchema, {
            props: { filter: PUBLISHED_FILTER, fields: {}, setFields },
        });

        expect(wrapper.findAll('[data-slot="input"]')).toHaveLength(2);
        expect(wrapper.find('[data-slot="field-error"]').exists()).toBe(false);
    });

    it("writes a typed field into the pending map under its own name, merged with the filter's other fields", async () => {
        const setFields = vi.fn();
        const wrapper = mount(OrielTableFilterSchema, {
            props: { filter: PUBLISHED_FILTER, fields: { to: "2026-03-01" }, setFields },
        });

        await wrapper.find('[data-slot="input"]').setValue("2026-02-01");

        expect(setFields).toHaveBeenCalledWith({ to: "2026-03-01", from: "2026-02-01" });
    });

    it("answers a scoped validate-only round trip with onUnavailable, never onValid or onInvalid", () => {
        const onValid = vi.fn();
        const onInvalid = vi.fn();
        const onUnavailable = vi.fn();
        const wrapper = mount(OrielTableFilterSchema, {
            props: { filter: PUBLISHED_FILTER, fields: {}, setFields: vi.fn() },
        });

        wrapper.vm.context.validateOnly(["from"], { onValid, onInvalid, onUnavailable });

        expect(onUnavailable).toHaveBeenCalledOnce();
        expect(onValid).not.toHaveBeenCalled();
        expect(onInvalid).not.toHaveBeenCalled();
    });

    it("answers every other error/validation member with the empty case, never throwing", () => {
        const wrapper = mount(OrielTableFilterSchema, {
            props: { filter: PUBLISHED_FILTER, fields: { from: "2026-02-01" }, setFields: vi.fn() },
        });
        const { context } = wrapper.vm;

        expect(context.value("from")).toBe("2026-02-01");
        expect(context.errorFor("from")).toBeUndefined();
        expect(context.errorsFor("from")).toEqual([]);
        expect(context.errorKeysFor("from")).toEqual([]);
        expect(() => context.clearErrors(["from"])).not.toThrow();
        expect(() => context.validate("from")).not.toThrow();
    });
});
