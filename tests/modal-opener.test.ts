import { mount } from "@vue/test-utils";
import { afterEach, expect, it } from "vitest";
import { OrielNodeRenderer, useOrielModals } from "@/index";
import type { OrielNode } from "@/index";

// The stack entry names the control that opened it, which the modal returns focus to. The
// close-time focus move is a browser fact (tests/Browser/OrielModalFocusReturnTest.php).
const node: OrielNode = {
    type: "action",
    key: "edit",
    props: { label: "Edit", action: "/things/_oriel/call/edit", modal: { heading: "Edit thing" } },
    children: [{ type: "text-input", props: { name: "title" } }],
};

afterEach(() => {
    useOrielModals().stack.value.splice(0);
});

it("records the clicked action button as the opener of the modal it opens", async () => {
    const wrapper = mount(OrielNodeRenderer, { props: { node }, attachTo: document.body });

    await wrapper.get("button").trigger("click");

    const [entry] = useOrielModals().stack.value;

    expect(entry?.opener).toBe(wrapper.get("button").element);

    wrapper.unmount();
});
