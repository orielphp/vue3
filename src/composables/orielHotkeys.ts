import { onBeforeUnmount, onMounted, toValue, type MaybeRefOrGetter } from "vue";

/**
 * Keyboard shortcuts for an action trigger (ADR-0082).
 *
 * WHY THIS EXISTS RATHER THAN A DEPENDENCY. v5 binds a shortcut through
 * Alpine's `x-mousetrap.global.{binding}` directive, which is a library plus a
 * directive this renderer has neither of. What the directive actually does is
 * compare four modifier booleans and a key name, then click the element; that
 * is the whole of the code below, and it is smaller than the adapter a library
 * would need. The SPELLING stays Mousetrap's, because it is what v5's authors
 * write and what the server validates (`Schema\Support\KeyBinding`).
 *
 * ONE LISTENER PER MOUNTED TRIGGER, on the document, because a shortcut is
 * global by definition: the point of `mod+s` on a Save action is that it works
 * while the reader's focus is anywhere on the page. It is removed on unmount,
 * so a modal's action stops answering the moment the modal closes.
 */
type Binding = {
    key: string;
    ctrl: boolean;
    meta: boolean;
    alt: boolean;
    shift: boolean;
    /** `mod` resolves per platform, so the matcher accepts either. */
    mod: boolean;
};

/**
 * The named keys the server's vocabulary admits, mapped onto what
 * `KeyboardEvent.key` reports. Everything else is a single character and
 * compares directly, lower-cased so `S` and `s` are one binding.
 */
const NAMED_KEYS: Record<string, string> = {
    enter: "enter",
    esc: "escape",
    escape: "escape",
    space: " ",
    tab: "tab",
    backspace: "backspace",
    del: "delete",
    delete: "delete",
    ins: "insert",
    insert: "insert",
    up: "arrowup",
    down: "arrowdown",
    left: "arrowleft",
    right: "arrowright",
    home: "home",
    end: "end",
    pageup: "pageup",
    pagedown: "pagedown",
};

function parse(binding: string): Binding {
    const parts = binding.toLowerCase().trim().split("+");
    const raw = parts.pop() ?? "";
    const modifiers = new Set(parts);

    return {
        key: NAMED_KEYS[raw] ?? raw,
        ctrl: modifiers.has("ctrl") || modifiers.has("control"),
        meta: modifiers.has("meta") || modifiers.has("command"),
        alt: modifiers.has("alt") || modifiers.has("option"),
        shift: modifiers.has("shift"),
        mod: modifiers.has("mod"),
    };
}

/**
 * Whether the reader is typing. Mousetrap ignores its own bindings inside a
 * field for the obvious reason, and so does this: a bare `n` shortcut that
 * fired while someone was writing a name would be unusable. A binding WITH a
 * modifier still fires, because `mod+s` inside a textarea is exactly the case
 * a save shortcut exists for.
 */
function isTyping(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) {
        return false;
    }

    return (
        target.isContentEditable ||
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement
    );
}

function matches(binding: Binding, event: KeyboardEvent): boolean {
    const key = event.key.toLowerCase();

    if (key !== binding.key) {
        return false;
    }

    // `mod` is Command on a Mac and Control elsewhere, and only the browser
    // knows which this is. It is resolved by accepting whichever the platform
    // uses rather than by sniffing the user agent, which is both shorter and
    // correct on a machine whose platform string lies.
    const modHeld = binding.mod ? event.metaKey || event.ctrlKey : true;
    const ctrlHeld = binding.mod ? true : event.ctrlKey === binding.ctrl;
    const metaHeld = binding.mod ? true : event.metaKey === binding.meta;

    return modHeld && ctrlHeld && metaHeld && event.altKey === binding.alt && event.shiftKey === binding.shift;
}

/** True when the binding carries any modifier, which is what lets it fire while typing. */
function isModified(binding: Binding): boolean {
    return binding.ctrl || binding.meta || binding.alt || binding.mod;
}

export function useOrielHotkeys(
    bindings: MaybeRefOrGetter<string[] | undefined>,
    invoke: () => void,
    isDisabled: MaybeRefOrGetter<boolean> = false,
): void {
    function onKeydown(event: KeyboardEvent): void {
        const declared = toValue(bindings) ?? [];

        if (declared.length === 0 || toValue(isDisabled)) {
            return;
        }

        for (const spelling of declared) {
            const binding = parse(spelling);

            if (!matches(binding, event)) {
                continue;
            }

            if (isTyping(event.target) && !isModified(binding)) {
                return;
            }

            // preventDefault before the invoke, because the commonest useful
            // binding (`mod+s`) is one the browser already owns, and letting
            // the save dialog open beside the action would be worse than not
            // binding it at all.
            event.preventDefault();
            invoke();

            return;
        }
    }

    onMounted(() => document.addEventListener("keydown", onKeydown));
    onBeforeUnmount(() => document.removeEventListener("keydown", onKeydown));
}
