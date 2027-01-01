import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { accessibleName, visibleText } from "./accessible-name";
import { consoleSpies } from "./console-guard";

// Infolist entries, a column outside a table. Every kind-entry delegates its resolved value to the
// table-agnostic OrielTableCell, so this suite proves the label/value/placeholder wiring rather
// than re-testing the cell's display logic (table-cell-display.test.ts).

describe("OrielInfolist", () => {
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

        // v5 draws a badge per item of a list state; one pill for the whole list drew empty.
        it("draws one badge per item of a list state", () => {
            const wrapper = mount(OrielNodeRenderer, {
                props: { node: entry({ label: "Tags", value: ["news", "tips"], badge: true, color: "primary" }) },
            });

            expect(wrapper.findAll('[data-slot="badge"]').map((badge) => badge.text())).toEqual(["news", "tips"]);
        });

        it("draws a single state's badge alone (positive control)", () => {
            const wrapper = mount(OrielNodeRenderer, { props: { node: entry({ label: "Status", value: "Draft", badge: true }) } });

            expect(wrapper.findAll('[data-slot="badge"]').map((badge) => badge.text())).toEqual(["Draft"]);
        });

        it("truncates to limitList with no way to see the rest when not expandable, and says the list is cut", () => {
            const wrapper = mount(OrielNodeRenderer, {
                props: {
                    node: entry({
                        label: "Tags",
                        value: ["a", "b", "c", "d"],
                        bulleted: true,
                        limitList: 2,
                        translations: { moreListItems: "y 2 más" },
                    }),
                },
            });

            expect(wrapper.findAll("li").map((item) => item.text())).toEqual(["a", "b"]);
            expect(wrapper.find('[data-slot="entry-list-toggle"]').exists()).toBe(false);
            expect(wrapper.get('[data-slot="entry-list-more"]').text()).toBe("y 2 más");
        });

        it("draws no more line when nothing is cut, and none when the list expands", () => {
            const whole = mount(OrielNodeRenderer, {
                props: { node: entry({ label: "Tags", value: ["a", "b"], bulleted: true, limitList: 2 }) },
            });
            const expandable = mount(OrielNodeRenderer, {
                props: {
                    node: entry({
                        label: "Tags",
                        value: ["a", "b", "c"],
                        bulleted: true,
                        limitList: 2,
                        expandableLimitedList: true,
                        translations: { expandList: "Mostrar 1 más", collapseList: "Mostrar 1 menos" },
                    }),
                },
            });

            expect(whole.find('[data-slot="entry-list-more"]').exists()).toBe(false);
            expect(expandable.find('[data-slot="entry-list-more"]').exists()).toBe(false);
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
                        translations: { expandList: "Mostrar 1 más", collapseList: "Mostrar 1 menos" },
                    }),
                },
            });

            const toggle = wrapper.find('[data-slot="entry-list-toggle"]');
            expect(toggle.exists()).toBe(true);
            expect(toggle.attributes("aria-expanded")).toBe("false");
            expect(toggle.text()).toBe("Mostrar 1 más");
            expect(wrapper.findAll("li")).toHaveLength(2);

            await toggle.trigger("click");

            expect(wrapper.findAll("li")).toHaveLength(3);
            expect(wrapper.find('[data-slot="entry-list-toggle"]').attributes("aria-expanded")).toBe("true");
            expect(wrapper.find('[data-slot="entry-list-toggle"]').text()).toBe("Mostrar 1 menos");
        });
    });

    // url() and action() ship on an entry, as in v5, unconditionally: an infolist has no row
    // anchor to nest inside.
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
            expect(accessibleName(action.find("button").element)).toBe("View profile, Ada");
            expect(visibleText(action.element)).toBe("Ada");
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
    const spies = consoleSpies;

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

    it("overlaps a stacked entry with its declared overlap and ring, as the stacked column does", () => {
        const node: OrielNode = {
            type: "image-entry",
            props: {
                label: "Team",
                stacked: true,
                overlap: 4,
                ring: 1,
                limit: 2,
                limitedRemainingText: true,
                value: { images: [{ value: "/a.png", alt: "Ada" }, { value: "/b.png", alt: "Bea" }], overflow: 3 },
            },
        };

        const wrapper = mount(OrielNodeRenderer, { props: { node } });
        const stack = wrapper.get('[data-slot="table-image-stack"]');

        expect(stack.classes()).toContain("-space-x-4");
        expect(stack.findAll("img")).toHaveLength(2);
        expect(stack.get("img").classes()).toEqual(expect.arrayContaining(["ring-1", "ring-background"]));
        expect(stack.get('[data-slot="table-image-stack-overflow"]').text()).toBe("+3");
    });
});

describe("OrielColorEntry", () => {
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

    // placeholder() must be read: an empty repeatable renders its declared empty state rather than
    // nothing.
    it("renders the placeholder when the collection expanded to no items", () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: { node: { type: "repeatable-entry", props: { label: "Steps", placeholder: "No steps yet" } } },
        });

        expect(wrapper.find('[data-slot="repeatable-entry-placeholder"]').text()).toBe("No steps yet");
        expect(wrapper.find('[data-slot="repeatable-entry-items"]').exists()).toBe(false);
    });

    it("renders nothing extra when a collection expanded to no items and no placeholder was declared", () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: { node: { type: "repeatable-entry", props: { label: "Steps" } } },
        });

        expect(wrapper.find('[data-slot="repeatable-entry-placeholder"]').exists()).toBe(false);
        expect(wrapper.find('[data-slot="repeatable-entry-label"]').text()).toBe("Steps");
    });

    // The positive control for the suppression above: the placeholder must
    // disappear once there are items, or the assertion would also pass against
    // a placeholder that never renders at all.
    it("drops the placeholder once items are present", () => {
        const node: OrielNode = {
            type: "repeatable-entry",
            props: { label: "Steps", placeholder: "No steps yet" },
            children: [{ type: "stack", children: [{ type: "text-entry", props: { label: "Step", value: "One" } }] }],
        };

        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="repeatable-entry-placeholder"]').exists()).toBe(false);
        expect(wrapper.find('[data-slot="repeatable-entry-items"]').element.children).toHaveLength(1);
    });

    it("hides its own group label visually when hiddenLabel is set, keeping the text", () => {
        const hidden = mount(OrielNodeRenderer, {
            props: { node: { type: "repeatable-entry", props: { label: "Steps", hiddenLabel: true } } },
        });
        const shown = mount(OrielNodeRenderer, {
            props: { node: { type: "repeatable-entry", props: { label: "Steps" } } },
        });

        const label = hidden.find('[data-slot="repeatable-entry-label"]');
        expect(label.text()).toBe("Steps");
        expect(label.classes()).toContain("sr-only");
        expect(shown.find('[data-slot="repeatable-entry-label"]').classes()).not.toContain("sr-only");
    });
});

describe("a long unbroken value", () => {
    it.each([{}, { copyable: true }])("wraps inside the entry rather than running out of it (%o)", (props) => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: { type: "text-entry", props: { label: "Token", value: "a".repeat(540), ...props } } } });

        // anywhere, not break-word: only it shortens the min-content width a copy button is sized from.
        expect(wrapper.get('[data-slot="entry-value"]').classes()).toContain("wrap-anywhere");
    });
});

describe("hiddenLabel on an entry", () => {
    // As in v5, the label stays in the DOM with the dt/dd association and goes visually hidden (v5
    // emits `fi-sr-only`), so a suppressed label still names its value; dropping the <dt> would
    // break the definition-list pairing.
    it("keeps the label in the DOM and hides it visually", () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: { node: { type: "text-entry", props: { label: "Step", value: "Draft the brief", hiddenLabel: true } } },
        });

        const label = wrapper.find('[data-slot="entry-label"]');
        expect(label.exists()).toBe(true);
        expect(label.text()).toBe("Step");
        expect(label.classes()).toContain("sr-only");
        expect(wrapper.text()).toContain("Draft the brief");
    });

    it("leaves the label visible without the flag", () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: { node: { type: "text-entry", props: { label: "Step", value: "Draft the brief" } } },
        });

        expect(wrapper.find('[data-slot="entry-label"]').classes()).not.toContain("sr-only");
    });

    it("applies to every leaf entry family, not only text", () => {
        for (const node of [
            { type: "icon-entry", props: { label: "Done", hiddenLabel: true, value: { icon: "circle-check", label: "Yes" } } },
            { type: "color-entry", props: { label: "Colour", hiddenLabel: true, value: { value: "#0f172a", label: "#0f172a" } } },
            { type: "image-entry", props: { label: "Avatar", hiddenLabel: true, value: { value: "/a.png", alt: "Avatar" } } },
            { type: "key-value-entry", props: { label: "Meta", hiddenLabel: true, value: [{ key: "role", value: "admin" }] } },
        ] satisfies OrielNode[]) {
            const wrapper = mount(OrielNodeRenderer, { props: { node } });

            expect(wrapper.find('[data-slot="entry-label"]').classes(), node.type).toContain("sr-only");
        }
    });
});

describe("unknown *-entry type", () => {
    const spies = consoleSpies;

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
    // A non-text entry always serializes a structured payload, so a null underlying attribute
    // arrives as { value: null, ... } and must still read as blank.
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

/**
 * The code entry, and the two properties that make its markup prop safe to render as markup rather
 * than text.
 */
describe("the code entry", () => {
    const cell = {
        code: "echo 1;",
        html: '<pre class="phiki language-php" style="color: #24292e;--phiki-dark-color: #f0f3f6;"><code><span class="token">echo</span> <span class="token">1;</span></code></pre>',
    };

    function mountCode(overrides: Record<string, unknown> = {}) {
        return mount(OrielNodeRenderer, {
            props: {
                node: {
                    type: "code-entry",
                    props: { label: "Snippet", value: cell, ...overrides },
                },
            },
        });
    }

    it("renders the server's markup as markup, not as escaped text", () => {
        const wrapper = mountCode();

        expect(wrapper.find("pre.phiki").exists()).toBe(true);
        expect(wrapper.findAll("span.token")).toHaveLength(2);
        // The negative half: a renderer that printed the prop as text would show the
        // tags to the reader, which is the visible symptom of getting this wrong.
        expect(wrapper.text()).not.toContain("<pre");
    });

    it("shows the placeholder and no markup container when the state is blank", () => {
        const wrapper = mountCode({ value: null, placeholder: "No snippet" });

        expect(wrapper.text()).toContain("No snippet");
        expect(wrapper.find("pre.phiki").exists()).toBe(false);
        // The positive control is the case above, which does render one.
    });

    it("renders no copy affordance unless the entry declares one", () => {
        expect(mountCode().find("[data-oriel-code-copy]").exists()).toBe(false);
        expect(mountCode({ copyable: true }).find("[data-oriel-code-copy]").exists()).toBe(true);
    });

    it("copies the RAW code rather than the highlighter's markup", async () => {
        const writeText = vi.fn().mockResolvedValue(undefined);

        Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });

        const wrapper = mountCode({ copyable: true });

        await wrapper.find("[data-oriel-code-copy]").trigger("click");

        expect(writeText).toHaveBeenCalledWith("echo 1;");
    });

    it("names the copy trigger after the entry it serves", () => {
        const wrapper = mountCode({ copyable: true, copyLabel: "Copy :label" });

        expect(wrapper.find("[data-oriel-code-copy]").attributes("aria-label")).toBe("Copy Snippet");
    });
});
