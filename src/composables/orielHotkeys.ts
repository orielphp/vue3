import { onBeforeUnmount, onMounted, toValue, type MaybeRefOrGetter } from "vue";

/**
 * Keyboard shortcuts for an action trigger.
 *
 * No dependency: v5 binds through Alpine's `x-mousetrap.global.{binding}`, a library and a
 * directive this renderer lacks. The directive compares four modifier booleans and a key name,
 * then clicks the element, which is all the code below, smaller than a library adapter. The
 * spelling stays Mousetrap's, what v5 authors write and the server validates.
 *
 * One document listener per mounted trigger, since a shortcut is global: `mod+s` on Save works
 * wherever focus is. It is removed on unmount, so a modal's action stops answering when the
 * modal closes.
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
 * The named keys the server admits, mapped onto what `KeyboardEvent.key` reports. Everything else
 * is a single character, compared lower-cased so `S` and `s` are one binding.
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
 * Whether the reader is typing. Like Mousetrap, bindings are ignored inside a field, since a bare
 * `n` shortcut firing while someone types a name would be unusable. A binding with a modifier
 * still fires: `mod+s` in a textarea is exactly what a save shortcut is for.
 */
export function isTyping(target: EventTarget | null): boolean {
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

/**
 * Whether the event's key is the binding's: by the character it produced, or, where that is no
 * Latin letter or digit (an Option chord on a Mac, a shifted digit, a Cyrillic or Greek layout),
 * by the physical key's letter or digit. v5's Mousetrap reads the key code, which falls back to the
 * US position the same way; a Latin character wins so a Dvorak reader's ctrl+o is not read as
 * ctrl+s.
 */
function keyMatches(binding: Binding, event: KeyboardEvent): boolean {
    const key = event.key.toLowerCase();

    if (key === binding.key) {
        return true;
    }

    if (/^[a-z0-9]$/.test(key)) {
        return false;
    }

    const physical = /^(?:Key([A-Z])|Digit([0-9]))$/.exec(event.code);

    return physical !== null && (physical[1] ?? physical[2] ?? "").toLowerCase() === binding.key;
}

function matches(binding: Binding, event: KeyboardEvent): boolean {
    if (!keyMatches(binding, event)) {
        return false;
    }

    // `mod` is Command on a Mac and Control elsewhere; accepting whichever the platform uses is
    // shorter than sniffing the user agent and correct when the platform string lies.
    const modHeld = binding.mod ? event.metaKey || event.ctrlKey : true;
    const ctrlHeld = binding.mod ? true : event.ctrlKey === binding.ctrl;
    const metaHeld = binding.mod ? true : event.metaKey === binding.meta;

    return modHeld && ctrlHeld && metaHeld && event.altKey === binding.alt && event.shiftKey === binding.shift;
}

/**
 * Whether a declared binding string, in the shared vocabulary (`mod`, the aliases), answers
 * the event.
 */
export function matchesHotkey(binding: string, event: KeyboardEvent): boolean {
    return matches(parse(binding), event);
}

/** True when the binding has any modifier, which lets it fire while typing. */
function isModified(binding: Binding): boolean {
    return binding.ctrl || binding.meta || binding.alt || binding.mod;
}

/**
 * Whether the event answers one of the declared bindings. preventDefault before the caller
 * invokes, because the most useful binding (`mod+s`) is one the browser owns, and opening its save
 * dialog beside the action would be worse than no binding.
 */
function claims(declared: string[], event: KeyboardEvent): boolean {
    for (const spelling of declared) {
        const binding = parse(spelling);

        if (!matches(binding, event)) {
            continue;
        }

        if (isTyping(event.target) && !isModified(binding)) {
            return false;
        }

        event.preventDefault();

        return true;
    }

    return false;
}

/**
 * As in v5, the shortcut answers only when no modal is open, or when the trigger sits inside
 * the open one, so a binding behind a modal neither fires nor stacks a second copy of its own
 * modal. A click-through modal leaves the page live, as v5's `aria-modal="false"` does, and a
 * popover is not a modal.
 */
function blockedByModal(trigger: HTMLElement | undefined): boolean {
    const open = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]')).filter(
        (dialog) => !dialog.hasAttribute("data-oriel-click-through") && dialog.closest("[data-reka-popper-content-wrapper]") === null,
    );
    const topmost = open[open.length - 1];

    return topmost !== undefined && !(trigger !== undefined && topmost.contains(trigger));
}

export function useOrielHotkeys(
    bindings: MaybeRefOrGetter<string[] | undefined>,
    invoke: () => void,
    isDisabled: MaybeRefOrGetter<boolean> = false,
    element: () => HTMLElement | undefined = () => undefined,
): void {
    useOrielHotkeysFor(
        () => [null],
        () => toValue(bindings),
        () => invoke(),
        () => toValue(isDisabled),
        element,
    );
}

/**
 * One listener for several triggers, each with its own bindings: an action group binds every item,
 * as v5's grouped action binds its own list item, which stays in the DOM while the menu is closed.
 * The first item claiming the key answers it.
 */
export function useOrielHotkeysFor<T>(
    items: MaybeRefOrGetter<T[]>,
    bindingsOf: (item: T) => string[] | undefined,
    invoke: (item: T) => void,
    isDisabled: (item: T) => boolean,
    element: () => HTMLElement | undefined = () => undefined,
): void {
    function onKeydown(event: KeyboardEvent): void {
        if (blockedByModal(element())) {
            return;
        }

        for (const item of toValue(items)) {
            const declared = bindingsOf(item) ?? [];

            if (declared.length === 0 || isDisabled(item)) {
                continue;
            }

            if (claims(declared, event)) {
                invoke(item);

                return;
            }
        }
    }

    onMounted(() => document.addEventListener("keydown", onKeydown));
    onBeforeUnmount(() => document.removeEventListener("keydown", onKeydown));
}
