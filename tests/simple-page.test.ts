import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";

vi.mock("@inertiajs/vue3", () => ({
    Head: { name: "Head", props: ["title"], setup: () => () => null },
    router: { get: vi.fn(), on: vi.fn(() => () => undefined) },
    usePage: () => ({ props: {} }),
}));

import { h } from "vue";
import { OrielSimplePage, type OrielEnvelope } from "@/index";
import { installConsoleGuard } from "./console-guard";
import { loadFixture } from "./fixtures";

installConsoleGuard();

const ENVELOPE: OrielEnvelope = { protocol: 1, schema: { type: "text", props: { content: "The form" } } };

describe("OrielSimplePage (ADR-0171)", () => {
    it("draws v5's simple layout: one centred card, the brand above the heading, the page inside", () => {
        const wrapper = mount(OrielSimplePage, {
            props: { envelope: ENVELOPE, title: "Login", heading: "Sign in", subheading: "or register", brandName: "Oriel" },
        });

        const main = wrapper.get('[data-slot="simple-main"]');
        expect(main.element.tagName).toBe("MAIN");
        expect(main.classes()).toContain("max-w-lg");
        expect(wrapper.get('[data-slot="simple-layout"]').classes()).toEqual(expect.arrayContaining(["min-h-dvh", "items-center"]));

        const header = wrapper.get('[data-slot="simple-header"]');
        expect(header.get('[data-slot="simple-brand"]').text()).toBe("Oriel");
        expect(header.get("h1").text()).toBe("Sign in");
        expect(header.get("p").text()).toBe("or register");
        expect(main.text()).toContain("The form");
        // The header comes before the page's own content.
        expect(main.text().indexOf("Sign in")).toBeLessThan(main.text().indexOf("The form"));
    });

    it("takes the host's brand slot, and draws no brand when hasLogo is false", () => {
        const slotted = mount(OrielSimplePage, {
            props: { envelope: ENVELOPE, heading: "Sign in" },
            slots: { brand: () => h("img", { alt: "Acme" }) },
        });
        expect(slotted.get('[data-slot="simple-brand"] img').attributes("alt")).toBe("Acme");

        const bare = mount(OrielSimplePage, { props: { envelope: ENVELOPE, heading: "Sign in", brandName: "Oriel", hasLogo: false } });
        expect(bare.find('[data-slot="simple-brand"]').exists()).toBe(false);
        expect(bare.get("h1").text()).toBe("Sign in");
    });

    it("draws no shell: one main landmark, one level one heading, and the page's fields labelled", () => {
        const field = loadFixture<OrielEnvelope["schema"]>("nodes/text-input-revealable.json");
        const wrapper = mount(OrielSimplePage, { props: { envelope: { protocol: 1, schema: field }, heading: "Sign in", brandName: "Oriel" }, attachTo: document.body });

        expect(document.querySelectorAll("main, [role=main]")).toHaveLength(1);
        expect(document.querySelectorAll("h1")).toHaveLength(1);
        expect(document.querySelectorAll("nav, aside, [data-slot=sidebar], [role=banner], [role=navigation]")).toHaveLength(0);

        const input = wrapper.get("input");
        expect(document.querySelector(`label[for="${input.attributes("id")}"]`)?.textContent?.trim()).toBe("Password");
        wrapper.unmount();
    });
});
