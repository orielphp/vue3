import { defineComponent, h } from "vue";
import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import { useOrielHotkeys } from "@/composables/orielHotkeys";

// ADR-0082: the shortcut matcher. Every assertion presses a real key on the
// document, because the mechanism IS a document listener and a unit that called
// the matcher directly would prove nothing about the registration.

function harness(bindings: string[] | undefined, disabled = false) {
    const invoke = vi.fn();

    const wrapper = mount(
        defineComponent({
            setup() {
                useOrielHotkeys(
                    () => bindings,
                    () => invoke(),
                    () => disabled,
                );

                return () => h("div");
            },
        }),
    );

    return { invoke, wrapper };
}

function press(key: string, modifiers: Partial<KeyboardEventInit> = {}, target?: Element): boolean {
    const event = new KeyboardEvent("keydown", { key, cancelable: true, bubbles: true, ...modifiers });

    (target ?? document.body).dispatchEvent(event);

    return event.defaultPrevented;
}

describe("useOrielHotkeys", () => {
    it("fires on the declared chord and not on the bare key", () => {
        const { invoke, wrapper } = harness(["mod+s"]);

        press("s");
        expect(invoke).not.toHaveBeenCalled();

        press("s", { metaKey: true });
        expect(invoke).toHaveBeenCalledTimes(1);

        wrapper.unmount();
    });

    it("resolves mod to either platform modifier", () => {
        const { invoke, wrapper } = harness(["mod+k"]);

        press("k", { ctrlKey: true });
        press("k", { metaKey: true });

        expect(invoke).toHaveBeenCalledTimes(2);

        wrapper.unmount();
    });

    it("distinguishes ctrl from meta when the author named one", () => {
        const { invoke, wrapper } = harness(["ctrl+k"]);

        press("k", { metaKey: true });
        expect(invoke).not.toHaveBeenCalled();

        press("k", { ctrlKey: true });
        expect(invoke).toHaveBeenCalledTimes(1);

        wrapper.unmount();
    });

    it("prevents the browser's own default for the chord it consumes", () => {
        const { wrapper } = harness(["mod+s"]);

        expect(press("s", { metaKey: true })).toBe(true);
        // POSITIVE CONTROL: a key it does not claim passes through untouched.
        expect(press("d", { metaKey: true })).toBe(false);

        wrapper.unmount();
    });

    it("ignores an unmodified binding while the reader is typing, and honours a modified one", () => {
        const input = document.createElement("input");
        document.body.appendChild(input);

        const bare = harness(["n"]);
        press("n", {}, input);
        expect(bare.invoke).not.toHaveBeenCalled();
        // POSITIVE CONTROL: the same key outside a field does fire.
        press("n");
        expect(bare.invoke).toHaveBeenCalledTimes(1);
        bare.wrapper.unmount();

        const modified = harness(["mod+s"]);
        press("s", { metaKey: true }, input);
        expect(modified.invoke).toHaveBeenCalledTimes(1);
        modified.wrapper.unmount();

        input.remove();
    });

    it("maps the named keys onto what the browser reports", () => {
        const { invoke, wrapper } = harness(["shift+esc"]);

        press("Escape", { shiftKey: true });

        expect(invoke).toHaveBeenCalledTimes(1);

        wrapper.unmount();
    });

    it("does nothing while the action is disabled, and nothing once unmounted", () => {
        const disabled = harness(["mod+s"], true);
        press("s", { metaKey: true });
        expect(disabled.invoke).not.toHaveBeenCalled();
        disabled.wrapper.unmount();

        const live = harness(["mod+s"]);
        live.wrapper.unmount();
        press("s", { metaKey: true });
        expect(live.invoke).not.toHaveBeenCalled();
    });

    it("registers nothing at all for an action with no bindings", () => {
        const { invoke, wrapper } = harness(undefined);

        press("s", { metaKey: true });

        expect(invoke).not.toHaveBeenCalled();

        wrapper.unmount();
    });
});
