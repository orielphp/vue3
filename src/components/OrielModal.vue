<script lang="ts">
// One open modal on the host stack (ADR-0018 D4). It is an internal child of
// OrielModalHost, never registered or exported. inheritAttrs is off so nothing
// leaks onto the dialog.
export default { inheritAttrs: false };
</script>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, provide, ref, watch } from "vue";
import { LoaderCircle, X } from "@lucide/vue";
import { toast } from "vue-sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import type { OrielActionModal } from "@/composables/orielAction";
import { messageFor, orielErrorMessages } from "@/composables/orielErrors";
import { orielModalKey, resolvePrefillData } from "@/composables/orielModals";
import type { SelectionPayload } from "@/composables/orielSelection";
import { withPageQuery } from "@/lib/bulkActions";
import { getJson } from "@/lib/nonVisit";
import type { OrielNode } from "@/protocol";
import OrielForm from "./OrielForm.vue";
import OrielNodeRenderer from "./OrielNodeRenderer";

/**
 * A prefill payload's values are ordinary JSON, and `unknown` is the honest type
 * for them (ADR-0065 D1). It was `string | number | boolean`, which was already
 * untrue of the FETCHED mode: a form holding a repeater has always had nested
 * rows come back from its prefill url, and the cast below simply asserted
 * otherwise. The literal mode carries the same shapes, so both widen together.
 */
type PrefillData = Record<string, unknown>;

const props = defineProps<{
    node: OrielNode;
    prefillUrl?: string;
    // A bulk form modal (ADR-0026): the selection payload getter merged into the
    // submit body, and the live count for the :count token in the description.
    selection?: () => SelectionPayload;
    count?: number;
    // ADR-0040 T2: run on the submit's success branch, before the close
    // decision, so deselectRecordsAfterCompletion() works under keepOpen too.
    completed?: () => void;
    // Extra body fields the opener needs on this submit (ADR-0046: the
    // create-option correlation token), merged through the same transform seam
    // the selection uses.
    submitExtras?: Record<string, unknown>;
    chrome: { close: string; loading: string; fetchError: string; fetchRetry: string };
    // Set on the stack entry by a server close effect (ADR-0018 unified close amendment); when it
    // flips true this modal runs the same animated close as a user dismissal.
    closing?: boolean;
    // The region the action was opened from (ADR-0102), named on this modal's
    // re-evaluation so the server builds that scope alone.
    region?: string;
}>();

const emit = defineEmits<{ close: []; closeAll: [] }>();

const modal = computed(() => (props.node.props?.modal ?? {}) as OrielActionModal);
// The chrome heading defaults to the action's button label, mirroring Filament.
const heading = computed(() => modal.value.heading ?? (props.node.props?.label as string | undefined) ?? "");
// The :count token is interpolated client side against the live selection for a
// bulk form modal (ADR-0026 D1); a non-bulk modal carries no count and the text
// passes through unchanged.
const description = computed(() => {
    const text = modal.value.description;

    if (text === undefined || props.count === undefined) {
        return text;
    }

    return text.replaceAll(":count", String(props.count));
});
// ADR-0102. The page's re-evaluation endpoint, on an action whose modal schema
// reads state, and the latest answer to this modal's own round trip. The answer
// replaces the FIELDS only: the node's props stay the ones this modal opened
// with, because a row action's url was filled with its row's key on the way in
// and the page answers with the table's template, `{key}` and all.
const reactive = computed(() => (typeof props.node.props?.reactive === "string" ? props.node.props.reactive : undefined));
const reactiveAction = computed(() => (reactive.value !== undefined ? props.node.key : undefined));
const answeredFields = ref<OrielNode[] | undefined>(undefined);
const answeredWrites = ref<string[] | undefined>(undefined);

function onReevaluated(answer: OrielNode | null): void {
    // An answer for another action, or none at all (the page found no visible
    // action carrying this key), leaves the modal as it was.
    if (answer === null || answer.key !== props.node.key) {
        return;
    }

    answeredFields.value = answer.children ?? [];
    answeredWrites.value = Array.isArray(answer.props?.reactiveWrites) ? (answer.props.reactiveWrites as string[]) : undefined;
}

// A reset for the next entry returns the form to the values it opened with, so
// the schema returns to the one it opened with too; the form re-evaluates after
// the reset where those values need it (found by the refuter, which saw the
// previous entry's revealed field survive a "create another").
function onReset(): void {
    answeredFields.value = undefined;
    answeredWrites.value = undefined;
}

const fields = computed<OrielNode[]>(() => answeredFields.value ?? props.node.children ?? []);
const submitUrl = computed(() => {
    const action = props.node.props?.action as string | undefined;

    // A bulk form (ADR-0026) rides the current query string so the server can
    // re-resolve the selection against the state the reader is looking at, in
    // BOTH modes, mirroring fireOrielBulkAction. MERGED, never spliced: an
    // endpoint that already carries a parameter used to gain a second "?" in the
    // middle of a value here too. See withPageQuery for what that cost.
    if (action === undefined || props.selection === undefined || typeof window === "undefined") {
        return action;
    }

    return withPageQuery(action);
});
const method = computed(() => (props.node.props?.method as string | undefined) ?? "post");
const submitLabel = computed(() => modal.value.submitLabel);
// A form modal closes on a successful submit by default; keepOpen holds it open
// for a create-another flow (ADR-0018 amendment A1/A3).
const keepOpen = computed(() => modal.value.keepOpen === true);
// ADR-0093. The word for a SECOND submit that keeps this modal open for the
// next entry. Only the create-option modal of a multiple() select carries it,
// and this is the whole of what crosses the modal boundary for that feature:
// the decision itself is local to OrielForm, because the button and the success
// handler that reads it are in the same component.
const createAnotherLabel = computed(() => (typeof modal.value.createAnotherLabel === "string" ? modal.value.createAnotherLabel : undefined));

// ADR-0040 M1. The three presentation and lifecycle flags. Both dismissal keys
// are absent unless the author opted out, so `!== false` is the dismissable
// default rather than a truthiness accident.
const slideOver = computed(() => modal.value.slideOver === true);

/*
 * v5's `modalClickThrough()`. Every behaviour it turns off is reached by ONE
 * prop here, because reka gates all five on the root's own `modal` flag: the
 * overlay element is `v-if="rootContext?.modal.value"` (DialogOverlay.vue:27),
 * the body scroll lock lives inside that overlay (DialogOverlayImpl.vue:19-20),
 * and DialogContent branches to DialogContentNonModal, which sets
 * `:trap-focus="false"` (:40) and drops the `useHideOthers()` its modal sibling
 * calls (DialogContentModal.vue:20). So no vendored file is touched.
 *
 * Two departures from v5, both deliberate. reka never writes `aria-modal` at
 * all, where v5 writes `aria-modal="false"`; an absent attribute and an
 * explicit false say the same thing to assistive tech, and adding one would
 * mean editing a vendored file to contradict nothing. And focus restore on
 * close is suppressed here rather than by a root flag, because reka restores it
 * from FocusScope regardless of trapping and only a prevented
 * `closeAutoFocus` stops it (FocusScope.vue:226-227).
 */
const clickThrough = computed(() => modal.value.clickThrough === true);

// Click-through and dismiss-on-backdrop are incompatible: the backdrop is the
// page the reader is being handed. v5 disables the second silently when the
// first is on (index.blade.php:87-92) and so does this.
const closeByClickingAway = computed(() => modal.value.closeByClickingAway !== false && !clickThrough.value);
const closeByEscaping = computed(() => modal.value.closeByEscaping !== false);
const cancelParentActions = computed(() => modal.value.cancelParentActions === true);

// ADR-0082's chrome tail. Each reads its non-default explicitly, so a modal
// that declared nothing keeps the behaviour it had before this record.
const stickyHeader = computed(() => modal.value.stickyHeader === true);
const stickyFooter = computed(() => modal.value.stickyFooter === true);
const hasCloseButton = computed(() => modal.value.closeButton !== false);
const autofocus = computed(() => modal.value.autofocus !== false);
const hasSubmitAction = computed(() => modal.value.submitAction !== false);
const cancelParentActionsOnClose = computed(() => modal.value.cancelParentActionsOnClose === true);

// ADR-0085. RAW per ADR-0083 D1, v-bound LAST below so the author's key wins
// a name collision against this component's own bindings (showCloseButton,
// class, the click-through marker); see fields/OrielFieldFrame.vue for the
// full reasoning behind that rule. Two separate bags, kept apart on purpose:
// windowAttributes lands on the card via the vendored DialogContent/
// SheetContent's own `$attrs` forwarding, and overlayAttributes is a
// dedicated prop those same wrappers forward onto their `DialogOverlay`/
// `SheetOverlay` (the "oriel edit (ADR-0085)" marks in those two files).
// clickThrough removes the overlay element entirely (reka gates it on the
// dialog root's `modal` flag), so overlayAttributes lands on nothing there,
// which is deliberate parity with v5 rather than a gap.
const windowAttributes = computed(() => modal.value.windowAttributes);
const overlayAttributes = computed(() => modal.value.overlayAttributes);

// ADR-0040 M2: arbitrary schema above and below the form, in v5's own order,
// and the extra footer actions beside the form's submit (M3).
const modalContent = computed<OrielNode[]>(() => props.node.slots?.["modal-content"] ?? []);
const modalContentFooter = computed<OrielNode[]>(() => props.node.slots?.["modal-content-footer"] ?? []);
const footerActions = computed<OrielNode[]>(() => props.node.slots?.["modal-footer-actions"] ?? []);

// A modal with no fields is a read-only body (ADR-0040 M2): there is nothing to
// submit, so it renders its content and the close control alone.
const hasForm = computed(() => fields.value.length > 0);

// The Filament width tokens map to the dialog's max-width; tailwind-merge lets
// this override the vendored default. Absent width falls back to a roomy modal.
const WIDTHS: Record<string, string> = {
    xs: "sm:max-w-xs",
    sm: "sm:max-w-sm",
    md: "sm:max-w-md",
    lg: "sm:max-w-lg",
    xl: "sm:max-w-xl",
    "2xl": "sm:max-w-2xl",
    "3xl": "sm:max-w-3xl",
    "4xl": "sm:max-w-4xl",
    "5xl": "sm:max-w-5xl",
    "6xl": "sm:max-w-6xl",
    "7xl": "sm:max-w-7xl",
    screen: "sm:max-w-[calc(100vw-2rem)]",
};
// The vendored SheetContent pins its width behind a data-[side] variant, so a
// plain sm:max-w-* from WIDTHS never wins the tailwind-merge. These are the same
// tokens written at that variant's specificity, spelled as literals because the
// host's Tailwind scan reads the built dist and cannot follow a constructed
// class name (ADR-0010).
const SHEET_WIDTHS: Record<string, string> = {
    xs: "data-[side=right]:sm:max-w-xs",
    sm: "data-[side=right]:sm:max-w-sm",
    md: "data-[side=right]:sm:max-w-md",
    lg: "data-[side=right]:sm:max-w-lg",
    xl: "data-[side=right]:sm:max-w-xl",
    "2xl": "data-[side=right]:sm:max-w-2xl",
    "3xl": "data-[side=right]:sm:max-w-3xl",
    "4xl": "data-[side=right]:sm:max-w-4xl",
    "5xl": "data-[side=right]:sm:max-w-5xl",
    "6xl": "data-[side=right]:sm:max-w-6xl",
    "7xl": "data-[side=right]:sm:max-w-7xl",
    screen: "data-[side=right]:sm:max-w-[calc(100vw-2rem)]",
};

const widthClass = computed(() => {
    if (slideOver.value) {
        return (modal.value.width ? SHEET_WIDTHS[modal.value.width] : undefined) ?? "data-[side=right]:sm:max-w-md";
    }

    return (modal.value.width ? WIDTHS[modal.value.width] : undefined) ?? "sm:max-w-lg";
});

// The synthesized form node the fields hang off, so OrielForm walks them for
// their registry defaults exactly as it does for a page form.
const formNode = computed<OrielNode>(() => ({ type: "form", children: fields.value }));

type Status = "loading" | "ready" | "error";
const status = ref<Status>(props.prefillUrl ? "loading" : "ready");
// Literal data (ADR-0065 D1) rides the node itself, so it is read here rather
// than threaded through open(): unlike a url, which a bulk modal rewrites with
// the selection envelope before opening, the data needs nothing from the caller.
// It seeds the ref outright, so the modal opens in the ready state with no fetch,
// no spinner, and no failure branch to reach. The two modes cannot both be
// present: one wire key holds one value.
const prefill = ref<PrefillData>(resolvePrefillData(props.node) ?? {});
const errors = orielErrorMessages();

// The read-only prefill fetch (ADR-0018 D3): one of the project's three
// non-visit calls. Only field values are fetched; the structure is already the
// inline schema, and every mutation stays an Inertia visit through OrielForm.
//
// Every failure used to land in one silent catch that showed "This form could
// not be loaded", so an expired session read as a broken endpoint and the reader
// retried forever (ADR-0035 Part B). The fetch-error state is still the right
// thing to show, because the form genuinely has no values, but an expired
// session or a throttle now ALSO says which it was.
function load(): void {
    if (props.prefillUrl === undefined) {
        status.value = "ready";

        return;
    }

    status.value = "loading";

    void getJson(props.prefillUrl).then((result) => {
        if (result.ok) {
            prefill.value = typeof result.data === "object" && result.data !== null ? (result.data as PrefillData) : {};
            status.value = "ready";

            return;
        }

        status.value = "error";

        const message = messageFor(result.failure, errors);

        if (message !== undefined) {
            toast.error(message);
        }
    });
}

const formArea = ref<HTMLElement | null>(null);

function focusFirstField(): void {
    nextTick(() => {
        formArea.value?.querySelector<HTMLElement>("input, textarea, select, [role=\"combobox\"]")?.focus();
    });
}

// Focus the first field once the form renders, the natural place to start an
// edit. immediate covers a modal that opens already in the ready state (a
// chained modal with no prefill), which a change-only watch never focused; a
// prefetching modal focuses on the loading to ready transition instead.
watch(
    status,
    (next) => {
        // ADR-0082: modalAutofocus(false) leaves focus where the reader put it.
        // The dialog still TRAPS focus, so a tab reaches the modal; what is
        // given up is being moved there, which is the author's call to make.
        if (next === "ready" && autofocus.value) {
            focusFirstField();
        }
    },
    { immediate: true },
);

const open = ref(true);
// Mirrors the enclosed form's in-flight state, written by OrielForm through the
// provided context; read here to block a dismiss mid-submit (ADR-0018 A5).
const processing = ref(false);

// A successful submit closes this modal from its own context (ADR-0018 amendment
// A1), scoped to this instance so the close is deterministic even when the same
// response flashes an openModal for the next step. Escape, an outside click, the
// close button, and a server close effect all drive this one path; none fires an
// effect, since a discarded modal has no server consequence.
//
// The close is animated (ADR-0018 unified close amendment): open goes false to play the vendored
// DialogContent exit transition, and only once it has run does the modal emit
// close for the host to remove it from the stack. A guard keeps a repeat close
// (a click plus a flashed close-modal for the same modal) idempotent, and the
// pending timer is cleared if the modal unmounts for another reason first.
const CLOSE_TRANSITION_MS = 150;

let closeTimer: ReturnType<typeof setTimeout> | undefined;
let closeScheduled = false;

function requestClose(): void {
    if (closeScheduled) {
        return;
    }

    closeScheduled = true;
    open.value = false;

    // ADR-0082: cancelParentActionsOnClose() closes the ancestors on a DISMISSAL,
    // where the shipped cancelParentActions() closes them on a success. The two
    // are a real pair rather than synonyms: a reader who escapes out of a nested
    // confirmation usually wants the chain that produced it gone as well.
    if (cancelParentActionsOnClose.value) {
        emit("closeAll");

        return;
    }

    closeTimer = setTimeout(() => emit("close"), CLOSE_TRANSITION_MS);
}

onBeforeUnmount(() => clearTimeout(closeTimer));

function onOpenChange(next: boolean): void {
    // A close attempt while a submit is on the wire is ignored: dismissing then
    // would drop a modal whose validation may still fail and need to show its
    // errors (ADR-0018 amendment A5). This is the backstop for the close button;
    // Escape and outside clicks are prevented at their reka events below.
    if (!next && !processing.value) {
        requestClose();
    }
}

// A successful submit closes the whole stack rather than this modal alone when
// the action declared cancelParentActions() (ADR-0040 M1). Reported by OrielForm
// before the close decision, so it also runs under keepOpen.
function onSucceeded(): void {
    props.completed?.();

    if (cancelParentActions.value) {
        emit("closeAll");
    }
}

// reka's escape and interact-outside events are preventable. Two reasons block
// them: a submit on the wire (ADR-0018 amendment A5), and an author who turned
// that dismissal off (ADR-0040 M1). One guard per event, so the flags stay
// independent of each other.
function guardEscape(event: Event): void {
    if (processing.value || !closeByEscaping.value) {
        event.preventDefault();
    }
}

function guardClickAway(event: Event): void {
    if (processing.value || !closeByClickingAway.value) {
        event.preventDefault();
    }
}

// v5's `shouldRestoreFocus: false` under click-through (index.blade.php:137).
// A reader who has been working on the page behind the modal should not have
// focus yanked back to the trigger when it closes.
function guardCloseAutoFocus(event: Event): void {
    if (clickThrough.value) {
        event.preventDefault();
    }
}

provide(orielModalKey, { keepOpen: keepOpen.value, processing, close: requestClose, succeeded: onSucceeded });

// A server close effect marks this stack entry closing; run the same animated
// close as a user dismissal rather than an instant unmount (ADR-0018 unified close amendment).
watch(
    () => props.closing,
    (closing) => {
        if (closing === true) {
            requestClose();
        }
    },
);

onMounted(load);
</script>

<template>
    <!--
      One modal, two presentations (ADR-0040 M1). A slide-over is the vendored
      `sheet` and a modal is the vendored `dialog`; both wrap the same reka
      DialogRoot, so the focus trap, the dismissal guards, the exit transition,
      and the close timing below are shared rather than forked. Swapping the
      components rather than duplicating the body is what keeps them shared.
    -->
    <component :is="slideOver ? Sheet : Dialog" :open="open" :modal="!clickThrough" @update:open="onOpenChange">
        <component
            :is="slideOver ? SheetContent : DialogContent"
            :show-close-button="false"
            :class="[widthClass, 'shadow-lg', slideOver ? 'overflow-y-auto p-6' : '']"
            :data-oriel-click-through="clickThrough ? '' : undefined"
            :overlay-attributes="overlayAttributes"
            v-bind="windowAttributes"
            @escape-key-down="guardEscape"
            @interact-outside="guardClickAway"
            @close-auto-focus="guardCloseAutoFocus"
        >
            <component
                :is="slideOver ? SheetHeader : DialogHeader"
                :class="[slideOver ? 'p-0' : '', stickyHeader ? 'bg-background sticky top-0 z-10' : '']"
                :data-oriel-sticky-header="stickyHeader ? '' : undefined"
            >
                <component :is="slideOver ? SheetTitle : DialogTitle">{{ heading }}</component>
                <component :is="slideOver ? SheetDescription : DialogDescription" v-if="description">{{ description }}</component>
                <component :is="slideOver ? SheetDescription : DialogDescription" v-else class="sr-only">{{ heading }}</component>
            </component>

            <div v-if="status === 'loading'" class="text-muted-foreground flex items-center justify-center gap-2 py-8 text-sm">
                <LoaderCircle class="size-4 animate-spin" />
                {{ chrome.loading }}
            </div>

            <div v-else-if="status === 'error'" class="flex flex-col items-start gap-3 py-6">
                <p class="text-destructive text-sm">{{ chrome.fetchError }}</p>
                <Button variant="outline" size="sm" @click="load">{{ chrome.fetchRetry }}</Button>
            </div>

            <template v-else>
                <!--
                  Content, form, then content footer, the order v5's own
                  action-modal blade renders them in (ADR-0040 M2). Each is an
                  ordinary node list through the registry, so a modal body is
                  whatever Oriel can already draw, with no escape hatch.
                -->
                <div v-if="modalContent.length > 0" class="flex flex-col gap-4" data-slot="modal-content">
                    <OrielNodeRenderer v-for="(contentNode, index) in modalContent" :key="contentNode.key ?? index" :node="contentNode" />
                </div>

                <div v-if="hasForm" ref="formArea">
                    <OrielForm
                        :node="formNode"
                        :action="submitUrl"
                        :method="method"
                        :prefill="prefill"
                        :selection="selection"
                        :submit-extras="submitExtras"
                        :submit-label="submitLabel"
                        :reset-on-success="keepOpen"
                        :create-another-label="createAnotherLabel"
                        :hide-submit-action="!hasSubmitAction"
                        :sticky-footer="stickyFooter"
                        :reactive="reactive"
                        :reactive-writes="answeredWrites"
                        :reactive-action="reactiveAction"
                        :reactive-region="region"
                        @reevaluated="onReevaluated"
                        @reset="onReset"
                    >
                        <OrielNodeRenderer v-for="(field, index) in fields" :key="field.key ?? index" :node="field" />

                        <!--
                          Extra footer actions sit after the form's own submit
                          and before the close control, which is v5's submit,
                          extras, cancel order (ADR-0040 M3).
                        -->
                        <template #footer>
                            <OrielNodeRenderer v-for="(actionNode, index) in footerActions" :key="actionNode.key ?? index" :node="actionNode" />
                        </template>
                    </OrielForm>
                </div>

                <div v-else-if="footerActions.length > 0" class="flex flex-wrap items-center gap-2" data-slot="modal-footer-actions">
                    <OrielNodeRenderer v-for="(actionNode, index) in footerActions" :key="actionNode.key ?? index" :node="actionNode" />
                </div>

                <div v-if="modalContentFooter.length > 0" class="flex flex-col gap-4" data-slot="modal-content-footer">
                    <OrielNodeRenderer v-for="(footerNode, index) in modalContentFooter" :key="footerNode.key ?? index" :node="footerNode" />
                </div>
            </template>

            <component :is="slideOver ? SheetClose : DialogClose" v-if="hasCloseButton" as-child>
                <Button variant="ghost" size="icon-sm" class="absolute top-2 right-2" :aria-label="chrome.close">
                    <X class="size-4" />
                </Button>
            </component>
        </component>
    </component>
</template>
