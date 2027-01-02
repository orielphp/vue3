import type { Ref } from "vue";
import { inject, ref } from "vue";
import { router } from "@inertiajs/vue3";

import { withPageQuery } from "@/lib/bulkActions";
import { navigableUrl } from "@/lib/navigableUrl";
import { orielShared } from "@/lib/orielShared";
import { toastRefusedCall, toastUnsentCall } from "./orielErrors";
import { orielFieldOwnerKey } from "./orielFieldOwner";
import { orielFormKey, type OrielFormContext } from "./orielForm";
import { orielItemActionKey } from "./orielItemAction";
import { keyedLinks, noteDispatch, orielParentKey, PARENTS_KEY, parentPayload, routeParentErrors } from "./orielParents";
import type { OrielParentLink } from "./orielParents";
import type { SelectionPayload } from "./orielSelection";

export type OrielActionMethod = "get" | "post" | "put" | "patch" | "delete";

/**
 * Modal chrome, one `modal` prop shared by a confirmation and a form modal; the `confirm` marker
 * selects the confirmation treatment. Submit and cancel labels are the confirmation's two buttons;
 * a form modal uses the form's own submit.
 */
export interface OrielActionModal {
    heading?: string;
    description?: string;
    submitLabel?: string;
    cancelLabel?: string;
    // modalIcon() and modalIconColor(); the colour defaults to the action's (ADR-0160).
    icon?: string;
    iconColor?: string;
    width?: string;
    // prefill is a fetch marker (true fetches the action's own url, a string a custom one), and
    // keepOpen holds a form modal open after a successful submit. Both absent by default.
    prefill?: boolean | string;
    keepOpen?: boolean;
    // The label for a second submit that keeps this modal open for the next entry, the per-submit
    // sibling of keepOpen. Only a multiple() select's create-option modal carries it.
    createAnotherLabel?: string;
    // An edge-anchored panel rather than a centred dialog, and the two dismissal opt-outs; the
    // dismissal keys are absent unless turned off, so omitted reads as dismissable.
    slideOver?: boolean;
    closeByClickingAway?: boolean;
    closeByEscaping?: boolean;
    // A successful submit closes this modal and its ancestors.
    cancelParentActions?: boolean;
    stickyHeader?: boolean;
    stickyFooter?: boolean;
    closeButton?: boolean;
    autofocus?: boolean;
    hidden?: boolean;
    /**
     * Leaves the page behind the modal usable, and also disables closing by clicking away, as in
     * v5.
     */
    clickThrough?: boolean;
    submitAction?: boolean;
    cancelAction?: boolean;
    /** Dismissal closes the ancestors too, where cancelParentActions is success-only. */
    cancelParentActionsOnClose?: boolean;
    /**
     * Raw attribute bags, two of them because they land on
     * two separate elements and must never merge onto one: windowAttributes on
     * the modal's own card, overlayAttributes on the backdrop (the vendored
     * `ui/dialog/DialogContent.vue` and `ui/sheet/SheetContent.vue` carry the
     * "oriel edit" prop bridge that forwards the latter onto their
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
 * The wire props an action node carries, shared by the standalone button and a dropdown menu item
 * so both fire the same way.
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
     * The rendered treatment, set by `button()`, `link()` or `iconButton()`. Absent means the solid
     * button; a notification stamps "link" server side, where v5 applies its LINK default.
     */
    variant?: "button" | "link" | "iconButton";
    /** A registered icon name, drawn beside the label, or alone on an icon button. */
    icon?: string;
    iconPosition?: "before" | "after";
    /** Size, xs to xl, as in v5; absent keeps the host's default. */
    size?: string;
    tooltip?: string;
    /**
     * Trigger chrome. `outlined` is a treatment over the resolved colour rather than a third
     * variant, so it composes with `variant`; the badge pair is the global-search result action's
     * vocabulary.
     */
    outlined?: boolean;
    badge?: string | number;
    badgeColor?: string;
    /** Mousetrap-spelled shortcuts that fire this action. */
    keyBindings?: string[];
    /**
     * The action commits its enclosing form's non-navigating save. It has no url of its own, so it
     * never reaches fireOrielAction: the endpoint is the form's, and OrielAction routes the click
     * there.
     */
    savesForm?: boolean;
    /**
     * Raw: passing `onclick` through unfiltered is the channel working as designed. The collision
     * rule is documented on `fields/OrielFieldFrame.vue`'s `extraFieldWrapperAttributes`.
     */
    extraAttributes?: Record<string, unknown>;
    /**
     * The action's arguments, sealed by the server to its key. Opaque here: every POST the
     * action makes posts it back under `_oriel_arguments`, and its handler opens it.
     */
    arguments?: string;
    /** A second submit of the modal form it is drawn in, as in v5. */
    submitsModal?: boolean;
    /**
     * The action's key, when its click runs a closure that writes the enclosing form's state: it
     * has no route, and the click is the form's reactive round trip naming it.
     */
    writesState?: string;
    /** That submit keeps the modal open for the next entry, the create-another half. */
    keepsModalOpen?: boolean;
    /**
     * The click posts its form's state with the call, as the form's round trip posts it: an action
     * of a page form running its closure on the page's call route (core ADR-0172).
     */
    postsState?: boolean;
}

/** The request body member an action's sealed arguments ride, `SealedArguments::REQUEST_KEY`. */
export const ARGUMENTS_KEY = "_oriel_arguments";

export function argumentsPayload(sealed: unknown): Record<string, string> {
    return typeof sealed === "string" ? { [ARGUMENTS_KEY]: sealed } : {};
}

/** The form's state a call carries, and where a validation failure of what it posted is painted. */
export interface StateCall {
    body: Record<string, unknown>;
    onError: (errors: Record<string, string>) => void;
}

/** The state call of an action marked `postsState`, for the form around it, naming an item when one was clicked. */
export function stateCall(props: OrielActionProps, form: OrielFormContext | undefined, item?: { field: string; index: number }): StateCall | undefined {
    const body = props.postsState === true ? form?.callState?.(item) : undefined;

    return body === undefined || form === undefined ? undefined : { body, onError: (errors) => form.setErrors(errors) };
}

// Inertia keeps every instance on a preserveState answer whatever page answers, so state is kept
// only for an answer on this page; another page mounts afresh, as v5's redirect does.
function samePage(page: { url: string }): boolean {
    return new URL(page.url, window.location.href).pathname === window.location.pathname;
}

/**
 * Whether a visit's answer follows a hook's or the closure's halt() (core ADR-0166, ADR-0170): v5
 * returns without unmounting the action, so its modal stays, and the page keeps its state for it.
 */
function halted(page: { props: Record<string, unknown> }): boolean {
    return orielShared(page)?.halted === true;
}

/**
 * Fires an action through the Inertia router: one of action or url carries the behaviour, action
 * winning if both are set. An action() posts and tracks the pending flag through the router
 * callbacks; a url() navigates, or opens a new tab when asked. Pending is client state and never
 * reaches the wire. Shared so the standalone action and a group's menu items run one path, and a
 * group can fire a confirmed item against its own pending flag after the menu closed. A form modal
 * is opened rather than fired, so it never reaches here.
 */
export function fireOrielAction(props: OrielActionProps, processing: Ref<boolean>, parent?: OrielParentLink, onHalted?: () => void, state?: StateCall): void {
    const member = `action "${props.label ?? ""}"`;

    if (props.action !== undefined) {
        const action = navigableUrl(props.action, member);

        if (action === undefined) {
            return;
        }

        const method = props.method ?? "post";
        // An action drawn inside a modal carries its chain; a GET carries nothing, since
        // a query string is logged.
        const links = method === "get" ? [] : keyedLinks(parent);
        const data = {
            ...(links.length > 0 ? { [PARENTS_KEY]: parentPayload(links, true) } : {}),
            ...(method === "get" ? {} : argumentsPayload(props.arguments)),
            ...(method === "get" ? {} : (state?.body ?? {})),
        };

        noteDispatch(links);

        router.visit(action, {
            method,
            ...(Object.keys(data).length > 0 ? { data: data as unknown as Record<string, string> } : {}),
            preserveScroll: true,
            // A call carrying the form's state keeps it on its own page, as v5 keeps the form's Livewire state across the action.
            preserveState: state === undefined ? halted : samePage,
            onStart: () => {
                processing.value = true;
            },
            onSuccess: (page) => {
                if (halted(page)) {
                    onHalted?.();
                }
            },
            onFinish: () => {
                processing.value = false;
            },
            onHttpException: toastRefusedCall,
            onNetworkError: toastUnsentCall,
            // A parent's failed validation is painted on the parent's own fields.
            onError: (errors) => {
                if (links.length > 0) {
                    routeParentErrors(errors ?? {}, links);
                }

                state?.onError(errors ?? {});
            },
        });

        return;
    }

    const url = navigableUrl(props.url, member);

    if (url === undefined) {
        return;
    }

    if (props.urlInNewTab) {
        window.open(url, "_blank", "noopener");

        return;
    }

    followUrl(url);
}

/**
 * v5 draws a url action as an href. A url on another origin is followed as one, since a visit
 * would send the XSRF header and fail on CORS; a same origin url is visited, and followed as an
 * href when it answers with no Inertia page (a download, a plain route), which a visit would draw
 * as Inertia's error dialog. That url is requested twice, once by the visit and once by the browser.
 */
function followUrl(url: string): void {
    let leaves: boolean;

    try {
        leaves = new URL(url, window.location.href).origin !== window.location.origin;
    } catch {
        leaves = false;
    }

    if (leaves) {
        window.location.assign(url);

        return;
    }

    router.visit(url, {
        onHttpException: (response) => {
            if (response.headers["x-inertia"] !== undefined) {
                return;
            }

            window.location.assign(url);

            return false;
        },
    });
}

/**
 * Fires a bulk action: a POST visit carrying the mode-discriminated selection body, `{ records,
 * mode: 'explicit' }` with literal keys or `{ mode: 'all', deselected }` with the exclude list.
 * The page's query string rides on the URL in both modes, because `selectedKeys()` holds an
 * explicit list to the same search, filters and selectability gate the all branch uses. The visit
 * preserves state so the selection survives the redirect back. Only keys travel, never row data.
 *
 * onSuccess is how deselectRecordsAfterCompletion() reaches the selection, on Inertia's success
 * branch only, so a validation failure or a 500 leaves the selection to retry with, where v5
 * deselects either way.
 */
export function fireOrielBulkAction(
    props: OrielActionProps,
    selection: SelectionPayload,
    processing: Ref<boolean>,
    onSuccess?: () => void,
    onHalted?: () => void,
): void {
    if (props.action === undefined) {
        return;
    }

    const url = withPageQuery(props.action);

    router.visit(url, {
        method: props.method ?? "post",
        data: { ...selection, ...argumentsPayload(props.arguments) },
        preserveScroll: true,
        preserveState: samePage,
        onStart: () => {
            processing.value = true;
        },
        onSuccess: (page) => (halted(page) ? onHalted?.() : onSuccess?.()),
        onFinish: () => {
            processing.value = false;
        },
        onHttpException: toastRefusedCall,
        onNetworkError: toastUnsentCall,
    });
}

/** What an action reads from its surroundings when it fires: the modal chain, the repeater item, the form and the field. */
export function useActionContext() {
    return {
        parent: inject(orielParentKey, undefined),
        item: inject(orielItemActionKey, undefined),
        form: inject(orielFormKey, undefined),
        field: inject(orielFieldOwnerKey, undefined),
    };
}

export type OrielActionContext = ReturnType<typeof useActionContext>;

/**
 * Fires one action against the pending flag of whoever owns it: a button, a menu item or a group's
 * confirmed item, so all three take the same branches.
 */
export function fireAction(props: OrielActionProps, processing: Ref<boolean>, { parent, item, form, field }: OrielActionContext, onHalted?: () => void): void {
    if (props.writesState !== undefined) {
        if (item !== undefined) {
            item.fire(props, processing);
        } else {
            // The field whose own slot holds it, when it writes to this form: one key may sit
            // on many fields (core ADR-0159 amendment of 2026-12-02).
            const owner = field?.owner();

            form?.callAction?.(props.writesState, owner !== undefined && owner.form === form ? { field: owner.name } : undefined);
        }

        return;
    }

    if (item !== undefined && props.action !== undefined && (props.method ?? "post") !== "get") {
        item.fire(props, processing, onHalted);

        return;
    }

    fireOrielAction(props, processing, parent, onHalted, stateCall(props, form));
}

/**
 * Owns a single action's fire and pending state. OrielAction is a button presentation over this
 * and a dropdown menu item a second; both call fire() and disable their trigger while processing.
 */
export function useOrielAction(current: () => OrielActionProps): { processing: Ref<boolean>; fire: (onHalted?: () => void) => void } {
    const processing = ref(false);
    const context = useActionContext();

    // Read at fire time: Vue may hand this instance another node.
    const fire = (onHalted?: () => void): void => fireAction(current(), processing, context, onHalted);

    return { processing, fire };
}
