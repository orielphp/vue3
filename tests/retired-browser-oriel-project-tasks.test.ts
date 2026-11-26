import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";

import { OrielNodeRenderer } from "@/index";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

describe("the checklist key-value entry with nothing recorded", () => {
    it("draws its own placeholder", () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: {
                node: {
                    type: "key-value-entry",
                    props: {
                        label: "At a glance",
                        value: [],
                        placeholder: "Nothing recorded",
                    },
                },
            },
        });

        expect(wrapper.text()).toContain("Nothing recorded");
        expect(wrapper.text()).toContain("At a glance");
    });

    it("is the control: rows and no placeholder once something is recorded", () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: {
                node: {
                    type: "key-value-entry",
                    props: {
                        label: "At a glance",
                        value: [{ key: "Owner", value: "Platform team" }],
                        placeholder: "Nothing recorded",
                    },
                },
            },
        });

        expect(wrapper.text()).toContain("Platform team");
        expect(wrapper.text()).not.toContain("Nothing recorded");
    });
});
