import type { Ref } from "vue";
import { ref } from "vue";
import { router } from "@inertiajs/vue3";

import { withPageQuery } from "@/lib/bulkActions";
import type { SelectionPayload } from "./orielSelection";

export type OrielActionMethod = "get" | "post" | "put" | "patch" | "delete";

/**
 * Modal chrome, unified across a confirmation and a form modal (ADR-0018 D8):
 * it travels in one `modal` prop, and the separate `confirm` marker selects the
 * confirmation treatment. Submit and cancel labels are the confirmation's two
 * buttons; a form modal uses the form's own submit.
 */
export interface OrielActionModal {
    heading?: string;
    description?: string;
    submitLabel?: string;
    cancelLabel?: string;
    width?: string;
    // ADR-0018 amendment A2/A4: prefill is a fetch marker (true fetches the
    // action's own url, a string fetches a custom one) and keepOpen holds a form
    // modal open after a successful submit. Both are absent by default.
    prefill?: boolean | string;
    keepOpen?: boolean;
    // ADR-0093: the word for a SECOND submit that keeps this modal open for the
    // next entry, a per-SUBMIT sibling of the all-or-nothing keepOpen above.
    // Only a multiple() select's create-option modal carries it.
    createAnotherLabel?: string;
    // ADR-0040 M1: an edge-anchored panel rather than a centred dialog, and the
    // two dismissal opt-outs. Both dismissal keys are absent unless the author
    // turned one off, so the omitted state reads as dismissable.
    slideOver?: boolean;
    closeByClickingAway?: boolean;
    closeByEscaping?: boolean;
    // ADR-0040 M1: a successful submit closes this modal AND its ancestors.
    cancelParentActions?: boolean;
    // ADR-0082's chrome tail. Every one is absent at its default, so the
    // omitted state is the behaviour every modal had before that record.
    stickyHeader?: boolean;
    stickyFooter?: boolean;
    closeButton?: boolean;
    autofocus?: boolean;
    hidden?: boolean;
    /**
     * Leave the page behind the modal usable (v5's `modalClickThrough()`).
     * Closing by clicking away goes with it, which is v5's own behaviour.
     */
    clickThrough?: boolean;
    submitAction?: boolean;
    cancelAction?: boolean;
    /** Dismissal closes the ancestors too, where cancelParentActions is success-only. */
    cancelParentActionsOnClose?: boolean;
    /**
     * ADR-0085. RAW per ADR-0083 D1, two separate bags because they land on
     * two separate elements and must never merge onto one: windowAttributes on
     * the modal's own card, overlayAttributes on the backdrop (the vendored
     * `ui/dialog/DialogContent.vue` and `ui/sheet/SheetContent.vue` carry the
     * "oriel edit (ADR-0085)" prop bridge that forwards the latter onto their
     * `DialogOverlay`/`SheetOverlay`). The collision rule (author's key wins,
     * `class` concatenates) is documented once, on
     * `fields/OrielFieldFrame.vue`'s `extraFieldWrapperAttributes`.
     * `overlayAttributes` lands on nothing when `clickThrough` is set, because
     * that flag removes the overlay element entirely (v5 parity, not a gap).
     */
    windowAttributes?: Record<string, unknown>;
    overlayAttributes?: Record<string, unknown>;
}

/**
 * The wire-facing props an action node carries (ADR-0008, ADR-0018), shared by
 * the standalone button and a dropdown menu item so both fire the same way.
 */
export interface OrielActionProps {
    label?: string;
    action?: string;
    method?: OrielActionMethod;
    url?: string;
    urlInNewTab?: boolean;
    color?: string;
    disabled?: boolean;
    modal?: OrielActionModal;
    confirm?: boolean;
    /**
     * The rendered treatment (ADR-0035 N3c), Filament's button()/link(). Absent
     * on every action that shipped before it, which keeps the solid button as the
     * default everywhere; a notification stamps "link" server-side, matching
     * where v5 applies its own LINK default.
     */
    variant?: "button" | "link";
    /**
     * ADR-0082's trigger chrome. `outlined` is a TREATMENT over the resolved
     * colour rather than a third variant, so it composes with `variant` instead
     * of replacing it; the badge pair is the ADR-0078 vocabulary, reused.
     */
    outlined?: boolean;
    badge?: string | number;
    badgeColor?: string;
    /** Mousetrap-spelled shortcuts that fire this action (ADR-0082). */
    keyBindings?: string[];
    /**
     * The action commits its enclosing form's non-navigating save (ADR-0068 D4).
     * It carries no url of its own, so it never reaches fireOrielAction: the
     * endpoint belongs to the form, and OrielAction routes the click there.
     */
    savesForm?: boolean;
    /**
     * ADR-0085. RAW per ADR-0083 D1: passing e.g. `onclick` through unfiltered
     * is the channel working as designed. The collision rule (author's key
     * wins, `class` concatenates) is documented once, on
     * `fields/OrielFieldFrame.vue`'s `extraFieldWrapperAttributes`.
     */
    extraAttributes?: Record<string, unknown>;
}

/**
 * Fires an action through the Inertia router (ADR-0008): exactly one of action
 * or url carries the behaviour, and if both are set action wins and url is
 * ignored. An action() posts and tracks the pending flag through the router
 * callbacks; a url() navigates, or opens a new tab when requested. Pending is
 * client state and never reaches the wire. This is the shared primitive so the
 * standalone action and a group's menu items run one path, and so a group can
 * fire a confirmed item against its own pending flag after the menu has closed.
 * A form modal is opened rather than fired, so it never reaches here.
 */
export function fireOrielAction(props: OrielActionProps, processing: Ref<boolean>): void {
    if (props.action !== undefined) {
        router.visit(props.action, {
            method: props.method ?? "post",
            preserveScroll: true,
            onStart: () => {
                processing.value = true;
            },
            onFinish: () => {
                processing.value = false;
            },
        });

        return;
    }

    if (props.url === undefined) {
        return;
    }

    if (props.urlInNewTab) {
        window.open(props.url, "_blank", "noopener");

        return;
    }

    router.visit(props.url);
}

/**
 * Fires a bulk action (ADR-0019 D3, ADR-0022 D1/D5): a POST Inertia visit
 * carrying the mode-discriminated selection body, either `{ records, mode:
 * 'explicit' }` with the literal keys or `{ mode: 'all', deselected }` with the
 * exclude list. The table page's current query string rides along on the URL so
 * the server can re-resolve the matching set, in BOTH modes: `selectedKeys()`
 * holds an explicit list to the same search, filters and selectability gate the
 * all-mode branch uses (ADR-0050 D1), so a bulk POST that loses the state
 * resolves an explicit selection against the wrong set just as surely. The visit preserves state so the selection survives the redirect back
 * (ADR-0019 D2 persist). Only keys travel, never row data (ADR-0019 D7).
 *
 * onSuccess is how deselectRecordsAfterCompletion() reaches the selection
 * (ADR-0040 T2). It runs on Inertia's success branch only, not in a finally, so
 * a validation failure or a 500 leaves the reader's selection to retry with;
 * that is the recorded divergence from v5, which deselects either way.
 */
export function fireOrielBulkAction(
    props: OrielActionProps,
    selection: SelectionPayload,
    processing: Ref<boolean>,
    onSuccess?: () => void,
): void {
    if (props.action === undefined) {
        return;
    }

    const url = withPageQuery(props.action);

    router.visit(url, {
        method: props.method ?? "post",
        data: { ...selection },
        preserveScroll: true,
        preserveState: true,
        onStart: () => {
            processing.value = true;
        },
        onSuccess: () => onSuccess?.(),
        onFinish: () => {
            processing.value = false;
        },
    });
}

/**
 * Owns a single action's fire and pending state (ADR-0015 D4). The standalone
 * OrielAction is a button presentation over this; a dropdown menu item is a
 * second presentation. Both call fire() to run the same behaviour and disable
 * their trigger while processing is true.
 */
export function useOrielAction(props: OrielActionProps): { processing: Ref<boolean>; fire: () => void } {
    const processing = ref(false);

    function fire(): void {
        fireOrielAction(props, processing);
    }

    return { processing, fire };
}
