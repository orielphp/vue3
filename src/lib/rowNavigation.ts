const INTERACTIVE_SELECTOR = 'a, button, input, select, label, [role="menuitem"]';

/**
 * Whether a row click originated from an interactive descendant (a link, a
 * button such as the row-actions kebab trigger, a form control, or a menu
 * item) that should handle its own click rather than trigger row navigation
 * (ADR-0017 D5). The dropdown menu's own content is portalled outside the
 * row's DOM entirely (OrielActionGroup's DropdownMenuPortal), so only its
 * trigger button needs this guard in practice; the check stays generic
 * rather than assuming that structure.
 */
export function isInteractiveDescendant(target: EventTarget | null): boolean {
    if (!(target instanceof Element)) {
        return false;
    }

    return target.closest(INTERACTIVE_SELECTOR) !== null;
}
