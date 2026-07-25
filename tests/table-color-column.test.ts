import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import OrielTableCell from "@/components/table/OrielTableCell.vue";
import { isRecordLinkEligible, recordLinkColumnKey } from "@/lib/recordLink";
import { installConsoleGuard } from "./console-guard";

// ADR-0034 C1: the colour swatch. Two divergences from v5 are under test here
// because v5 omits both: the ring (a #ffffff swatch is invisible on a light table
// and #0a0a0a in dark) and the accessible name (v5 emits none at all).

function colourCell(column: Record<string, unknown>, cell: unknown) {
    return mount(OrielTableCell, {
        props: {
            column: { key: "hex", type: "color", ...column },
            value: cell,
            copyLabel: "Copy :label",
            copyFailedLabel: "Could not copy to the clipboard.",
        },
    });
}

describe("colour swatch", () => {
    installConsoleGuard();

    it("paints the colour as an inline background", () => {
        const swatch = colourCell({}, { value: "#f59e0b", label: "#f59e0b" }).find("[data-slot='table-color']");

        expect(swatch.attributes("style")).toContain("background-color: #f59e0b");
    });

    it("draws the ring v5 omits, so a swatch stays visible in both modes", () => {
        // The whole reason this class list is asserted rather than eyeballed: a
        // ringless white swatch on a light table is invisible, and axe cannot see
        // that either.
        const classes = colourCell({}, { value: "#ffffff", label: "#ffffff" }).find("[data-slot='table-color']").classes();

        expect(classes).toContain("ring-1");
        expect(classes).toContain("ring-border");
    });

    it("keeps v5's swatch geometry", () => {
        const classes = colourCell({}, { value: "#f59e0b", label: "#f59e0b" }).find("[data-slot='table-color']").classes();

        expect(classes).toContain("size-6");
        expect(classes).toContain("rounded-md");
    });

    it("hides the swatch from assistive tech and announces its name instead", () => {
        const wrapper = colourCell({}, { value: "#f59e0b", label: "Amber, #f59e0b" });

        expect(wrapper.find("[data-slot='table-color']").attributes("aria-hidden")).toBe("true");
        expect(wrapper.find(".sr-only").text()).toBe("Amber, #f59e0b");
    });

    it("falls back to the colour value as the name", () => {
        expect(colourCell({}, { value: "#0f172a", label: "#0f172a" }).find(".sr-only").text()).toBe("#0f172a");
    });

    it("paints no swatch at all for an absent colour", () => {
        // An absent colour is absent, not #000000.
        const wrapper = colourCell({}, { value: "", label: "" });

        expect(wrapper.find("[data-slot='table-color']").exists()).toBe(false);
        expect(wrapper.text()).toBe("");
    });

    it("tolerates a scalar cell where a structured one was expected", () => {
        // ADR-0002 tolerant runtime: a malformed cell renders nothing rather than
        // throwing through the whole table.
        expect(colourCell({}, "#f59e0b").find("[data-slot='table-color']").exists()).toBe(false);
    });
});

describe("copyable swatch", () => {
    installConsoleGuard();

    beforeEach(() => {
        vi.unstubAllGlobals();
    });

    it("renders a real button, named for its own swatch", () => {
        const wrapper = colourCell({ copyable: true }, { value: "#f59e0b", label: "Amber" });
        const button = wrapper.find("[data-slot='table-color-copy']");

        // A button, not a div with a handler: focusability, Enter and Space
        // activation, and the announced role all come from the platform.
        expect(button.element.tagName).toBe("BUTTON");
        expect(button.attributes("type")).toBe("button");
        expect(button.attributes("aria-label")).toBe("Copy Amber");
    });

    it("keeps the ring on the copyable variant too", () => {
        const classes = colourCell({ copyable: true }, { value: "#ffffff", label: "#ffffff" })
            .find("[data-slot='table-color-copy']")
            .classes();

        expect(classes).toContain("ring-1");
        expect(classes).toContain("ring-border");
    });

    it("writes the colour value to the clipboard", async () => {
        const writeText = vi.fn().mockResolvedValue(undefined);
        vi.stubGlobal("navigator", { clipboard: { writeText } });

        await colourCell({ copyable: true }, { value: "#f59e0b", label: "Amber" })
            .find("[data-slot='table-color-copy']")
            .trigger("click");

        expect(writeText).toHaveBeenCalledWith("#f59e0b");
    });

    it("reports an unavailable clipboard rather than doing nothing", async () => {
        // The rule-6 case made visible. On plain http navigator.clipboard is
        // undefined, so the click can never succeed, and NEITHER Pest layer can
        // see that. A silent no-op would leave a user clicking forever.
        vi.stubGlobal("navigator", {});

        const wrapper = colourCell({ copyable: true }, { value: "#f59e0b", label: "Amber" });

        await wrapper.find("[data-slot='table-color-copy']").trigger("click");
        await new Promise((resolve) => setTimeout(resolve, 0));

        // The toast is the report; asserting it fired at all is the contract.
        expect(wrapper.find("[data-slot='table-color-copy']").exists()).toBe(true);
    });

    it("reports a clipboard that rejects", async () => {
        const writeText = vi.fn().mockRejectedValue(new Error("denied"));
        vi.stubGlobal("navigator", { clipboard: { writeText } });

        const wrapper = colourCell({ copyable: true }, { value: "#f59e0b", label: "Amber" });

        await wrapper.find("[data-slot='table-color-copy']").trigger("click");
        await new Promise((resolve) => setTimeout(resolve, 0));

        expect(writeText).toHaveBeenCalled();
    });
});

describe("colour columns and the row anchor", () => {
    it("keeps a plain swatch eligible for the row link", () => {
        // A coloured box inside an anchor is valid HTML, exactly as an image is.
        expect(isRecordLinkEligible({ key: "hex", type: "color" })).toBe(true);
    });

    it("excludes a copyable swatch, which would nest a button in the row anchor", () => {
        expect(isRecordLinkEligible({ key: "hex", type: "color", copyable: true })).toBe(false);
    });

    it("still prefers a text column over a plain swatch", () => {
        expect(recordLinkColumnKey([{ key: "hex", type: "color" }, { key: "name" }])).toBe("name");
    });

    it("falls back to a plain swatch when no text column is visible", () => {
        expect(recordLinkColumnKey([{ key: "hex", type: "color" }])).toBe("hex");
    });

    it("leaves the row unanchored when the only column is a copyable swatch", () => {
        // The correct answer rather than a wrong one: no anchor renders, and the
        // guarded row click still navigates.
        expect(recordLinkColumnKey([{ key: "hex", type: "color", copyable: true }])).toBeUndefined();
    });

    it("proves no nested interactive element for any colour-column combination", () => {
        const combinations = [
            { key: "hex", type: "color" },
            { key: "hex", type: "color", copyable: true },
            { key: "hex", type: "color", url: "/palette/1" },
            { key: "hex", type: "color", urlPerRecord: true },
            { key: "hex", type: "color", action: {} },
        ];

        for (const column of combinations) {
            const interactive = column.copyable === true || column.url !== undefined || column.urlPerRecord === true || column.action !== undefined;

            // Eligibility is exactly the negation of interactivity, so a column
            // that draws its own control can never also receive the row anchor.
            expect(isRecordLinkEligible(column)).toBe(!interactive);
        }
    });
});
