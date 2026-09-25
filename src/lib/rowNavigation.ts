// An editable cell is excluded whole, as v5's disabledClick() on every editable
// column does: its decorative parts (a chevron, the padding) are not controls.
const INTERACTIVE_SELECTOR =
    'a, button, input, select, label, [role="menuitem"], [role="option"], [role="listbox"], [data-oriel-editable-cell]';

/**
 * Whether a row click originated from an interactive descendant (a link, a
 * button such as the row-actions kebab trigger, a form control, a menu item, or
 * an option inside a listbox) that should handle its own click rather than
 * trigger row navigation (ADR-0017 D5).
 *
 * THE LISTBOX ROLES ARE NOT DEFENSIVE, and the reason they were missing is worth
 * keeping. This guard was written when every overlay in a row portalled its
 * content out of the row's DOM: the dropdown menu does (OrielActionGroup's
 * DropdownMenuPortal) and so does reka's Select, so only their triggers, which
 * are buttons, ever reached this check. The searchable editable cell is the first
 * overlay that renders its list INSIDE the row, and a reka ComboboxItem is a
 * `<div role="option">` rather than any of the elements named above, so choosing
 * an option committed the edit and then navigated away from the table. Relying on
 * every future overlay to remember to portal is the fragile half of that
 * arrangement; naming the roles here is the half that holds.
 */
export function isInteractiveDescendant(target: EventTarget | null): boolean {
    if (!(target instanceof Element)) {
        return false;
    }

    return target.closest(INTERACTIVE_SELECTOR) !== null;
}
