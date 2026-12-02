import { defineComponent, h } from "vue";
import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import { useOrielHotkeys, useOrielHotkeysFor } from "@/composables/orielHotkeys";

// The shortcut matcher. Every assertion presses a real key on the document, because the mechanism
// is a document listener and calling the matcher directly would prove nothing about the
// registration.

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

    describe("behind an open modal (v5's H())", () => {
        function openDialog(attrs: Record<string, string> = {}, role = "dialog"): HTMLElement {
            const dialog = document.createElement("div");

            dialog.setAttribute("role", role);
            dialog.setAttribute("data-state", "open");
            Object.entries(attrs).forEach(([name, value]) => dialog.setAttribute(name, value));
            document.body.appendChild(dialog);

            return dialog;
        }

        function elementHarness(trigger: () => HTMLElement | undefined) {
            const invoke = vi.fn();
            const wrapper = mount(
                defineComponent({
                    setup() {
                        useOrielHotkeys(() => ["mod+s"], () => invoke(), false, trigger);

                        return () => h("div");
                    },
                }),
            );

            return { invoke, wrapper };
        }

        it("does not fire, nor consume the key, while a dialog or alertdialog is open", () => {
            for (const role of ["dialog", "alertdialog"]) {
                const dialog = openDialog({}, role);
                const { invoke, wrapper } = elementHarness(() => document.body);

                expect(press("s", { metaKey: true })).toBe(false);
                expect(invoke).not.toHaveBeenCalled();

                dialog.remove();
                // POSITIVE CONTROL: the same trigger and key fire once the dialog is gone.
                press("s", { metaKey: true });
                expect(invoke).toHaveBeenCalledTimes(1);

                wrapper.unmount();
            }
        });

        it("fires for a trigger inside the open dialog, and answers the topmost of two", () => {
            const lower = openDialog();
            const upper = openDialog();
            const inLower = document.createElement("button");
            const inUpper = document.createElement("button");

            lower.appendChild(inLower);
            upper.appendChild(inUpper);

            const behind = elementHarness(() => inLower);
            const front = elementHarness(() => inUpper);

            press("s", { metaKey: true });
            expect(behind.invoke).not.toHaveBeenCalled();
            expect(front.invoke).toHaveBeenCalledTimes(1);

            behind.wrapper.unmount();
            front.wrapper.unmount();
            lower.remove();
            upper.remove();
        });

        it("ignores a closing dialog, a click-through modal and a popover", () => {
            const closing = openDialog();
            closing.setAttribute("data-state", "closed");
            const clickThrough = openDialog({ "data-oriel-click-through": "" });
            const wrapperEl = document.createElement("div");
            wrapperEl.setAttribute("data-reka-popper-content-wrapper", "");
            document.body.appendChild(wrapperEl);
            const popover = document.createElement("div");
            popover.setAttribute("role", "dialog");
            popover.setAttribute("data-state", "open");
            wrapperEl.appendChild(popover);

            const { invoke, wrapper } = elementHarness(() => document.body);

            press("s", { metaKey: true });
            expect(invoke).toHaveBeenCalledTimes(1);

            wrapper.unmount();
            closing.remove();
            clickThrough.remove();
            wrapperEl.remove();
        });

        it("silences a group's item bindings the same way", () => {
            const invoke = vi.fn();
            const wrapper = mount(
                defineComponent({
                    setup() {
                        useOrielHotkeysFor(() => ["a"], () => ["mod+s"], () => invoke(), () => false, () => document.body);

                        return () => h("div");
                    },
                }),
            );
            const dialog = openDialog();

            press("s", { metaKey: true });
            expect(invoke).not.toHaveBeenCalled();

            dialog.remove();
            press("s", { metaKey: true });
            expect(invoke).toHaveBeenCalledTimes(1);

            wrapper.unmount();
        });
    });
});

describe("bindings read the physical key where the produced character is not a Latin letter or digit (R4-07)", () => {
    it("fires an Option chord on a Mac, where alt+s produces a different character", () => {
        const { invoke, wrapper } = harness(["alt+s"]);

        press("s", { altKey: true, code: "KeyS" });
        expect(invoke).toHaveBeenCalledTimes(1);

        press("ß", { altKey: true, code: "KeyS" });
        expect(invoke).toHaveBeenCalledTimes(2);

        wrapper.unmount();
    });

    it("fires a shifted digit, where shift+1 produces another character", () => {
        const { invoke, wrapper } = harness(["shift+1"]);

        press("!", { shiftKey: true, code: "Digit1" });

        expect(invoke).toHaveBeenCalledTimes(1);

        wrapper.unmount();
    });

    it("fires mod+s on a Cyrillic layout, where the key produces another letter", () => {
        const { invoke, wrapper } = harness(["mod+s"]);

        press("ы", { ctrlKey: true, code: "KeyS" });

        expect(invoke).toHaveBeenCalledTimes(1);

        wrapper.unmount();
    });

    it("still fires a plain letter by its character, and not on another key", () => {
        const { invoke, wrapper } = harness(["mod+s"]);

        press("s", { metaKey: true, code: "KeyS" });
        expect(invoke).toHaveBeenCalledTimes(1);

        // The positive control for the fallback: a character outside the Latin set on a different
        // physical key, and a Latin letter that is not the bound one, both stay silent.
        press("ы", { ctrlKey: true, code: "KeyD" });
        press("d", { metaKey: true, code: "KeyS" });
        expect(invoke).toHaveBeenCalledTimes(1);

        wrapper.unmount();
    });

    it("still fires a binding spelled as the produced character itself", () => {
        const { invoke, wrapper } = harness(["!"]);

        press("!", { shiftKey: false, code: "Digit1" });

        expect(invoke).toHaveBeenCalledTimes(1);

        wrapper.unmount();
    });

    it("trusts a Latin character over its physical position, as on a Dvorak layout", () => {
        const { invoke, wrapper } = harness(["mod+s"]);

        // The physical S key of a Dvorak layout produces "o": that is ctrl+o to the reader.
        press("o", { ctrlKey: true, code: "KeyS" });

        expect(invoke).not.toHaveBeenCalled();

        wrapper.unmount();
    });
});
