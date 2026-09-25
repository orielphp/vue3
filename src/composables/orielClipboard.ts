import { toast } from "vue-sonner";

/**
 * The one click-to-copy mechanism. Both call sites (a swatch button, a text button) render their
 * own trigger; the clipboard call, the confirmation and the failure report are shared here.
 *
 * The failure path is the point: `navigator.clipboard` needs a secure context, so on plain http it
 * always rejects, which neither Pest layer can see. Reporting it keeps the defect visible rather
 * than a click that silently does nothing.
 */
export interface ClipboardSource {
    /** The raw value to copy, never the truncated display text. */
    value: () => string;
    /** The confirmation announced on success; the copied value itself when unset. */
    message?: () => string | undefined;
    /** The report when the clipboard is unavailable or refuses. */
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
