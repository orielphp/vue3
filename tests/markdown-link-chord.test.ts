import { describe, expect, it } from "vitest";

// ADR-0154 S1 (provisional): the shell's search chord stays shut when a field already used it,
// read from the event's prevented default. The markdown editor's engine binds the same chord to
// its link command, so this proves the real engine prevents the default for it, beside a chord it
// does not bind (the positive control that the check can read false).
describe("the markdown engine's link chord", () => {
    async function keydownInEditor(init: KeyboardEventInit): Promise<KeyboardEvent> {
        const { default: EasyMDE } = await import("easymde");
        const textarea = document.createElement("textarea");
        document.body.append(textarea);
        const editor = new EasyMDE({ element: textarea, toolbar: false, status: false, spellChecker: false, autoDownloadFontAwesome: false });
        const field = editor.codemirror.getInputField();
        const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });

        field.dispatchEvent(event);
        editor.toTextArea();
        textarea.remove();

        return event;
    }

    it("prevents the default for its link command", async () => {
        const mac = /Mac/.test(navigator.platform);

        expect((await keydownInEditor({ key: "k", keyCode: 75, ctrlKey: !mac, metaKey: mac })).defaultPrevented).toBe(true);
    });

    it("leaves the default of a chord it does not bind", async () => {
        const mac = /Mac/.test(navigator.platform);

        expect((await keydownInEditor({ key: "j", keyCode: 74, ctrlKey: !mac, metaKey: mac, altKey: true, shiftKey: true })).defaultPrevented).toBe(false);
    });
});
