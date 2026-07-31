import { toast } from "vue-sonner";

/**
 * The one click-to-copy mechanism (ADR-0034 C1b, generalised by ADR-0049).
 *
 * Extracted when the text column gained `copyable()`: the colour swatch had
 * shipped the behaviour first, and a second hand-rolled copy would have meant
 * two failure paths to keep honest instead of one. Both call sites render their
 * own trigger (a swatch button, a text button); only the clipboard call, the
 * confirmation, and the failure report are shared, which is exactly what lives
 * here.
 *
 * The failure path is the point. `navigator.clipboard` needs a secure context,
 * so on plain http this ALWAYS rejects, and neither Pest layer can see that
 * (standing rule 6). Reporting it is what keeps the defect visible to a real
 * user instead of a click that silently does nothing.
 */
export interface ClipboardSource {
    /** The RAW value to place on the clipboard, never the truncated display text. */
    value: () => string;
    /** The confirmation announced on success; the copied value itself when unset. */
    message?: () => string | undefined;
    /** The honest report when the clipboard is unavailable or refuses. */
    failedLabel: () => string;
}

export interface OrielClipboard {
    copy: () => Promise<void>;
}

export function useOrielClipboard(source: ClipboardSource): OrielClipboard {
    async function copy(): Promise<void> {
        const value = source.value();

        try {
            if (!navigator.clipboard) {
                throw new Error("The clipboard API is unavailable outside a secure context.");
            }

            await navigator.clipboard.writeText(value);

            toast.success(source.message?.() ?? value);
        } catch {
            toast.error(source.failedLabel());
        }
    }

    return { copy };
}
