// An editable cell is excluded whole, as v5's disabledClick() on every editable
// column does: its decorative parts (a chevron, the padding) are not controls.
const INTERACTIVE_SELECTOR =
    'a, button, input, select, label, [role="menuitem"], [role="option"], [role="listbox"], [data-oriel-editable-cell]';

/**
 * Whether a row click came from an interactive descendant (a link, a button such as the
 * row-actions trigger, a form control, a menu item, or an option in a listbox) that handles its
 * own click rather than navigating the row.
 *
 * The listbox roles matter because not every overlay portals out of the row: the searchable
 * editable cell renders its list inside it, and a reka ComboboxItem is a `<div role="option">`, so
 * without them choosing an option would commit the edit and then navigate away.
 */
export function isInteractiveDescendant(target: EventTarget | null): boolean {
    if (!(target instanceof Element)) {
        return false;
    }

    return target.closest(INTERACTIVE_SELECTOR) !== null;
}
