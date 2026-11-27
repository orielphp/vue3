import { computed, ref } from "vue";
import { surfaceColor, type SurfaceColor } from "@/lib/colorVariant";

/** A control's confirmation, from core's deleteAction(), cloneAction() or addAction(). */
export interface ItemConfirmation {
    heading?: string;
    description?: string;
    submitLabel?: string;
    cancelLabel?: string;
    icon?: string;
    iconColor?: string;
    color?: string;
}

/**
 * One confirm dialog per repeater or builder, shared by its controls: a control without a
 * confirmation runs at once, one with a confirmation runs on confirm.
 */
export function useItemConfirmation() {
    // Kept apart from the open state: the confirm button also closes the dialog, and its close can
    // land before the confirm does.
    const pending = ref<{ chrome: ItemConfirmation; run: () => void } | null>(null);
    const open = ref(false);

    const chrome = computed<ItemConfirmation>(() => pending.value?.chrome ?? {});
    const surface = computed<SurfaceColor>(() => surfaceColor(pending.value?.chrome.color, "action"));

    /**
     * `position` (1-based) fills a heading that defaulted to the control's label, "Remove item
     * :position", as the label itself is filled.
     */
    function guard(confirmation: ItemConfirmation | undefined, run: () => void, position?: number): void {
        if (confirmation === undefined) {
            run();

            return;
        }

        const heading = position === undefined ? confirmation.heading : confirmation.heading?.replaceAll(":position", String(position));

        pending.value = { chrome: { ...confirmation, heading }, run };
        open.value = true;
    }

    function confirm(): void {
        const current = pending.value;
        open.value = false;
        pending.value = null;
        current?.run();
    }

    return { open, chrome, surface, guard, confirm };
}
