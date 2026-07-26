import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { installConsoleGuard } from "./console-guard";

// ADR-0036: infolist entries, "a column outside a table". Every kind-entry
// delegates its resolved value to the already-table-agnostic OrielTableCell,
// so most of this suite proves the thin label/value/placeholder wiring rather
// than re-testing OrielTableCell's own display logic (covered in
// table-cell-display.test.ts).

describe("OrielInfolist", () => {
    installConsoleGuard();

    it("is an ordinary container: renders its children through the normal recursion", () => {
        const node: OrielNode = {
            type: "infolist",
            children: [
                { type: "text-entry", props: { label: "Name", value: "Ada Lovelace" } },
                {
                    type: "stack",
                    children: [{ type: "text-entry", props: { label: "Email", value: "ada@example.com" } }],
                },
            ],
        };

        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="infolist"]').exists()).toBe(true);
        const labels = wrapper.findAll('[data-slot="entry-label"]').map((el) => el.text());
        expect(labels).toEqual(["Name", "Email"]);
        expect(wrapper.text()).toContain("Ada Lovelace");
        expect(wrapper.text()).toContain("ada@example.com");
    });
});

describe("OrielTextEntry", () => {
    installConsoleGuard();

    function entry(props: Record<string, unknown>): OrielNode {
        return { type: "text-entry", props };
    }

    it("renders a plain scalar value under its label", () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: entry({ label: "Role", value: "Member" }) } });

        expect(wrapper.find('[data-slot="entry-label"]').text()).toBe("Role");
        expect(wrapper.find('[data-slot="entry-value"]').text()).toBe("Member");
        expect(wrapper.find('[data-slot="badge"]').exists()).toBe(false);
    });

    it("renders a decorated value (badge + color) distinctly from a plain one", () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: { node: entry({ label: "Status", value: "Owner", badge: true, color: "success" }) },
        });

        const badge = wrapper.find('[data-slot="badge"]');
        expect(badge.exists()).toBe(true);
        expect(badge.text()).toBe("Owner");
        expect(badge.classes().join(" ")).toContain("bg-success");
    });

    // A suppression assertion needs a positive control: the "renders nothing"
    // case below is only meaningful next to a case proving the value path
    // still works when it is NOT blank.
    it("shows the value when it is present (positive control)", () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: entry({ label: "Name", value: "Ada" }) } });

        expect(wrapper.find('[data-slot="entry-value"]').text()).toBe("Ada");
        expect(wrapper.find('[data-slot="entry-placeholder"]').exists()).toBe(false);
    });

    it("shows the placeholder when the value is blank and a placeholder is given", () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: { node: entry({ label: "Name", value: "", placeholder: "Not set" }) },
        });

        expect(wrapper.find('[data-slot="entry-placeholder"]').text()).toBe("Not set");
    });

    it("renders nothing when the value is blank and no placeholder is given", () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: entry({ label: "Name", value: "" }) } });

        expect(wrapper.find('[data-slot="entry-placeholder"]').exists()).toBe(false);
        expect(wrapper.find('[data-slot="entry-value"]').text()).toBe("");
    });

    it("treats null and an empty list as blank too", () => {
        expect(
            mount(OrielNodeRenderer, { props: { node: entry({ label: "Name", value: null, placeholder: "None" }) } })
                .find('[data-slot="entry-placeholder"]')
                .text(),
        ).toBe("None");

        expect(
            mount(OrielNodeRenderer, { props: { node: entry({ label: "Tags", value: [], placeholder: "None" }) } })
                .find('[data-slot="entry-placeholder"]')
                .text(),
        ).toBe("None");
    });

    describe("array display", () => {
        it("renders a bulleted list", () => {
            const wrapper = mount(OrielNodeRenderer, {
                props: { node: entry({ label: "Tags", value: ["red", "green", "blue"], bulleted: true }) },
            });

            const items = wrapper.findAll("li");
            expect(items).toHaveLength(3);
            expect(items.map((item) => item.text())).toEqual(["red", "green", "blue"]);
        });

        it("renders plain lines (no markers) for listWithLineBreaks without bulleted", () => {
            const wrapper = mount(OrielNodeRenderer, {
                props: { node: entry({ label: "Tags", value: ["red", "green"], listWithLineBreaks: true }) },
            });

            expect(wrapper.find("li").exists()).toBe(false);
            const lines = wrapper.findAll('[data-slot="entry-list"] span').map((span) => span.text());
            expect(lines).toEqual(["red", "green"]);
        });

        it("truncates to limitList with no way to see the rest when not expandable", () => {
            const wrapper = mount(OrielNodeRenderer, {
                props: {
                    node: entry({ label: "Tags", value: ["a", "b", "c", "d"], bulleted: true, limitList: 2 }),
                },
            });

            expect(wrapper.findAll("li").map((item) => item.text())).toEqual(["a", "b"]);
            expect(wrapper.find('[data-slot="entry-list-toggle"]').exists()).toBe(false);
        });

        it("adds an expandable toggle with an accessible name stating the hidden count and correct aria-expanded", async () => {
            const wrapper = mount(OrielNodeRenderer, {
                props: {
                    node: entry({
                        label: "Tags",
                        value: ["a", "b", "c"],
                        bulleted: true,
                        limitList: 2,
                        expandableLimitedList: true,
                    }),
                },
            });

            const toggle = wrapper.find('[data-slot="entry-list-toggle"]');
            expect(toggle.exists()).toBe(true);
            expect(toggle.attributes("aria-expanded")).toBe("false");
            expect(toggle.text()).toBe("Show 1 more");
            expect(wrapper.findAll("li")).toHaveLength(2);

            await toggle.trigger("click");

            expect(wrapper.findAll("li")).toHaveLength(3);
            expect(wrapper.find('[data-slot="entry-list-toggle"]').attributes("aria-expanded")).toBe("true");
        });
    });

    // ADR-0036 E1: url() and action() ship on an entry, matching v5, and
    // unconditionally (an infolist has no row anchor to nest inside, unlike
    // ADR-0033's table cell precedence).
    describe("url() and action()", () => {
        it("wraps the value in a link when url is set", () => {
            const wrapper = mount(OrielNodeRenderer, {
                props: {
                    node: entry({
                        label: "Website",
                        value: "example.com",
                        url: "https://example.com",
                        urlInNewTab: true,
                    }),
                },
            });

            const link = wrapper.find('[data-slot="entry-link"]');
            expect(link.attributes("href")).toBe("https://example.com");
            expect(link.attributes("target")).toBe("_blank");
            expect(link.attributes("rel")).toBe("noopener noreferrer");
            expect(link.text()).toBe("example.com");
        });

        it("wraps the value in the shared Action node when action is set, which wins over url", () => {
            const wrapper = mount(OrielNodeRenderer, {
                props: {
                    node: entry({
                        label: "Name",
                        value: "Ada",
                        url: "https://example.com/ignored",
                        action: { type: "action", props: { label: "View profile" } },
                    }),
                },
            });

            expect(wrapper.find('[data-slot="entry-link"]').exists()).toBe(false);
            const action = wrapper.find('[data-slot="entry-action"]');
            expect(action.exists()).toBe(true);
            expect(action.find("button").attributes("aria-label")).toBe("View profile");
            expect(action.text()).toBe("Ada");
        });

        // Positive control: without url or action, the value renders unwrapped,
        // proving the two branches above are additive rather than the only path.
        it("renders unwrapped when neither url nor action is set", () => {
            const wrapper = mount(OrielNodeRenderer, { props: { node: entry({ label: "Name", value: "Ada" }) } });

            expect(wrapper.find('[data-slot="entry-link"]').exists()).toBe(false);
            expect(wrapper.find('[data-slot="entry-action"]').exists()).toBe(false);
            expect(wrapper.find('[data-slot="entry-value"]').text()).toBe("Ada");
        });
    });
});

describe("OrielIconEntry", () => {
    const spies = installConsoleGuard();

    it("renders the resolved icon and its sr-only label", () => {
        const node: OrielNode = {
            type: "icon-entry",
            props: { label: "Subscribed", value: { icon: "circle-check", color: "success", label: "Yes" } },
        };

        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="entry-label"]').text()).toBe("Subscribed");
        expect(wrapper.find("svg").exists()).toBe(true);
        expect(wrapper.find(".sr-only").text()).toBe("Yes");
    });

    it("renders no icon but warns for an unknown icon name (unchanged OrielTableCell behaviour)", () => {
        const node: OrielNode = {
            type: "icon-entry",
            props: { label: "Subscribed", value: { icon: "not-registered", label: "No" } },
        };

        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find("svg").exists()).toBe(false);
        expect(spies.warn).toHaveBeenCalledWith(expect.stringContaining('Unknown icon "not-registered"'));
        spies.warn.mockClear();
    });

    // A smoke test that the url prop is actually wired through to the shared
    // frame from THIS component too, not only proven on OrielTextEntry where
    // the wrapping mechanism itself lives.
    it("forwards url to the shared entry frame", () => {
        const node: OrielNode = {
            type: "icon-entry",
            props: { label: "Subscribed", value: { icon: "circle-check", label: "Yes" }, url: "/subscriptions" },
        };

        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="entry-link"]').attributes("href")).toBe("/subscriptions");
    });
});

describe("OrielImageEntry", () => {
    installConsoleGuard();

    it("renders an image with src, required alt, and a circular class", () => {
        const node: OrielNode = {
            type: "image-entry",
            props: { label: "Avatar", value: { value: "/ada.png", alt: "Ada Lovelace" }, circular: true },
        };

        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const img = wrapper.find("img");
        expect(img.attributes("src")).toBe("/ada.png");
        expect(img.attributes("alt")).toBe("Ada Lovelace");
        expect(img.classes()).toContain("rounded-full");
    });
});

describe("OrielColorEntry", () => {
    installConsoleGuard();

    it("renders the swatch and its accessible name", () => {
        const node: OrielNode = {
            type: "color-entry",
            props: { label: "Brand color", value: { value: "#22c55e", label: "Green" } },
        };

        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="table-color"]').exists()).toBe(true);
        expect(wrapper.find(".sr-only").text()).toBe("Green");
    });
});

describe("OrielKeyValueEntry", () => {
    installConsoleGuard();

    it("renders each row in order", () => {
        const node: OrielNode = {
            type: "key-value-entry",
            props: {
                label: "Metadata",
                value: [
                    { key: "role", value: "admin" },
                    { key: "region", value: "eu-west-1" },
                ],
            },
        };

        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="entry-label"]').text()).toBe("Metadata");
        const keys = wrapper.findAll('[data-slot="key-value-entry-key"]').map((el) => el.text());
        const values = wrapper.findAll('[data-slot="key-value-entry-value"]').map((el) => el.text());
        expect(keys).toEqual(["role", "region"]);
        expect(values).toEqual(["admin", "eu-west-1"]);
    });

    it("shows a header row only when keyLabel or valueLabel is given", () => {
        const withHeader = mount(OrielNodeRenderer, {
            props: {
                node: {
                    type: "key-value-entry",
                    props: { label: "Metadata", value: [{ key: "role", value: "admin" }], keyLabel: "Property", valueLabel: "Value" },
                },
            },
        });

        expect(withHeader.find('[data-slot="key-value-entry-header"]').text()).toBe("PropertyValue");

        const withoutHeader = mount(OrielNodeRenderer, {
            props: { node: { type: "key-value-entry", props: { label: "Metadata", value: [{ key: "role", value: "admin" }] } } },
        });

        expect(withoutHeader.find('[data-slot="key-value-entry-header"]').exists()).toBe(false);
    });
});

describe("OrielRepeatableEntry", () => {
    installConsoleGuard();

    it("renders one visual group per already-expanded child stack", () => {
        const node: OrielNode = {
            type: "repeatable-entry",
            props: { label: "Line items" },
            children: [
                { type: "stack", children: [{ type: "text-entry", props: { label: "Item", value: "Widget" } }] },
                { type: "stack", children: [{ type: "text-entry", props: { label: "Item", value: "Gadget" } }] },
            ],
        };

        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="repeatable-entry-label"]').text()).toBe("Line items");
        const items = wrapper.find('[data-slot="repeatable-entry-items"]').element.children;
        expect(items).toHaveLength(2);
        expect(items[0]?.textContent).toContain("Widget");
        expect(items[1]?.textContent).toContain("Gadget");
    });
});

describe("unknown *-entry type", () => {
    const spies = installConsoleGuard();

    it("still hits the central dev-warn and fallback path, same as any other unknown type", () => {
        const node: OrielNode = { type: "sparkline-entry", props: { label: "Trend", value: 42 } };

        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const fallback = wrapper.find('[data-oriel-unknown-type="sparkline-entry"]');
        expect(fallback.exists()).toBe(true);
        expect(spies.warn).toHaveBeenCalledWith(expect.stringContaining('Unknown component type "sparkline-entry"'));
        spies.warn.mockClear();
    });
});

describe("an entry composed with layout", () => {
    installConsoleGuard();

    it("gets the grid's generic columnSpan wrapper, with no entry-specific code", () => {
        const node: OrielNode = {
            type: "grid",
            props: { columns: 3 },
            children: [
                { type: "text-entry", props: { label: "Bio", value: "…", columnSpan: 2 } },
                { type: "text-entry", props: { label: "Age", value: "34" } },
            ],
        };

        const wrapper = mount(OrielNodeRenderer, { props: { node } });
        const items = wrapper.find(".grid").element.children;

        expect(items[0]?.className.split(" ")).toEqual(["col-span-1", "lg:col-span-2"]);
        expect(items[1]?.className).toBe("");
    });

    it("renders inside a tab like any other tab content", () => {
        const node: OrielNode = {
            type: "tabs",
            props: { label: "Account settings" },
            children: [
                {
                    type: "tab",
                    props: { label: "General" },
                    children: [{ type: "text-entry", props: { label: "Name", value: "Ada" } }],
                },
            ],
        };

        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.findAll('[role="tabpanel"]')).toHaveLength(1);
        expect(wrapper.find('[data-slot="entry-label"]').text()).toBe("Name");
        expect(wrapper.text()).toContain("Ada");
    });
});

describe("blank structured values", () => {
    // Found in the ADR-0036 rule 3 visual pass: a non-text entry always
    // serializes a structured payload, so a null underlying attribute arrives
    // as { value: null, ... } and was never recognised as blank.
    it("shows an image entry's placeholder when the source is null", () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: {
                node: {
                    type: "image-entry",
                    props: { label: "Owner avatar", placeholder: "No avatar", value: { value: null, alt: "Owner avatar" } },
                },
            },
        });

        expect(wrapper.find("[data-slot='entry-placeholder']").text()).toBe("No avatar");
        expect(wrapper.find("img").exists()).toBe(false);
    });

    // The positive control: the same entry with a real source renders the image
    // and no placeholder. Without it, the assertion above would pass against an
    // image entry that had stopped rendering images altogether.
    it("still renders an image entry that has a source", () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: {
                node: {
                    type: "image-entry",
                    props: { label: "Owner avatar", placeholder: "No avatar", value: { value: "/a.png", alt: "Owner avatar" } },
                },
            },
        });

        expect(wrapper.find("img").attributes("src")).toBe("/a.png");
        expect(wrapper.find("[data-slot='entry-placeholder']").exists()).toBe(false);
    });

    it("leaves a decorated text entry non-blank", () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: {
                node: {
                    type: "text-entry",
                    props: { label: "Status", placeholder: "None", value: { value: "Active", badge: true } },
                },
            },
        });

        expect(wrapper.find("[data-slot='badge']").text()).toBe("Active");
        expect(wrapper.find("[data-slot='entry-placeholder']").exists()).toBe(false);
    });
});
