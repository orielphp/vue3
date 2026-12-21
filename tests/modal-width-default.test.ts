import { describe, expect, it } from "vitest";
import { modalWidthClass } from "@/lib/modalWidth";

// v5's getModalWidth() (actions/src/Concerns/CanOpenModal.php:662-673): an action's modal with no
// modalWidth() is 4xl, a slide-over included; only a confirmation is md, and Oriel draws a
// confirmation in its own dialog, never through this.
describe("the default modal width", () => {
    it("is 4xl for a dialog and a slide-over with no width", () => {
        expect(modalWidthClass(undefined, false)).toBe("sm:max-w-4xl");
        expect(modalWidthClass(undefined, true)).toBe("data-[side=right]:sm:max-w-4xl data-[side=left]:sm:max-w-4xl");
    });

    it("still takes the width the action names", () => {
        expect(modalWidthClass("lg", false)).toBe("sm:max-w-lg");
        expect(modalWidthClass("md", true)).toBe("data-[side=right]:sm:max-w-md data-[side=left]:sm:max-w-md");
    });

    it("takes Full, v5's no limit, as max-w-full", () => {
        expect(modalWidthClass("full", false)).toBe("sm:max-w-full");
        expect(modalWidthClass("full", true)).toBe("data-[side=right]:sm:max-w-full data-[side=left]:sm:max-w-full");
    });
});
