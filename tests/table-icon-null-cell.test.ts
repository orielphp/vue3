import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import OrielTableCell from "@/components/table/OrielTableCell.vue";
import { installConsoleGuard } from "./console-guard";

// A boolean icon column answers `null` for a row with no value, and that cell draws nothing:
// no icon and no announced text.

describe("an icon cell with no value", () => {
    installConsoleGuard();

    const cell = (value: unknown) => mount(OrielTableCell, { props: { column: { key: "verified", type: "icon" }, value } });

    it("draws no icon and announces nothing for null", () => {
        const wrapper = cell(null);

        expect(wrapper.find("svg").exists()).toBe(false);
        expect(wrapper.text()).toBe("");
    });

    it("still draws the false icon and announces No, which is what null used to be mistaken for", () => {
        const wrapper = cell({ icon: "circle-x", color: "danger", label: "No" });

        expect(wrapper.find("svg").exists()).toBe(true);
        expect(wrapper.text()).toBe("No");
    });
});

// v5 draws a text column's icon() beside its state only, so a blank cell stays blank.
describe("a text cell with a static icon and no value", () => {
    installConsoleGuard();

    const cell = (value: unknown) => mount(OrielTableCell, { props: { column: { key: "email", type: "text", icon: "mail" }, value } });

    it.each([null, ""])("draws no icon for %j", (value) => {
        expect(cell(value).find("svg").exists()).toBe(false);
    });

    it("draws the icon beside a value (positive control)", () => {
        expect(cell("ada@example.com").find("svg").exists()).toBe(true);
    });
});

// v5 draws a badge column's pill around a state only, so a blank cell draws no empty pill.
describe("a badge cell with no value", () => {
    installConsoleGuard();

    const cell = (value: unknown) => mount(OrielTableCell, { props: { column: { key: "status", type: "text", badge: true, color: "success" }, value } });

    it.each([null, "", { value: "", color: "danger", badge: true }])("draws no pill for %j", (value) => {
        expect(cell(value).find('[data-slot="badge"]').exists()).toBe(false);
    });

    it("draws the pill around a value (positive control)", () => {
        expect(cell("Paid").find('[data-slot="badge"]').text()).toBe("Paid");
    });
});
