import { mount } from "@vue/test-utils";
import { expect, it, vi } from "vitest";

vi.mock("@inertiajs/vue3", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@inertiajs/vue3")>()),
    usePage: () => ({ props: {} }),
}));

import { OrielNodeRenderer, type OrielNode } from "@/index";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

// The name is the reader's own data: drawn as text, never as markup, beside a plain name's positive control.
it("draws a name holding markup as text", () => {
    const node = (name: string): OrielNode => ({ type: "account-widget", props: { name, logoutUrl: "/logout" } });
    const hostile = mount(OrielNodeRenderer, { props: { node: node('<img src=x onerror="alert(1)"> Eve') } });
    const plain = mount(OrielNodeRenderer, { props: { node: node("Dan Harrin") } });

    expect(hostile.find("img").exists()).toBe(false);
    expect(hostile.get('[data-slot="account-widget-name"]').text()).toBe('<img src=x onerror="alert(1)"> Eve');
    expect(hostile.get('[data-slot="account-widget-initials"]').text()).toBe("<S");
    expect(plain.get('[data-slot="account-widget-name"]').text()).toBe("Dan Harrin");
});
