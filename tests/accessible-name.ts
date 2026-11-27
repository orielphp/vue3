/**
 * A control's accessible name as the buttons here compute it: aria-label when set, else its text,
 * visually hidden parts included.
 */
export function accessibleName(element: Element): string {
    return element.getAttribute("aria-label") ?? (element.textContent ?? "").replace(/\s+/g, " ").trim();
}

/** What a sighted reader sees: the text minus the visually hidden parts. */
export function visibleText(element: Element): string {
    const copy = element.cloneNode(true) as Element;

    copy.querySelectorAll(".sr-only").forEach((hidden) => hidden.remove());

    return (copy.textContent ?? "").replace(/\s+/g, " ").trim();
}
