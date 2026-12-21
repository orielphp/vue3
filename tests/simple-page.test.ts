import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";

vi.mock("@inertiajs/vue3", async () => {
    const { makeStubForm } = await import("./oriel-form-stub");

    return {
        Head: { name: "Head", props: ["title"], setup: () => () => null },
        router: { get: vi.fn(), on: vi.fn(() => () => undefined) },
        usePage: () => ({ props: {} }),
        useForm: (method: string, url: string, data: Record<string, unknown>) => makeStubForm(method, url, data),
    };
});

import { h } from "vue";
import { OrielSimplePage, type OrielEnvelope } from "@/index";
import { loadFixture } from "./fixtures";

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

    it("draws the card at v5's width token, Large when none is sent", () => {
        expect(mount(OrielSimplePage, { props: { envelope: ENVELOPE, maxWidth: "2xl" } }).get('[data-slot="simple-main"]').classes()).toContain("max-w-2xl");
        expect(mount(OrielSimplePage, { props: { envelope: ENVELOPE, maxWidth: "2xl" } }).get('[data-slot="simple-main"]').classes()).not.toContain("max-w-lg");
        expect(mount(OrielSimplePage, { props: { envelope: ENVELOPE } }).get('[data-slot="simple-main"]').classes()).toContain("max-w-lg");
        expect(mount(OrielSimplePage, { props: { envelope: ENVELOPE, maxWidth: "full" } }).get('[data-slot="simple-main"]').classes()).toContain("max-w-full");
    });

    // A resource view page with no infolist draws its form disabled, with no submit (Form::withoutSubmit()).
    it("draws a disabled form with hideSubmitAction and no submit button", () => {
        const form: OrielEnvelope = { protocol: 1, schema: { type: "form", props: { action: "/p/1", method: "get", submitLabel: "Save", hideSubmitAction: true }, children: [{ type: "text-input", props: { name: "title", default: "Hello", disabled: true } }] } };
        const wrapper = mount(OrielSimplePage, { props: { envelope: form } });

        expect(wrapper.find('button[type="submit"]').exists()).toBe(false);
        expect(wrapper.get("input").attributes("disabled")).toBeDefined();
        expect((wrapper.get("input").element as HTMLInputElement).value).toBe("Hello");
    });

    // v5's Login: hasFullWidthFormActions() spans the page form's buttons over the card, getFormActionsAlignment() places them.
    it("spans the page form's buttons over the card and aligns them as the page says, and leaves a plain page's at their own width", () => {
        const form: OrielEnvelope = { protocol: 1, schema: { type: "form", props: { action: "/login", submitLabel: "Sign in", cancelUrl: "/", cancelLabel: "Cancel" }, children: [{ type: "text-input", props: { name: "email" } }] } };
        const full = mount(OrielSimplePage, { props: { envelope: form, fullWidthFormActions: true, formActionsAlignment: "center" } });
        const row = full.get('[data-slot="form-actions"]');

        expect(row.classes()).toContain("justify-center");
        expect(row.get('button[type="submit"]').classes()).toContain("flex-1");
        expect(row.get('[data-slot="form-cancel"]').classes()).toContain("flex-1");

        const plain = mount(OrielSimplePage, { props: { envelope: form } });
        expect(plain.get('[data-slot="form-actions"]').classes()).not.toContain("justify-center");
        expect(plain.get('[data-slot="form-actions"] button[type="submit"]').classes()).toEqual(expect.arrayContaining(["w-fit"]));
        expect(plain.get('[data-slot="form-actions"] button[type="submit"]').classes()).not.toContain("flex-1");
    });

    it("puts a width outside v5's tokens on the card as the class string, as v5's simple layout does", () => {
        const main = mount(OrielSimplePage, { props: { envelope: ENVELOPE, maxWidth: "max-w-[40rem]" } }).get('[data-slot="simple-main"]');
        expect(main.classes()).toContain("max-w-[40rem]");
        expect(main.classes()).not.toContain("max-w-lg");
    });

    // v5's simple layout: a signed in reader gets a skip link and the user menu above the card, unless the page turns the top bar off.
    it("draws the host's signed in reader's user menu above the card, and none for a guest or with hasTopbar false", () => {
        const user = { name: "Dan Harrin", signOutUrl: "/logout" };
        const signedIn = mount(OrielSimplePage, { props: { envelope: ENVELOPE, user } });
        const topbar = signedIn.get('[data-slot="simple-topbar"]');
        expect(topbar.get('[data-slot="shell-user-menu-trigger"]').attributes("aria-label")).toBe("User menu: Dan Harrin");
        expect(signedIn.get('a[href="#main-content"]').text()).toBe("Skip to content");
        expect(signedIn.get('[data-slot="simple-layout"]').element.firstElementChild?.tagName).toBe("A");

        const guest = mount(OrielSimplePage, { props: { envelope: ENVELOPE } });
        expect(guest.find('[data-slot="simple-topbar"]').exists()).toBe(false);
        expect(guest.find('a[href="#main-content"]').exists()).toBe(false);

        expect(mount(OrielSimplePage, { props: { envelope: ENVELOPE, user, hasTopbar: false } }).find('[data-slot="simple-topbar"]').exists()).toBe(false);
    });
});
