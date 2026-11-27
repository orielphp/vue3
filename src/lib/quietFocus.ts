let quiet: Element | null = null;

/**
 * Focuses an element on the reader's behalf, such as a modal's first field, so a control that
 * reacts to the reader's own focus (a combobox opening its list) can tell this one apart: v5
 * focuses a modal's first field and opens nothing.
 */
export function focusQuietly(element: HTMLElement): void {
    quiet = element;

    try {
        element.focus();
    } finally {
        quiet = null;
    }
}

/** Whether a focus event is the one `focusQuietly()` is making; focus fires synchronously inside it. */
export function isQuietFocus(event: Event): boolean {
    return quiet !== null && event.target === quiet;
}
