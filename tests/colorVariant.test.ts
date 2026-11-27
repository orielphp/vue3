import { describe, expect, it } from "vitest";
import { surfaceColor, textColor } from "@/lib/colorVariant";
import { installConsoleGuard } from "./console-guard";

const spies = installConsoleGuard();

describe("surfaceColor", () => {
    it("returns the default variant with no override for an unset color", () => {
        expect(surfaceColor(undefined, "badge")).toEqual({ variant: "default", class: "" });
    });

    it("maps the rendered subset to cva variants with no override class", () => {
        expect(surfaceColor("primary", "badge")).toEqual({ variant: "default", class: "" });
        expect(surfaceColor("danger", "badge")).toEqual({ variant: "destructive", class: "" });
        expect(surfaceColor("gray", "badge")).toEqual({ variant: "secondary", class: "" });
    });

    it("maps the extended palette to solid override classes on the default variant", () => {
        expect(surfaceColor("success", "badge")).toEqual({
            variant: "default",
            class: "bg-success text-success-foreground",
        });
        expect(surfaceColor("warning", "action")).toEqual({
            variant: "default",
            class: "bg-warning text-warning-foreground",
        });
        expect(surfaceColor("info", "badge")).toEqual({
            variant: "default",
            class: "bg-info text-info-foreground",
        });
    });

    it("falls back to the default variant and warns on an unknown color", () => {
        expect(surfaceColor("chartreuse", "badge")).toEqual({ variant: "default", class: "" });
        expect(spies.warn).toHaveBeenCalledOnce();
        expect(spies.warn.mock.calls[0]?.[0]).toContain("chartreuse");
        spies.warn.mockClear();
    });
});

describe("textColor", () => {
    it("inherits (no class) for an unset color and for primary", () => {
        expect(textColor(undefined, "text")).toBe("");
        expect(textColor("primary", "text")).toBe("");
    });

    it("maps colors to foreground utilities", () => {
        expect(textColor("gray", "text")).toBe("text-muted-foreground");
        expect(textColor("danger", "text")).toBe("text-destructive");
        expect(textColor("success", "text")).toBe("text-success");
        expect(textColor("warning", "text")).toBe("text-warning-text");
        expect(textColor("info", "text")).toBe("text-info");
    });

    it("inherits and warns on an unknown color", () => {
        expect(textColor("chartreuse", "text")).toBe("");
        expect(spies.warn).toHaveBeenCalledOnce();
        expect(spies.warn.mock.calls[0]?.[0]).toContain("chartreuse");
        spies.warn.mockClear();
    });
});
