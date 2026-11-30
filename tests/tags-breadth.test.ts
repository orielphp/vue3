import { flushPromises, mount } from "@vue/test-utils";
import Sortable from "sortablejs";
import { nextTick, reactive } from "vue";
import { describe, expect, it } from "vitest";
import type { OrielFormContext, OrielNode } from "@/index";
import { OrielNodeRenderer, orielFormKey } from "@/index";
import { tagSurfaceClass } from "@/lib/colorVariant";
import { tagSplitDelimiter } from "@/lib/tagSplit";
import { installConsoleGuard } from "./console-guard";

const consoleSpies = installConsoleGuard();

function makeContext(initial: Record<string, unknown> = {}) {
    const values = reactive<Record<string, unknown>>({ ...initial });

    const context: OrielFormContext = {
        value: (name: string) => values[name],
        setValue: (name: string, value: unknown) => {
            values[name] = value;
        },
        errorFor: () => undefined,
        errorsFor: () => [],
        setErrors: () => {},
        errorKeysFor: () => [],
        validate: () => {},
        markBlurred: () => {},
        wasBlurred: () => false,
    } as unknown as OrielFormContext;

    return { context, values };
}

function tags(props: Record<string, unknown>, value: string[] = ["alpha", "beta", "gamma"]) {
    const { context, values } = makeContext({ skills: value });
    const node: OrielNode = { type: "tags-input", props: { name: "skills", label: "Skills", ...props } };
    const wrapper = mount(OrielNodeRenderer, {
        props: { node },
        global: { provide: { [orielFormKey]: context } },
    });

    return { wrapper, values };
}

describe("the tag chip's colour (ADR-0089)", () => {
    it("keeps the secondary chip when no colour is set, which is Oriel's default and not v5's", () => {
        const { wrapper } = tags({});

        expect(wrapper.get("[data-oriel-tag]").classes()).toContain("bg-secondary");
    });

    it("paints the whole shared vocabulary, including the three extended surfaces", () => {
        // Asserted through the mapping rather than by mounting seven times: what
        // can be wrong here is a missing NAME, and a per-name mount would prove
        // only the names someone remembered to mount.
        expect(tagSurfaceClass("primary")).toContain("bg-primary");
        expect(tagSurfaceClass("danger")).toContain("text-destructive");
        expect(tagSurfaceClass("gray")).toContain("bg-secondary");
        expect(tagSurfaceClass("success")).toContain("bg-success");
        expect(tagSurfaceClass("warning")).toContain("bg-warning");
        expect(tagSurfaceClass("info")).toContain("bg-info");
    });

    it("warns and falls back on a name outside the vocabulary, rather than emitting no class", () => {
        expect(tagSurfaceClass("chartreuse")).toContain("bg-secondary");
        expect(consoleSpies.warn).toHaveBeenCalled();

        consoleSpies.warn.mockClear();
    });

    it("carries the colour onto the chip it is set on", () => {
        const { wrapper } = tags({ color: "success" });

        expect(wrapper.get("[data-oriel-tag]").classes()).toContain("bg-success");
    });
});

describe("the tag affixes", () => {
    it("draws the prefix and suffix around the text without joining the value", () => {
        const { wrapper, values } = tags({ tagPrefix: "#", tagSuffix: "!" }, ["alpha"]);
        const chip = wrapper.get("[data-oriel-tag]");

        expect(chip.text()).toContain("#");
        expect(chip.text()).toContain("!");
        // The STORED value is untouched, which is the whole point of calling
        // them presentation: a prefixed tag submits what the reader typed.
        expect(values.skills).toEqual(["alpha"]);
    });

    it("hides both from the accessibility tree, because neither is part of the tag", () => {
        const { wrapper } = tags({ tagPrefix: "#", tagSuffix: "!" }, ["alpha"]);
        const decorative = wrapper.findAll("[data-oriel-tag] span[aria-hidden='true']");

        expect(decorative).toHaveLength(2);
    });

    it("draws neither when neither is set", () => {
        const { wrapper } = tags({}, ["alpha"]);

        expect(wrapper.findAll("[data-oriel-tag] span[aria-hidden='true']")).toHaveLength(0);
    });
});

describe("the field affixes", () => {
    it("draws the prefix, suffix and both icons beside the tag box", () => {
        const { wrapper } = tags({ prefix: "#", suffix: "max 5", prefixIcon: "hash", suffixIcon: "hash", suffixIconColor: "info" });
        const affixes = wrapper.get('[data-slot="affixes"]');

        expect(affixes.get('[data-slot="affix-prefix"]').text()).toBe("#");
        expect(affixes.get('[data-slot="affix-suffix"]').text()).toBe("max 5");
        expect(affixes.get('[data-slot="affix-prefix-icon"]').attributes("aria-hidden")).toBe("true");
        expect(affixes.get('[data-slot="affix-suffix-icon"]').classes()).toContain("text-info");
        expect(affixes.find("[data-oriel-tag]").exists()).toBe(true);
    });

    it("adds no wrapper when no affix is set", () => {
        const { wrapper } = tags({});

        expect(wrapper.find('[data-slot="affixes"]').exists()).toBe(false);
        expect(wrapper.find("[data-oriel-tag]").exists()).toBe(true);
    });
});

describe("splitKeys", () => {
    it("commits the typed text on a declared key, exactly as Enter does", async () => {
        const { wrapper, values } = tags({ splitKeys: [";"] }, []);
        const input = wrapper.get("input");

        await input.setValue("alpha");
        await input.trigger("keydown", { key: ";" });

        expect(values.skills).toEqual(["alpha"]);
    });

    it("leaves an undeclared key alone", async () => {
        const { wrapper, values } = tags({ splitKeys: [";"] }, []);
        const input = wrapper.get("input");

        await input.setValue("alpha");
        await input.trigger("keydown", { key: "x" });

        expect(values.skills).toEqual([]);
    });

    it("still commits on Enter when split keys are declared, because v5 always includes it", async () => {
        const { wrapper, values } = tags({ splitKeys: [";"] }, []);
        const input = wrapper.get("input");

        await input.setValue("alpha");
        await input.trigger("keydown", { key: "Enter" });

        expect(values.skills).toEqual(["alpha"]);
    });

    it("commits exactly once when a field declares Enter among its own keys", async () => {
        // The ordering guard: the split branch returns, so Enter cannot fall
        // through and commit a second time against an already-cleared input.
        const { wrapper, values } = tags({ splitKeys: ["Enter", ";"] }, []);
        const input = wrapper.get("input");

        await input.setValue("alpha");
        await input.trigger("keydown", { key: "Enter" });

        expect(values.skills).toEqual(["alpha"]);
    });
});

describe("a Tab split key on an empty input", () => {
    function pressTab(input: HTMLInputElement): KeyboardEvent {
        const event = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });

        input.dispatchEvent(event);

        return event;
    }

    it("lets Tab move focus on when nothing is typed, so the field does not trap the keyboard", () => {
        const { wrapper, values } = tags({ splitKeys: ["Tab"] }, []);

        expect(pressTab(wrapper.get("input").element as HTMLInputElement).defaultPrevented).toBe(false);
        expect(values.skills).toEqual([]);
    });

    it("still holds Tab and commits when text is typed, which is the positive control", async () => {
        const { wrapper, values } = tags({ splitKeys: ["Tab"] }, []);
        const input = wrapper.get("input");

        await input.setValue("alpha");

        expect(pressTab(input.element as HTMLInputElement).defaultPrevented).toBe(true);
        expect(values.skills).toEqual(["alpha"]);
    });

    it("still holds a printable split key on an empty input, as v5 does", () => {
        const { wrapper } = tags({ splitKeys: [";"] }, []);
        const event = new KeyboardEvent("keydown", { key: ";", bubbles: true, cancelable: true });

        wrapper.get("input").element.dispatchEvent(event);

        expect(event.defaultPrevented).toBe(true);
    });
});

describe("the paste delimiter derived from splitKeys", () => {
    it("keeps the comma the field has always had when nothing splits", () => {
        expect(tagSplitDelimiter(undefined)).toBe(",");
        expect(tagSplitDelimiter([])).toBe(",");
        // Every entry is a key NAME with no character to match, so there is
        // nothing to split pasted text on and the default stands.
        expect(tagSplitDelimiter(["Tab", "Enter"])).toBe(",");
    });

    it("drops the entries that name a key rather than a character", () => {
        // "Tab" is a legal v5 split key and matches no character, so a pattern
        // built from it would split pasted text on T, a and b.
        const pattern = tagSplitDelimiter([";", "Tab"]) as RegExp;

        expect("a;b".split(pattern)).toEqual(["a", "b"]);
        expect("Tab".split(pattern)).toEqual(["Tab"]);
    });

    it("escapes a character that is a regex metacharacter", () => {
        const pattern = tagSplitDelimiter(["."]) as RegExp;

        expect("a.b".split(pattern)).toEqual(["a", "b"]);
        // Unescaped, `.` would match every character and split into empties.
        expect("axb".split(pattern)).toEqual(["axb"]);
    });

    it("carries NO `g` flag, because reka calls test() on it and a g-flag is stateful", () => {
        // Asserted on the pattern rather than through the component, deliberately: this
        // component's capture handler commits a split key on keydown and stops propagation, so
        // reka's `delimiter.test(event.data)` is never reached by a typed key here and a
        // behavioural test would pass either way. The flag still matters, because reka runs that
        // test() on input paths a keydown never covers.
        const pattern = tagSplitDelimiter([";"]) as RegExp;

        expect(pattern.flags).toBe("");
        expect(pattern.test(";")).toBe(true);
        expect(pattern.test(";")).toBe(true);
        expect(pattern.test(";")).toBe(true);
    });
});

describe("reorderable", () => {
    it("marks the chips draggable only when asked", () => {
        expect(tags({ reorderable: true }).wrapper.get("[data-oriel-tag]").classes()).toContain("cursor-grab");
        expect(tags({}).wrapper.get("[data-oriel-tag]").classes()).not.toContain("cursor-grab");
    });

    it("keeps a chip's text exactly prefix+tag+suffix, which is what the reorder matches on", () => {
        // The assumption the reorder rests on, pinned on its own: after Sortable moves the nodes,
        // each chip is resolved back to its stored tag by comparing its text to prefix + tag +
        // suffix. If the delete control contributed text, no chip would resolve and the reorder
        // would silently no-op.
        const { wrapper } = tags({ tagPrefix: "#", tagSuffix: "!" }, ["alpha"]);

        expect(wrapper.get("[data-oriel-tag]").element.textContent?.trim()).toBe("#alpha!");
    });

    it("reverts Sortable's own move on a pointer drop and applies the new order through state", async () => {
        const { wrapper, values } = tags({ reorderable: true, tagPrefix: "#" });

        await flushPromises();

        const list = wrapper.get("[data-oriel-tag]").element.parentElement as HTMLElement;
        const sortable = Sortable.get(list);

        expect(sortable).toBeTruthy();

        const options = (sortable as unknown as { options: { onStart?: (event: unknown) => void; onUpdate: (event: unknown) => void; onEnd?: (event: unknown) => void } }).options;
        const chips = () => Array.from(list.querySelectorAll<HTMLElement>("[data-oriel-tag]")).map((chip) => chip.textContent?.trim());
        const moved = list.querySelectorAll<HTMLElement>("[data-oriel-tag]")[2]!;

        options.onStart?.({ item: moved });
        list.insertBefore(moved, list.querySelectorAll("[data-oriel-tag]")[0]!);
        options.onUpdate({ from: list, item: moved, oldIndex: 2, newIndex: 0 });
        options.onEnd?.({ from: list, item: moved, oldIndex: 2, newIndex: 0 });

        expect(chips()).toEqual(["#alpha", "#beta", "#gamma"]);

        await nextTick();

        expect(values.skills).toEqual(["gamma", "alpha", "beta"]);
        expect(chips()).toEqual(["#gamma", "#alpha", "#beta"]);
    });

    it("never offers the drag affordance on a disabled field", () => {
        expect(tags({ reorderable: true, disabled: true }).wrapper.get("[data-oriel-tag]").classes()).not.toContain("cursor-grab");
    });
});

// v5 lets a paste land and splits the field's text afterwards. Cancelling the paste event, as
// reka's addOnPaste does, is what Lighthouse reports as an input that prevents pasting.
describe("pasting into the tags input", () => {
    function paste(wrapper: ReturnType<typeof tags>["wrapper"], text: string) {
        const input = wrapper.get("input").element as HTMLInputElement;
        const event = new Event("paste", { bubbles: true, cancelable: true });

        input.dispatchEvent(event);
        input.value = text;
        // As Chromium sends it: a paste into a text input carries the pasted text as its data.
        input.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertFromPaste", data: text }));

        return event;
    }

    it("leaves the paste to the browser and splits what landed on the delimiter", async () => {
        const { wrapper, values } = tags({}, ["alpha"]);
        const event = paste(wrapper, "beta, gamma,,alpha");

        await flushPromises();

        expect(event.defaultPrevented).toBe(false);
        expect(values.skills).toEqual(["alpha", "beta", "gamma"]);
        expect((wrapper.get("input").element as HTMLInputElement).value).toBe("");
    });

    it("splits on the declared split keys, and takes a paste with none of them whole", async () => {
        const { wrapper, values } = tags({ splitKeys: ["Tab", ";"] }, []);

        paste(wrapper, "one;two");
        await flushPromises();
        paste(wrapper, "three, four");
        await flushPromises();

        expect(values.skills).toEqual(["one", "two", "three, four"]);
    });
});

describe("the combobox state with nothing to suggest", () => {
    it("keeps aria-expanded false while typing a tag when no suggestions exist, and true once a list is drawn", async () => {
        const plain = tags({}, []);
        const input = plain.wrapper.get("input");
        await input.trigger("focus");
        await input.setValue("o");
        await flushPromises();

        expect(input.attributes("aria-expanded")).toBe("false");

        // POSITIVE CONTROL: with a suggestion that matches, the list is drawn and announced.
        const suggesting = tags({ suggestions: ["oriel"] }, []);
        const other = suggesting.wrapper.get("input");
        await other.trigger("focus");
        await other.setValue("o");
        await flushPromises();

        expect(other.attributes("aria-expanded")).toBe("true");
        plain.wrapper.unmount();
        suggesting.wrapper.unmount();
    });
});
