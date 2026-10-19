import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { installConsoleGuard } from "./console-guard";

const consoleSpies = installConsoleGuard();

/**
 * The PHP builder refuses a status outside danger, info, success and warning, so no fixture can
 * carry one; the renderer still has to tolerate a hand-written envelope that does, as it does any
 * unknown colour.
 */
describe("a callout whose status the builder would refuse", () => {
    it("renders untinted, with no icon and no announcement, and says so in development", () => {
        const node: OrielNode = { type: "callout", props: { heading: "Check the delivery window", status: "error", color: "error" } };
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const alert = wrapper.find('[data-slot="alert"]');
        expect(alert.exists()).toBe(true);
        expect(alert.find("svg").exists()).toBe(false);
        expect(alert.find(".sr-only").exists()).toBe(false);
        expect(alert.text()).toContain("Check the delivery window");

        expect(consoleSpies.warn).toHaveBeenCalledWith('[oriel] Unsupported callout color "error"; using the default surface.');
        consoleSpies.warn.mockClear();
    });

    it("tints a named status, which is what the refusal leaves the author with", () => {
        const node: OrielNode = { type: "callout", props: { heading: "Heads up", status: "danger", color: "danger", icon: "circle-x", statusLabel: "Error" } };
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="alert"] svg').exists()).toBe(true);
        expect(wrapper.find('[data-slot="alert"] .sr-only').text()).toBe("Error");
    });
});
