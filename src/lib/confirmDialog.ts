import type { OrielActionModal, OrielActionProps } from "@/composables/orielAction";
import { surfaceColor } from "@/lib/colorVariant";
import type { OrielNode } from "@/protocol";

/**
 * The props OrielConfirmDialog takes for a confirming node, in one place so every component that
 * hoists the dialog for a menu or a button passes the same ones. A bulk action's `count` fills the
 * description's :count, which the server cannot see; `slots` are the caller's when they come from
 * a mount answer rather than the node.
 */
export function confirmDialogProps(node: OrielNode | null | undefined, settled: { count?: number; slots?: OrielNode["slots"] } = {}) {
    const modal = (node?.props?.modal ?? {}) as OrielActionModal;
    const color = (node?.props as OrielActionProps | undefined)?.color;

    return {
        heading: modal.heading,
        description: settled.count === undefined ? modal.description : modal.description?.replaceAll(":count", String(settled.count)),
        icon: modal.icon,
        iconColor: modal.iconColor ?? color,
        submitLabel: modal.submitLabel,
        cancelLabel: modal.cancelLabel,
        hideCancelAction: modal.cancelAction === false,
        surface: surfaceColor(color, "action"),
        slots: settled.slots ?? node?.slots,
        node: node ?? undefined,
    };
}
