<script lang="ts">
// One open modal on the host stack, an internal child of OrielModalHost, never registered or
// exported. inheritAttrs is off so nothing leaks onto the dialog.
export default { inheritAttrs: false };
</script>

<script setup lang="ts">
import { lazyLoadsSettled, lazyState, type OrielLazyState } from "@/lib/lazyComponent";
import { focusQuietly } from "@/lib/quietFocus";
import { computed, markRaw, nextTick, onBeforeUnmount, onMounted, provide, ref, watch } from "vue";
import { LoaderCircle, X } from "@lucide/vue";
import { toast } from "vue-sonner";
import { Button } from "@/components/ui/button";
import OrielModalIcon from "@/components/OrielModalIcon.vue";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useInlineSides } from "@/composables/orielDirection";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import type { OrielActionModal } from "@/composables/orielAction";
import { messageFor, orielErrorMessages } from "@/composables/orielErrors";
import { orielModalKey, resolvePrefillData } from "@/composables/orielModals";
import type { OrielParentForm } from "@/composables/orielModals";
import { orielParentKey, registerOpenLink } from "@/composables/orielParents";
import type { OrielParentLink } from "@/composables/orielParents";
import type { SelectionPayload } from "@/composables/orielSelection";
import { withPageQuery } from "@/lib/bulkActions";
import { DIALOG_SCROLL, modalWidthClass } from "@/lib/modalWidth";
import { modalIdentityOf } from "@/lib/reactiveRequest";
import { substituteOuterRows, substituteRowActionKey, type RowActionNode } from "@/lib/rowActions";
import { getJson, type NonVisitFailure } from "@/lib/nonVisit";
import type { OrielNode } from "@/protocol";
import { OrielForm } from "@/registry";
import OrielNodeRenderer, { drawUnloaded } from "./OrielNodeRenderer";

/**
 * A prefill payload's values are ordinary JSON, so `unknown` is the honest type: a form holding a
 * repeater gets nested rows back from its prefill url, and the literal mode carries the same
 * shapes.
 */
type PrefillData = Record<string, unknown>;

const { end } = useInlineSides();

const props = defineProps<{
    node: OrielNode;
    prefillUrl?: string;
    // A bulk form modal: the selection getter merged into the submit body, and the live count for
    // the :count token in the description.
    selection?: () => SelectionPayload;
    count?: number;
    // Runs on the submit's success branch before the close decision, so
    // deselectRecordsAfterCompletion() works under keepOpen too.
    completed?: () => void;
    // Extra body fields the opener needs (the create-option correlation token), merged through the
    // transform seam the selection uses.
    submitExtras?: Record<string, unknown>;
    chrome: { close: string; loading: string; fetchError: string; fetchRetry: string; cancel?: string };
    // Set by a server close effect; when it flips true this modal runs the same animated close as
    // a user dismissal.
    closing?: boolean;
    // The region the action was opened from, named on this modal's re-evaluation so the server
    // builds that scope alone.
    region?: string;
    // The modal the opener was drawn inside.
    parent?: OrielParentLink;
    // The mount pass's answer this modal opens drawn from.
    mounted?: OrielNode;
    // The control that opened this modal, which focus returns to on close.
    opener?: HTMLElement;
}>();

const emit = defineEmits<{ close: []; closeAll: [] }>();

const modal = computed(() => (props.node.props?.modal ?? {}) as OrielActionModal);
// The heading defaults to the action's button label, as in v5.
const heading = computed(() => modal.value.heading ?? (props.node.props?.label as string | undefined) ?? "");
// The :count token is interpolated client side against the live selection for a bulk form modal;
// any other modal passes the text through.
const description = computed(() => {
    const text = modal.value.description;

    if (text === undefined || props.count === undefined) {
        return text;
    }

    return text.replaceAll(":count", String(props.count));
});
// The page's re-evaluation endpoint, on an action whose modal schema reads state, and the latest
// answer to this modal's round trip. The answer replaces the fields only: the node's props stay
// those this modal opened with, because a row action's url was filled with its row's key and the
// page answers with the table's template, `{key}` and all.
const reactive = computed(() => (typeof props.node.props?.reactive === "string" ? props.node.props.reactive : undefined));
// Core names a table's action apart where a page action shares its key, v5's table context.
const identity = computed(() => modalIdentityOf(props.node));
const reactiveAction = computed(() => (reactive.value !== undefined ? identity.value.action : undefined));
const answeredFields = ref<OrielNode[] | undefined>(undefined);
const answeredWrites = ref<string[] | undefined>(undefined);
// A row's record modal is withheld whole, so its content and footer actions arrive with its fields.
const answeredSlots = ref<OrielNode["slots"]>(undefined);
// A row's modal whose fields read its record opens with none: its first round trip names the
// row and is answered with the fields drawn against that record. A content modal naming its row
// on its mount pass says it has no form, since a record and no fields is also a withheld form's
// shape and nothing the client holds tells the two apart.
const record = computed(() => identity.value.record);
const withheldForm = computed(() => record.value !== undefined && props.node.props?.formless !== true);
// Every row on the path to the action's table inside row modals, which its answer's calls name.
const outerRows = computed(() => identity.value.outerRecords);
const awaitingRecord = computed(() => withheldForm.value && answeredFields.value === undefined);
// Declared before the first answer is read, which may close the modal.
let closeTimer: ReturnType<typeof setTimeout> | undefined;
let closeScheduled = false;

function onReevaluated(answer: OrielNode | null): void {
    // An answer for another action, or none (no visible action carries this key), leaves the modal
    // as it was. One still waiting for its row's fields has nothing to show instead and none will
    // come: the page no longer offers the action for this row, as v5's mountAction unmounts an
    // action it cannot resolve. A failed round trip never reaches this, so a retry is no answer.
    if (answer === null || answer.key !== props.node.key) {
        if (awaitingRecord.value) {
            closeSelf();
        }

        return;
    }

    // A row's modal is answered with the table's template, placeholder and all.
    const named = record.value === undefined ? substituteOuterRows(answer, outerRows.value) : (substituteRowActionKey({ ...answer, props: {} } as RowActionNode, record.value, undefined, undefined, outerRows.value) as OrielNode);

    answeredFields.value = named.children ?? [];
    answeredWrites.value = Array.isArray(answer.props?.reactiveWrites) ? (answer.props.reactiveWrites as string[]) : undefined;

    if (record.value !== undefined) {
        answeredSlots.value = named.slots;
    }
}

// A reset for the next entry returns the form to its opening values, so the schema returns to its
// opening shape too; the form re-evaluates after the reset where those values need it.
function onReset(): void {
    answeredFields.value = undefined;
    answeredWrites.value = undefined;
    answeredSlots.value = undefined;
}

// A modal opened on its mount pass's answer starts from it, as from any answer.
if (props.mounted !== undefined) {
    onReevaluated(props.mounted);
}

const fields = computed<OrielNode[]>(() => answeredFields.value ?? props.node.children ?? []);
const submitUrl = computed(() => {
    const action = props.node.props?.action as string | undefined;

    // A bulk form rides the current query string so the server re-resolves the selection against
    // what the reader sees, in both modes, as fireOrielBulkAction does; an export does, to export
    // the rows as searched, filtered and sorted. Merged, never spliced, so an endpoint that
    // already carries a parameter does not gain a second "?" (see withPageQuery).
    const carriesTableState = props.selection !== undefined || props.node.props?.carriesTableState === true;

    if (action === undefined || !carriesTableState || typeof window === "undefined") {
        return action;
    }

    return withPageQuery(action);
});
const method = computed(() => (props.node.props?.method as string | undefined) ?? "post");
// The action's sealed arguments ride its own submit. The opener's extras are handed on as the
// same object, since a create-option opener re-mints its token in it between submits.
const submitArguments = computed(() => (method.value !== "get" && typeof props.node.props?.arguments === "string" ? props.node.props.arguments : undefined));
const submitLabel = computed(() => modal.value.submitLabel);
// A form modal closes on a successful submit; keepOpen holds it for a create-another flow.
const keepOpen = computed(() => modal.value.keepOpen === true);
// The label for a second submit that keeps this modal open for the next entry, carried only by the
// create-option modal of a multiple() select. The decision itself is local to OrielForm, which
// holds the button and the success handler.
const createAnotherLabel = computed(() => (typeof modal.value.createAnotherLabel === "string" ? modal.value.createAnotherLabel : undefined));

// The presentation and dismissal flags. Both dismissal keys are absent unless the author opted
// out, so `!== false` is the dismissable default.
const slideOver = computed(() => modal.value.slideOver === true);

/*
 * Every behaviour click-through turns off is reached by one prop, because reka gates all of
 * them on the root's `modal` flag: the overlay element renders only when modal, the body scroll
 * lock lives inside the overlay, and DialogContent's non-modal branch disables the focus trap
 * and skips `useHideOthers()`. No vendored file is touched.
 *
 * Two deliberate departures from v5. reka never writes `aria-modal`, where v5 writes
 * `aria-modal="false"`; absent and false say the same thing to assistive tech. And focus
 * restore on close is suppressed through a prevented `closeAutoFocus`, since reka restores
 * focus from FocusScope regardless of trapping.
 */
const clickThrough = computed(() => modal.value.clickThrough === true);

// Click-through and dismiss-on-backdrop are incompatible: the backdrop is the page the reader is
// being handed. v5 silently disables the second under the first, and so does this.
const closeByClickingAway = computed(() => modal.value.closeByClickingAway !== false && !clickThrough.value);
const closeByEscaping = computed(() => modal.value.closeByEscaping !== false);
const cancelParentActions = computed(() => modal.value.cancelParentActions === true);

// Each flag reads its non-default explicitly, so a modal declaring none keeps the default
// behaviour.
const stickyHeader = computed(() => modal.value.stickyHeader === true);
const stickyFooter = computed(() => modal.value.stickyFooter === true);
const hasCloseButton = computed(() => modal.value.closeButton !== false);
const autofocus = computed(() => modal.value.autofocus !== false);
const hasSubmitAction = computed(() => modal.value.submitAction !== false);
// v5's worded Cancel, last in a form modal's footer. A wizard draws its own in its footer.
const ownsWizard = computed(() => fields.value.length === 1 && fields.value[0]?.type === "wizard");
const hasCancelAction = computed(() => modal.value.cancelAction !== false && !ownsWizard.value);
const cancelLabel = computed(() => modal.value.cancelLabel ?? props.chrome.cancel ?? "Cancel");
const cancelParentActionsOnClose = computed(() => modal.value.cancelParentActionsOnClose === true);

// Raw attribute bags, v-bound last below so the author's key wins a name
// collision against this component's own bindings (showCloseButton,
// class, the click-through marker); see fields/OrielFieldFrame.vue for the
// full reasoning behind that rule. Two separate bags, kept apart on purpose:
// windowAttributes lands on the card via the vendored DialogContent/
// SheetContent's own `$attrs` forwarding, and overlayAttributes is a
// dedicated prop those same wrappers forward onto their `DialogOverlay`/
// `SheetOverlay` (the "oriel edit" marks in those two files).
// clickThrough removes the overlay element entirely (reka gates it on the
// dialog root's `modal` flag), so overlayAttributes lands on nothing there,
// which is deliberate parity with v5 rather than a gap.
const windowAttributes = computed(() => modal.value.windowAttributes);
const overlayAttributes = computed(() => modal.value.overlayAttributes);

// Arbitrary schema above and below the form in v5's order, and the extra footer actions beside the
// form's submit.
const slotNodes = computed(() => answeredSlots.value ?? props.node.slots);
const modalContent = computed<OrielNode[]>(() => slotNodes.value?.["modal-content"] ?? []);
const modalContentFooter = computed<OrielNode[]>(() => slotNodes.value?.["modal-content-footer"] ?? []);
const footerActions = computed<OrielNode[]>(() => slotNodes.value?.["modal-footer-actions"] ?? []);

// A modal with no fields is a read-only body: nothing to submit, so it renders its content and the
// close control alone.
const hasForm = computed(() => fields.value.length > 0 || withheldForm.value);

const widthClass = computed(() => modalWidthClass(modal.value.width, slideOver.value));

// The synthesized form node the fields hang off, so OrielForm walks them for their registry
// defaults as for a page form.
const formNode = computed<OrielNode>(() => ({ type: "form", children: fields.value }));

// The form is a lazy registry entry, which drawn directly shows nothing until loaded: until then
// FormUnloaded draws what the node renderer draws for the form (notice or placeholder).
const formLazy = lazyState(OrielForm) as OrielLazyState;
const formLoaded = computed(() => formLazy.loaded.value !== undefined);
const FormUnloaded = () => drawUnloaded(formLazy, formNode.value);

type Status = "loading" | "ready" | "error";
const status = ref<Status>(props.prefillUrl ? "loading" : "ready");
// Literal data rides the node itself, so it is read here rather than threaded through open() (a
// url, by contrast, may be rewritten with the selection envelope before opening). It seeds the
// ref, so the modal opens ready with no fetch, spinner or failure branch. One wire key holds one
// value, so the two modes cannot both be present.
const prefill = ref<PrefillData>(resolvePrefillData(props.node) ?? {});
const errors = orielErrorMessages();

// A prefill is a keyed bag: a list, a scalar or null seeds nothing (the literal mode's rule, resolvePrefillData).
function prefillBag(data: unknown): PrefillData | undefined {
    return typeof data === "object" && data !== null && !Array.isArray(data) ? (data as PrefillData) : undefined;
}

// The read-only prefill fetch, one of the three non-visit calls. Only field values are fetched;
// the structure is already the inline schema, and every mutation stays an Inertia visit through
// OrielForm. A failure shows the fetch-error state, since the form has no values, and an expired
// session or a throttle also says which it was.
function load(): void {
    if (props.prefillUrl === undefined) {
        status.value = "ready";

        return;
    }

    status.value = "loading";

    void getJson(props.prefillUrl).then((result) => {
        if (result.ok) {
            prefill.value = prefillBag(result.data) ?? {};
            status.value = "ready";

            return;
        }

        refuse(result.failure);
    });
}

// What a failed load says, whichever call failed (the prefill fetch, or the round trip a row's
// modal awaits its fields on).
function refuse(failure: NonVisitFailure): void {
    const message = messageFor(failure, errors);

    if (message !== undefined) {
        toast.error(message);
    }

    // A refusal, or a record that is gone (404), is the answer, not a failed load: a retry
    // would be told the same, and v5 opens nothing for an action it cannot resolve. Any other
    // failure keeps the retry panel, whose retry remounts the form and so asks again.
    if (failure.kind === "forbidden" || failure.status === 404) {
        closeSelf();

        return;
    }

    status.value = "error";
}

const formArea = ref<HTMLElement | null>(null);

// An on demand field still in flight draws its placeholder, which counts as the first field, so
// focus waits for it rather than landing on the field after it.
const FIELD_CONTROL = "input, textarea, select, [role=\"combobox\"], [data-oriel-lazy]";

// A field asking for autofocus() first, as v5's x-trap focuses `[autofocus]` (alpinejs focus plugin).
const firstField = (): HTMLElement | null | undefined =>
    formArea.value?.querySelector("[data-oriel-autofocus]")?.querySelector<HTMLElement>(FIELD_CONTROL) ??
    formArea.value?.querySelector<HTMLElement>(FIELD_CONTROL);

const isPending = (field: HTMLElement) => field.matches("[data-oriel-lazy]");

// Quietly, as v5 focuses a modal's first field and opens nothing: a searchable select would
// otherwise open its list over the fields below it.
function focusFirstField(): void {
    void nextTick(async () => {
        let field = firstField();

        let focusMoved = () => false;

        if (field && isPending(field)) {
            // A reader who moved focus while the field was loading keeps it there.
            const before = document.activeElement;
            focusMoved = () => document.activeElement !== before;

            await lazyLoadsSettled();
            await nextTick();
            field = firstField();
        }

        if (field && !isPending(field) && !focusMoved()) {
            focusQuietly(field);
        }
    });
}

// reka focuses the first tabbable on open, before the field focus above, so it takes that focus
// over when there is a field to focus.
function onOpenAutoFocus(event: Event): void {
    const field = firstField();

    if (autofocus.value && field) {
        event.preventDefault();

        if (isPending(field)) {
            focusFirstField();
        } else {
            focusQuietly(field);
        }
    }
}

// Focus the first field once the form renders. immediate covers a modal that opens ready (a
// chained modal with no prefill); a prefetching modal focuses on the loading-to-ready transition,
// and a row's modal when its fields arrive.
watch(
    () => status.value === "ready" && !awaitingRecord.value,
    (drawn) => {
        // modalAutofocus(false) leaves focus where the reader put it. The dialog still traps
        // focus, so a tab reaches the modal.
        if (drawn && autofocus.value) {
            focusFirstField();
        }
    },
    { immediate: true },
);

const open = ref(true);
// Mirrors the enclosed form's in-flight state, written by OrielForm through the provided context,
// to block a dismiss mid-submit.
const processing = ref(false);

// A successful submit closes this modal from its own context, scoped to this instance so the close
// is deterministic even when the same response flashes an openModal for the next step. Escape, an
// outside click, the close button and a server close effect all drive this one path; none fires an
// effect, since a discarded modal has no server consequence.
//
// The close is animated: open goes false to play the vendored exit transition, and only then does
// the modal emit close for the host to remove it. A guard keeps a repeat close idempotent, and the
// timer is cleared if the modal unmounts first.
const CLOSE_TRANSITION_MS = 150;

function requestClose(): void {
    if (closeScheduled) {
        return;
    }

    // cancelParentActionsOnClose() closes the ancestors on a dismissal, where
    // cancelParentActions() closes them on success: a reader escaping a nested confirmation
    // usually wants the whole chain gone.
    if (cancelParentActionsOnClose.value) {
        closeScheduled = true;
        open.value = false;
        emit("closeAll");

        return;
    }

    closeSelf();
}

// Leaves the stack through the exit transition, without the ancestors cancelParentActionsOnClose
// would take with it: a dismissal is the reader's choice, a refused load is not.
function closeSelf(): void {
    if (closeScheduled) {
        return;
    }

    closeScheduled = true;
    open.value = false;
    closeTimer = setTimeout(() => emit("close"), CLOSE_TRANSITION_MS);
}

onBeforeUnmount(() => clearTimeout(closeTimer));

function onOpenChange(next: boolean): void {
    // A close attempt while a submit is on the wire is ignored, since that submit may still fail
    // and need to show its errors. This backstops the close button; Escape and outside clicks are
    // prevented at their reka events below.
    if (!next && !processing.value) {
        requestClose();
    }
}

// A successful submit closes the whole stack when the action declared cancelParentActions().
// OrielForm reports it before the close decision, so it runs under keepOpen too.
function onSucceeded(): void {
    props.completed?.();

    if (cancelParentActions.value) {
        emit("closeAll");
    }
}

// reka's escape and interact-outside events are preventable, and two reasons block them: a submit
// on the wire, and an author who turned that dismissal off. One guard per event keeps the flags
// independent.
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

// v5's `shouldRestoreFocus: false` under click-through: a reader who has been working on the page
// behind the modal should not have focus yanked back to the trigger.
function guardCloseAutoFocus(event: Event): void {
    if (clickThrough.value) {
        event.preventDefault();

        return;
    }

    // Before reka's own return, which skips an event already prevented.
    if (props.opener?.isConnected === true) {
        event.preventDefault();
        props.opener.focus();
    }
}

// This modal as a parent: an action drawn inside it reads the form's values through this link,
// and a modal it opens points back at it.
let lentForm: OrielParentForm | undefined;
// Raw: the stack is deep reactive, and a proxied link would not be the one the fill effect finds.
const link: OrielParentLink = markRaw({
    key: props.node.key,
    state: () => lentForm?.state() ?? {},
    setErrors: (errors) => lentForm?.setErrors(errors),
    clearErrors: () => lentForm?.clearErrors(),
    fill: (values) => lentForm?.fill(values),
    isOpen: () => open.value && props.closing !== true,
    parent: props.parent,
    region: props.region,
    arguments: typeof props.node.props?.arguments === "string" ? props.node.props.arguments : undefined,
});

provide(orielParentKey, link);
onBeforeUnmount(registerOpenLink(link));

// A modal reading its parents re-evaluates as it opens, carrying the chain.
const readsParent = computed(() => props.node.props?.readsParent === true);

provide(orielModalKey, {
    keepOpen: keepOpen.value,
    processing,
    close: requestClose,
    succeeded: onSucceeded,
    lend: (form) => {
        lentForm = form;
    },
});

// A server close effect marks this entry closing; run the same animated close as a user dismissal
// rather than an instant unmount.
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
      One modal, two presentations: a slide-over is the vendored `sheet` and a modal the vendored
      `dialog`, both wrapping the same reka DialogRoot, so the focus trap, dismissal guards, exit
      transition and close timing are shared.
    -->
    <component :is="slideOver ? Sheet : Dialog" :open="open" :modal="!clickThrough" @update:open="onOpenChange">
        <component
            :is="slideOver ? SheetContent : DialogContent"
            :show-close-button="false"
            :class="[widthClass, 'shadow-lg', slideOver ? 'overflow-y-auto p-6' : DIALOG_SCROLL]"
            :data-oriel-click-through="clickThrough ? '' : undefined"
            :overlay-attributes="overlayAttributes"
            v-bind="slideOver ? { side: end, ...windowAttributes } : windowAttributes"
            @escape-key-down="guardEscape"
            @interact-outside="guardClickAway"
            @open-auto-focus="onOpenAutoFocus"
            @close-auto-focus="guardCloseAutoFocus"
        >
            <component
                :is="slideOver ? SheetHeader : DialogHeader"
                :class="[slideOver ? 'p-0' : '', stickyHeader ? 'bg-background sticky top-0 z-10' : '']"
                :data-oriel-sticky-header="stickyHeader ? '' : undefined"
            >
                <OrielModalIcon v-if="modal.icon" :icon="modal.icon" :color="modal.iconColor ?? (props.node.props?.color as string | undefined)" />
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
                  Content, form, then content footer, v5's order. Each is an ordinary node list
                  through the registry, so a modal body is whatever Oriel can already draw.
                -->
                <div v-if="modalContent.length > 0" class="flex flex-col gap-4" data-slot="modal-content">
                    <OrielNodeRenderer v-for="(contentNode, index) in modalContent" :key="contentNode.key ?? index" :node="contentNode" />
                </div>

                <div v-if="awaitingRecord" class="text-muted-foreground flex items-center justify-center gap-2 py-8 text-sm">
                    <LoaderCircle class="size-4 animate-spin" />
                    {{ chrome.loading }}
                </div>

                <div v-if="hasForm" v-show="!awaitingRecord" ref="formArea">
                    <FormUnloaded v-if="!formLoaded" />
                    <OrielForm
                        v-else
                        :node="formNode"
                        :action="submitUrl"
                        :method="method"
                        :prefill="prefill"
                        :selection="selection"
                        :submit-extras="submitExtras"
                        :submit-arguments="submitArguments"
                        :submit-label="submitLabel"
                        :reset-on-success="keepOpen"
                        :create-another-label="createAnotherLabel"
                        :hide-submit-action="!hasSubmitAction || awaitingRecord"
                        :sticky-footer="stickyFooter"
                        :reactive="reactive"
                        :reactive-writes="answeredWrites"
                        :reactive-action="reactiveAction"
                        :reactive-region="region"
                        :reactive-record="record"
                        :reactive-outer-records="outerRows"
                        :parents="parent"
                        :reads-parent="readsParent"
                        :mounted="mounted !== undefined"
                        :awaiting-record="awaitingRecord"
                        @reevaluated="onReevaluated"
                        @reevaluate-failed="refuse"
                        @reset="onReset"
                    >
                        <OrielNodeRenderer v-for="(field, index) in fields" :key="field.key ?? index" :node="field" />

                        <!--
                          Extra footer actions sit after the form's submit and before the close
                          control, v5's submit, extras, cancel order.
                        -->
                        <template #footer>
                            <OrielNodeRenderer v-for="(actionNode, index) in footerActions" :key="actionNode.key ?? index" :node="actionNode" />
                            <Button v-if="hasCancelAction" type="button" variant="outline" class="w-fit" data-slot="modal-cancel" @click="onOpenChange(false)">
                                {{ cancelLabel }}
                            </Button>
                        </template>
                    </OrielForm>
                </div>

                <!-- A read only body still closes from its footer, as v5's ViewAction does with Close. -->
                <div v-else-if="footerActions.length > 0 || hasCancelAction" class="flex flex-wrap items-center gap-2" data-slot="modal-footer-actions">
                    <OrielNodeRenderer v-for="(actionNode, index) in footerActions" :key="actionNode.key ?? index" :node="actionNode" />
                    <Button v-if="hasCancelAction" type="button" variant="outline" class="w-fit" data-slot="modal-cancel" @click="onOpenChange(false)">
                        {{ cancelLabel }}
                    </Button>
                </div>

                <div v-if="modalContentFooter.length > 0" class="flex flex-col gap-4" data-slot="modal-content-footer">
                    <OrielNodeRenderer v-for="(footerNode, index) in modalContentFooter" :key="footerNode.key ?? index" :node="footerNode" />
                </div>
            </template>

            <component :is="slideOver ? SheetClose : DialogClose" v-if="hasCloseButton" as-child>
                <Button variant="ghost" size="icon-sm" class="absolute top-2 end-2" :aria-label="chrome.close">
                    <X class="size-4" />
                </Button>
            </component>
        </component>
    </component>
</template>
