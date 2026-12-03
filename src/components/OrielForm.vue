<script lang="ts">
// Needs the raw wire node (not just rendered children) to walk the subtree for form state.
// inheritAttrs is off so unknown wire attrs never leak onto the <form> element.
export default {
    orielReceivesNode: true,
    inheritAttrs: false,
};
</script>

<script setup lang="ts">
import { router, useForm, usePage } from "@inertiajs/vue3";
import { computed, inject, nextTick, onBeforeUnmount, onMounted, provide, ref, shallowReactive, watch, watchEffect } from "vue";
import { LoaderCircle } from "@lucide/vue";
import { Button } from "@/components/ui/button";
import type { OrielFormContext } from "@/composables/orielForm";
import { answersFor, collectPlaceableNames } from "@/composables/orielConcealedErrors";
import { orielFormKey, orielFormSaveKey, orielFormSubmitKey, orielWizardHostKey } from "@/composables/orielForm";
import { useOrielFormPrecognition } from "@/composables/orielFormPrecognition";
import { useOrielFormAutosave } from "@/composables/orielFormAutosave";
import { useOrielFormDeferHold } from "@/composables/orielFormDeferHold";
import { argumentsPayload } from "@/composables/orielAction";
import { toastRefusedCall } from "@/composables/orielErrors";
import { orielModalKey } from "@/composables/orielModals";
import { keyedLinks, noteDispatch, PARENTS_KEY, parentPayload, routeParentErrors } from "@/composables/orielParents";
import type { OrielParentLink } from "@/composables/orielParents";
import { orielFormActionsKey, orielRegionNameKey, orielRegionPropPath } from "@/composables/orielPage";
import type { SelectionPayload } from "@/composables/orielSelection";
import { withPageQuery } from "@/lib/bulkActions";
import { bareTemplateNameFor, rowsWithItemWrite, templateNameFor } from "@/lib/itemFields";
import { parseJson, stringifyJson } from "@/lib/json";
import { collectFieldData, type FieldValue } from "@/lib/formSeed";
import { arrivedContainers, collectFieldNames, collectLiveModifiers, collectSaveTriggers, collectWithheldKeys, type LiveModifiers, reactiveNameOf } from "@/lib/formScan";
import { orielLoadedHeaders, useOrielDeferredRegistry, useOrielReloadScope, type OrielFollowUpVisit } from "@/composables/orielDeferred";
import { orielNodeHoldKey } from "@/composables/orielNodeHold";
import { navigableUrl } from "@/lib/navigableUrl";
import { classifyStatus, type NonVisitFailure } from "@/lib/nonVisit";
import { orielShared } from "@/lib/orielShared";
import type { OrielNode } from "@/protocol";
import { ACTION_SCOPE_PROP, ANOTHER_KEY, FORM_SCOPE_PROP, REACTIVE_ACTION, REACTIVE_CALL, REACTIVE_FORM, REACTIVE_KEY, REACTIVE_OPENING, REACTIVE_OUTER_RECORDS, REACTIVE_PARENTS, REACTIVE_RECORD, REACTIVE_REGION, type ReactiveCall } from "@/protocol";
import { defaultRegistry, registryKey } from "@/registry";

const props = withDefaults(
    defineProps<{
        node: OrielNode;
        action?: string;
        method?: string;
        submitLabel?: string;
        /**
         * Spelled as the suppression rather than the presence: a declared boolean
         * prop that is not passed arrives as `false`, never `undefined`, so a
         * `submitAction` prop would read as "removed" on every form that never
         * mentioned it.
         */
        hideSubmitAction?: boolean;
        stickyFooter?: boolean;
        id?: string;
        resetOnSuccess?: boolean;
        // Label for a second submit that keeps an enclosing modal open for another
        // entry. Absent means no such button.
        createAnotherLabel?: string;
        // A page form's Cancel link (v5's form Cancel action), its url and word. Absent means none.
        cancelUrl?: string;
        cancelLabel?: string;
        // Always present on the wire; the fallback is a tolerance for an older core
        // that may not send an orphan-errors key.
        translations?: { orphanErrors?: string };
        // Initial field values overriding the registry defaults, keyed by field name.
        // `unknown` rather than a scalar union: a field's value isn't always scalar
        // (a repeater holds rows, a KeyValue a map).
        prefill?: Record<string, unknown>;
        // Selection envelope getter merged into the submit body for a bulk form modal;
        // a page or single-record form omits it.
        selection?: () => SelectionPayload;
        // Extra body fields the form's opener needs on submit, merged the same way as
        // selection; never a rendered field.
        submitExtras?: Record<string, unknown>;
        // The modal action's sealed arguments, posted with its submit.
        submitArguments?: string;
        // URL this form's state POSTs to for schema re-evaluation. Absent on a form
        // that cannot re-evaluate.
        reactive?: string;
        // State paths a server-side `$set` wrote during this re-evaluation; the only
        // values the client overwrites from an incoming patch.
        reactiveWrites?: string[];
        // Key of the action whose modal this form is. Present only on a modal the
        // page wired; changes where re-evaluation goes: the payload names the
        // action, and the answer returns under the action scope prop rather than
        // the envelope.
        reactiveAction?: string;
        // The region that action was opened from, so the server builds that scope alone.
        reactiveRegion?: string;
        /** The row a row action's modal was opened from, named on every round trip. */
        reactiveRecord?: string;
        /** Every outer row, outermost first, for a table two or more row modals down. */
        reactiveOuterRecords?: readonly string[];
        /** The modal this form's modal was opened from, whose chain its requests carry. */
        parents?: OrielParentLink;
        /** A modal whose fields read its parents re-evaluates as it opens. */
        readsParent?: boolean;
        /**
         * Drawn from its mount pass's answer, so the pass it would send as it opens is already
         * answered.
         */
        mounted?: boolean;
        /**
         * A row's modal still waiting for the fields its first round trip brings: nothing else
         * shows that a failure of it happened, so it is reported through `reevaluateFailed`.
         */
        awaitingRecord?: boolean;
        // URL and verb for a non-navigating commit (the same pair `editable` carries
        // on a column); absent on every form that has no non-navigating save.
        save?: { url: string; method?: string };
        /** A GET form that submits itself on every change and draws no submit (v5's live filters form). */
        live?: boolean;
        /** A GET form's query key its fields ride under (`filters[startDate]`). */
        statePath?: string;
    }>(),
    { submitLabel: "Submit", method: "post" },
);

const emit = defineEmits<{
    // Re-evaluated action node of a modal's round trip, or null when no visible
    // action carries the key.
    reevaluated: [node: OrielNode | null];
    // The round trip a modal awaits its fields on failed: a status, or no answer at all.
    reevaluateFailed: [failure: NonVisitFailure];
    // A modal drops the fields its previous answers revealed for the next entry.
    reset: [];
}>();


const injectedRegistry = inject(registryKey, undefined);

/**
 * The region this form sits in, if any. A re-evaluation scoped to `only:
 * ["envelope"]` misses a form inside a region, whose nodes travel in the
 * sibling `regions.<name>` prop instead; read the enclosing region's name and
 * address that instead of the envelope.
 */
const enclosingRegion = inject(orielRegionNameKey, undefined);
const deferred = useOrielDeferredRegistry();

/**
 * The position this page form is drawn at, where it draws the answers to its
 * own re-evaluations. A modal's form never takes one, nor does a form a host
 * mounted by hand, whose nearest position draws some other node.
 */
const injectedHold = props.reactive !== undefined && props.reactiveAction === undefined ? inject(orielNodeHoldKey, undefined) : undefined;
const hold = injectedHold !== undefined && injectedHold.drawn() === props.node ? injectedHold : undefined;

const activeRegistry = injectedRegistry?.value ?? defaultRegistry();

const initialData: Record<string, FieldValue> = {};
collectFieldData(props.node, activeRegistry, initialData);

// What this form seeded at first paint, before any prefill: a field still holding it is untouched.
const seeded = stringifyJson(initialData);
const prefilled = new Set(Object.keys(props.prefill ?? {}));

// A prefill overrides the registry defaults for the fields it names, leaving any
// field it omits at its default. Nothing validates it against the schema on
// purpose: an omitted key keeps its default and a key naming no field is inert.
Object.assign(initialData, (props.prefill ?? {}) as Record<string, FieldValue>);

const method = (props.method ?? "post") as "post" | "put" | "patch" | "delete";
const form = useForm(method, props.action ?? "", initialData);

// Flat field names Inertia's defaults are keyed by. `data()` nests a dotted name
// (e.g. `team.name`), so the key set must be tracked flat to survive a rebuild.
const formKeys = new Set(Object.keys(initialData));

/** What a body carried, per flat field name: the body nests a dotted one. */
function fieldsIn(body: Record<string, unknown>): Record<string, unknown> {
    return Object.fromEntries([...formKeys].flatMap((key) => {
        const value = key.split(".").reduce<unknown>(
            (node, segment) => (typeof node === "object" && node !== null ? (node as Record<string, unknown>)[segment] : undefined),
            body,
        );

        return value === undefined ? [] : [[key, value]];
    }));
}

function keepDefaultsFlat(): void {
    form.defaults(Object.fromEntries([...formKeys].map((key) => [key, fields[key]])) as Parameters<typeof form.defaults>[0]);
}

// A bulk form merges the selection envelope (records, mode, deselected) into the
// outgoing body, co-located here where the form already owns what the POST
// carries. transform only reshapes the request body, never the response
// handling, so the onSubmit close/keep-open lifecycle stays untouched.
// A field the schema no longer renders stops submitting: Inertia deep-clones
// the defaults object at useForm() time and keys `data()` off that, so a field
// whose node has gone would otherwise keep posting its last value forever.
// Applied only on a reactive form, since nothing can vanish on any other form.
//
// This is a client-side courtesy, not the authority: the server scopes
// conditional rules itself (Rule::excludeIf), since a payload is a payload
// whatever the client believed.
const shouldFilterToRenderedFields = props.reactive !== undefined;

/**
 * The submit body, from the form's own state. Named and shared rather than
 * inlined into transform() because the non-navigating save sends the same
 * body: the selection envelope, the opener's extras and the rendered-field
 * filter apply to both transports, so one FormRequest validates both.
 */
/**
 * The part of the form's data a field this form draws holds. Inertia's form data
 * nests a dotted field name (`team.name`, `meta.code` arrive as objects), so the
 * filter looks into an object that holds a drawn field and keeps only what is drawn.
 */
function pickRendered(data: Record<string, unknown>, rendered: Set<string>, prefix = ""): Record<string, unknown> {
    const picked: Record<string, unknown> = {};

    for (const [key, value] of Object.entries(data)) {
        const path = prefix === "" ? key : `${prefix}.${key}`;

        if (rendered.has(path)) {
            picked[key] = value;

            continue;
        }

        if (typeof value === "object" && value !== null && !Array.isArray(value) && [...rendered].some((name) => name.startsWith(`${path}.`))) {
            picked[key] = pickRendered(value as Record<string, unknown>, rendered, path);
        }
    }

    return picked;
}

/** The fields' own part of the body: what this form posts as its values, and lends as a parent. */
function fieldBody(data: Record<string, unknown>): Record<string, unknown> {
    return shouldFilterToRenderedFields ? pickRendered(data, collectFieldNames(props.node, activeRegistry)) : data;
}

// The keyed modals this form's modal was opened from, nearest first. Fixed for the form's
// life: a modal's opener does not change. A GET submit carries none, since a query string
// is logged; the re-evaluation is always a POST.
const scopeLinks = keyedLinks(props.parents);
const parentLinks = props.method === "get" ? [] : scopeLinks;

// What one press of a second submit adds to the body (its sealed arguments), until that submit is
// answered.
const pressExtras = ref<Record<string, unknown>>({});

function bodyFrom(data: Record<string, unknown>): Record<string, unknown> {
    if (props.statePath !== undefined) {
        // A query string drops an empty list, so a cleared multiple select would leave no filters
        // at all and the page would read the session's back; it goes as an empty value instead.
        return { [props.statePath]: Object.fromEntries(Object.entries(fieldBody(data)).map(([key, value]) => [key, Array.isArray(value) && value.length === 0 ? "" : value])) };
    }

    return {
        ...fieldBody(data),
        ...(props.selection?.() ?? {}),
        ...(props.submitExtras ?? {}),
        ...argumentsPayload(props.submitArguments),
        ...pressExtras.value,
        ...(parentLinks.length > 0 ? { [PARENTS_KEY]: parentPayload(parentLinks, true) } : {}),
    };
}

// A modal form always passes through it, since a second submit in its footer extends the body.
const drawnInModal = inject(orielModalKey, null) !== null;
const pageFormActions = drawnInModal ? undefined : inject(orielFormActionsKey, undefined);
// Literals, so Tailwind's scan sees them; v5's Alignment cases on a flex row.
const ACTIONS_ALIGNMENT: Record<string, string> = { center: "justify-center", end: "justify-end", right: "justify-end", between: "justify-between", justify: "justify-between" };
const actionsAlignmentClass = ACTIONS_ALIGNMENT[pageFormActions?.alignment ?? ""] ?? "";
const actionWidthClass = pageFormActions?.fullWidth === true ? "flex-1" : "w-fit";

if (props.statePath !== undefined || props.selection !== undefined || props.submitExtras !== undefined || props.submitArguments !== undefined || drawnInModal || shouldFilterToRenderedFields || parentLinks.length > 0 || props.createAnotherLabel !== undefined) {
    form.transform((data) => bodyFrom(data as Record<string, unknown>));
}

/**
 * A live GET form submits itself as its values change: the visit carries them in the query and the
 * page answers with every widget built for them. Debounced as Livewire's `wire:model.live` is, so
 * a typed value sends once; a newer visit cancels one in flight, as any visit does.
 */
const LIVE_VISIT_DEBOUNCE = 150;
const liveVisit = props.live === true && props.method === "get";
let liveTimer: ReturnType<typeof setTimeout> | undefined;

if (liveVisit) {
    watch(
        () => stringifyJson(form.data()),
        () => {
            clearTimeout(liveTimer);
            liveTimer = setTimeout(() => submitNow(), LIVE_VISIT_DEBOUNCE);
        },
    );

    onBeforeUnmount(() => clearTimeout(liveTimer));
}

// The one live-validation debounce for the whole form; a live field just
// asks the form to validate on blur or change and Inertia handles timing.
const VALIDATION_TIMEOUT = 600;

form.setValidationTimeout(VALIDATION_TIMEOUT);

const { validatesInFlight, countedGuard, failureMessages, beforeSubmit, runBeforeSubmit } = useOrielFormPrecognition();

// The form proxy is read fresh on every access: Inertia may replace the
// whole errors object on a validation round trip, so capturing it once
// would go stale.
const fields = form as unknown as Record<string, unknown>;

/**
 * Posts the form's current state so the server can rebuild the schema, and
 * patches the result in.
 *
 * It is an ordinary Inertia visit, not a bypass: the response is the page's own
 * `envelope` prop, so the client's dotted-key deep merge leaves sibling props
 * alone, `preserveState: true` keeps what the reader typed elsewhere, and the
 * same-component swap patches rather than remounts.
 *
 * `preserveErrors: true` because Laravel shares `errors` through
 * Inertia::always(), so a partial resolves it from a session whose flashed bag
 * a failing submit already consumed; without this, typing in a reactive field
 * after a failed submit would silently wipe the form's errors.
 */
const debounceTimers = new Map<string, ReturnType<typeof setTimeout>>();

function reevaluate(name: string | null, call?: ReactiveCall): void {
    const url = props.reactive;

    // A late write into a form whose page the reader has left rebuilds nothing.
    if (url === undefined || unmounted) {
        return;
    }

    if (props.reactiveAction !== undefined) {
        reevaluateModal(url, name, props.reactiveAction, call);

        return;
    }

    // Body and loaded set are read when the round trip leaves, not when asked
    // for: it may wait behind another form's. The loaded set rides along so a
    // section this form already holds comes back filled, not withheld again.
    if (hold !== undefined) {
        // shortcut: a call waits in the lane under the null field, so a later re-evaluation naming no field replaces it before it leaves; a lane key of its own fixes that if a click is ever lost.
        postScoped(() => reactiveBody(name, call), () => orielLoadedHeaders(deferred), name);

        return;
    }

    const body = reactiveBody(name, call);

    const only = [enclosingRegion === undefined ? "envelope" : orielRegionPropPath(enclosingRegion)];

    // With no position to draw an answer at, the re-evaluation rebuilds the
    // whole scope, so it supersedes a follow-up in flight whose older response
    // would otherwise land after it, and carries the page's query so a sorted
    // table in that scope keeps its order.
    deferred?.supersede(only);

    router.post(
        withPageQuery(url),
        body,
        {
            only,
            ...orielLoadedHeaders(deferred),
            preserveState: true,
            preserveScroll: true,
            preserveErrors: true,
            // The endpoint is POST-only and exists to rebuild this page, so the
            // browser's location must stay the page's own URL: otherwise a later
            // ValidationException redirect (which prefers Referer) would GET-follow
            // this POST-only route and render a 405 instead of the messages.
            preserveUrl: true,
            onStart: () => {
                roundTripsInFlight.value++;
            },
            onFinish: () => {
                roundTripsInFlight.value--;
            },
        },
    );
}

/**
 * A page form's round trip for itself: the payload names this form, the server
 * hands the state to it alone and answers under the form scope prop, drawn at
 * this form's own position. The envelope is left as it was, so no other form
 * on the page is rebuilt and no table beside it queries again.
 *
 * Async, so neither side interrupts the other: a keystroke here never cancels a
 * sort the reader started beside the form. Answers are drawn in the order they
 * were asked, never older over newer. The submit supersedes a re-evaluation
 * still in flight and waits for it to finish rather than cancelling it
 * (submitAfterRoundTrips()).
 */
let scopedSent = 0;
let scopedDrawn = 0;
const scopedReevaluations = new Set<() => void>();

/**
 * Fields whose re-evaluation someone else cancelled, owed until the next
 * response. The lane keeps page forms from cancelling each other, but any
 * other visit to another path still cancels what is in flight, and left alone
 * this form's conditions would answer for an older state until the reader
 * touched it again. Owed by field, so it is re-sent for its own field even
 * when a later round trip naming none was sent after it.
 */
const owedReevaluations = new Set<string | null>();

watch(
    () => deferred?.responses.value,
    () => {
        if (owedReevaluations.size === 0) {
            return;
        }

        const names = [...owedReevaluations];

        owedReevaluations.clear();

        for (const name of names) {
            reevaluate(name);
        }
    },
);

// Every re-evaluation sent up to here is the submit's to cancel: none is owed
// and none is drawn, since the submit carries the latest values and its response
// redraws the form.
let submittedThrough = 0;

/**
 * `reevaluating` is the field a re-evaluation was sent for (null for one naming
 * none); undefined marks a follow-up, whose bookkeeping is the registry's. The
 * round trip goes through the page's lane, one at a time across every page
 * form, and a re-evaluation waiting its turn is replaced by a newer one for
 * the same field.
 */
function postScoped(
    body: () => Parameters<typeof router.post>[1],
    headers: () => Partial<Parameters<OrielFollowUpVisit>[0]>,
    reevaluating?: string | null,
    options: Partial<Parameters<OrielFollowUpVisit>[0]> = {},
): void {
    const isReevaluation = reevaluating !== undefined;

    const send = (done: () => void): void => {
        const sequence = ++scopedSent;
        let cancel: (() => void) | undefined;
        let started = false;

        router.post(withPageQuery(props.reactive ?? ""), body(), {
            ...options,
            ...headers(),
            onStart: () => {
                started = true;
            },
            only: [FORM_SCOPE_PROP],
            async: true,
            preserveState: true,
            preserveScroll: true,
            preserveErrors: true,
            preserveUrl: true,
            onCancelToken: (token) => {
                cancel = token.cancel;

                if (isReevaluation) {
                    scopedReevaluations.add(cancel);
                }

                options.onCancelToken?.(token);
            },
            onCancel: () => {
                if (isReevaluation && sequence > submittedThrough) {
                    owedReevaluations.add(reevaluating);
                }

                options.onCancel?.();
            },
            // Drawn as the page updates rather than on success: a hold counting its
            // section's arrival reads the response in the same flush, and on
            // success it would read the section as still withheld and drop the
            // submit. Inertia skips this for an answer landing after the reader
            // has left the page, which is exactly when it must not draw.
            onBeforeUpdate: (page) => {
                const answer = (page?.props as Record<string, unknown> | undefined)?.[FORM_SCOPE_PROP];

                // A form that has left its position draws nothing there: the
                // position now draws some other node.
                if (!unmounted && sequence > scopedDrawn && (!isReevaluation || sequence > submittedThrough) && typeof answer === "object" && answer !== null) {
                    scopedDrawn = sequence;
                    hold?.show(answer as OrielNode);
                }

                options.onBeforeUpdate?.();
            },
            onFinish: () => {
                if (cancel !== undefined) {
                    scopedReevaluations.delete(cancel);
                }

                options.onFinish?.();
                done();
            },
        });

        // A visit Inertia starts calls onStart before router.post returns. One that
        // did not start (an onBefore/inertia:before listener prevented it) fires
        // nothing at all, not even onFinish, so the lane must move on here or it
        // would wait for the rest of the page's life.
        if (!started) {
            if (!isReevaluation) {
                options.onCancel?.();
                options.onFinish?.();
            }

            done();
        }
    };

    if (deferred === undefined) {
        send(() => {});

        return;
    }

    deferred.roundTrip(
        laneOwner,
        isReevaluation ? `field:${reevaluating ?? ""}` : null,
        send,
        // A follow-up dropped before it left tells the registry it will not land.
        isReevaluation
            ? undefined
            : () => {
                options.onCancel?.();
                options.onFinish?.();
            },
    );
}

const laneOwner = {};

/** This form's round trips outside the page's lane still on the server. */
const roundTripsInFlight = ref(0);

/**
 * Work a field started that the form cannot see into, an upload in flight: a send waits for it,
 * ahead of the withheld content and the round trips, since what it will have written is what the
 * send must carry.
 */
const workInFlight = ref(0);
let unmounted = false;

onBeforeUnmount(() => {
    unmounted = true;
    deferred?.forget(laneOwner);
    hold?.keep(null);
});

// Cast because Inertia's FormDataConvertible does not describe a nested plain
// object, and the form's own state is exactly that: a map of field names to
// whatever each field holds. Inertia serializes it correctly (it is the same
// shape a submit sends); only the type is narrower than the runtime.
function reactiveBody(name: string | null, call?: ReactiveCall): Parameters<typeof router.post>[1] {
    return {
        [REACTIVE_KEY]: {
            state: form.data() as Record<string, unknown>,
            updated: name,
            ...(call === undefined ? {} : { [REACTIVE_CALL]: call }),
            // The state is this form's alone: the server hands it to the form
            // this names and to no other.
            [REACTIVE_FORM]: reactiveNameOf(props.node),
            ...(enclosingRegion === undefined ? {} : { [REACTIVE_REGION]: enclosingRegion }),
        },
    } as unknown as Parameters<typeof router.post>[1];
}

/**
 * How a withheld container inside this page form fetches its content: the same
 * re-evaluation a live field sends, naming no field, so the page builds that
 * content against what the reader has entered rather than against defaults. The
 * registry owns the scope, the loaded set and the bookkeeping; this owns only
 * the transport.
 */
function followUpVisit(options: Parameters<OrielFollowUpVisit>[0]): void {
    if (hold !== undefined) {
        // The loaded set is read when it leaves: it may wait behind another round
        // trip, and a key loaded meanwhile must ride along.
        postScoped(() => reactiveBody(null), () => orielLoadedHeaders(deferred), undefined, options);

        return;
    }

    router.post(withPageQuery(props.reactive ?? ""), reactiveBody(null), {
        ...options,
        onStart: () => {
            roundTripsInFlight.value++;
        },
        onFinish: () => {
            roundTripsInFlight.value--;
            options.onFinish();
        },
        // A follow-up never interrupts a visit the reader started, and a sync
        // visit interrupts every sync visit in flight.
        async: true,
        preserveState: true,
        preserveScroll: true,
        preserveErrors: true,
        preserveUrl: true,
    });
}

/**
 * A modal's round trip: the same state, posted to the same endpoint, naming
 * the action, and answered under the action scope prop alone.
 *
 * Scoped narrowly: asking for the envelope would rebuild every page form with
 * none of its own state, so under a click-through modal the page form the
 * reader can still see would lose the fields its state had revealed; asking
 * only for the action keeps the envelope exactly as it was.
 */
function reevaluateModal(url: string, name: string | null, action: string, call?: ReactiveCall): void {
    const body = {
        [REACTIVE_KEY]: {
            state: form.data() as Record<string, unknown>,
            updated: name,
            ...(call === undefined ? {} : { [REACTIVE_CALL]: call }),
            [REACTIVE_ACTION]: action,
            ...(props.reactiveRegion === undefined ? {} : { [REACTIVE_REGION]: props.reactiveRegion }),
            ...(props.reactiveRecord === undefined ? {} : { [REACTIVE_RECORD]: props.reactiveRecord }),
            ...(props.reactiveOuterRecords === undefined || props.reactiveOuterRecords.length === 0 ? {} : { [REACTIVE_OUTER_RECORDS]: props.reactiveOuterRecords }),
            ...(scopeLinks.length > 0 ? { [REACTIVE_PARENTS]: parentPayload(scopeLinks) } : {}),
            ...(opening ? { [REACTIVE_OPENING]: untouchedFields() } : {}),
        },
    } as unknown as Parameters<typeof router.post>[1];

    router.post(withPageQuery(url), body, {
        only: [ACTION_SCOPE_PROP],
        preserveState: true,
        preserveScroll: true,
        preserveErrors: true,
        preserveUrl: true,
        onStart: () => {
            roundTripsInFlight.value++;
        },
        onFinish: () => {
            roundTripsInFlight.value--;
        },
        // A modal waiting for its fields has nothing else to show that its round trip failed, so
        // its owner answers, and Inertia's own error dialog stays away. Any other round trip keeps
        // the default.
        onHttpException: (response) => {
            if (props.awaitingRecord !== true || unmounted) {
                return;
            }

            emit("reevaluateFailed", { kind: classifyStatus(response.status), status: response.status });

            return false;
        },
        onNetworkError: () => {
            if (props.awaitingRecord !== true || unmounted) {
                return;
            }

            emit("reevaluateFailed", { kind: "offline" });

            return false;
        },
        // Read as the page updates rather than on success, as a page form's answer is: under
        // preserveErrors Inertia keeps errors an earlier visit left and then calls onError, not
        // onSuccess, so after any failed visit every answer was dropped.
        onBeforeUpdate: (page) => {
            if (unmounted) {
                return;
            }

            const scope = (page?.props as Record<string, unknown> | undefined)?.[ACTION_SCOPE_PROP];

            emit("reevaluated", typeof scope === "object" && scope !== null ? (scope as OrielNode) : null);

            opening = false;
        },
    });
}

// A modal that opens holding values it did not render with (a fetched or a
// literal prefill) re-evaluates once as it mounts, so its conditions read those
// values rather than the literal defaults its first paint was built from, and a
// row's modal does so to receive its fields at all. A page form never needs
// this: an edit screen's values are filled server side before it serializes.
// A modal reading its parents is opening until an answer lands: its passes name the fields still at
// their first-paint seed, which only this form knows (a toggle's null default is seeded false), and
// the server writes the parent-drawn default into those. A prefill is data, so it is never named.
let opening = false;

function untouchedFields(): string[] {
    const first = parseJson(seeded) as Record<string, unknown>;

    return [...formKeys].filter((name) => !prefilled.has(name) && stringifyJson(fields[name]) === stringifyJson(first[name]));
}

function reevaluateHeldValues(): void {
    if (props.mounted === true) {
        return;
    }

    if (props.reactiveAction !== undefined && (props.reactiveRecord !== undefined || props.readsParent === true || Object.keys(props.prefill ?? {}).length > 0)) {
        opening = props.readsParent === true;
        reevaluate(null);
    }
}

onMounted(reevaluateHeldValues);

// A debounced re-evaluation still waiting when the form goes away, or its own
// submit starts, is dropped: after a close it would rebuild a scope nothing
// reads, and during a submit its visit would interrupt the submit's own. The
// submit carries the latest values anyway.
function supersedeReevaluations(): void {
    for (const timer of debounceTimers.values()) {
        clearTimeout(timer);
    }

    debounceTimers.clear();

    submittedThrough = scopedSent;
    owedReevaluations.clear();
    deferred?.forget(laneOwner, (slot) => slot !== null);
}

function cancelPendingReevaluations(): void {
    supersedeReevaluations();

    for (const cancel of scopedReevaluations) {
        cancel();
    }

    scopedReevaluations.clear();
}

onBeforeUnmount(cancelPendingReevaluations);

/**
 * What a live field's change means, mirroring v5's three modifiers: a bare
 * `live()` fires here on every keystroke, `live(debounce:)` fires here after
 * the delay, and `live(onBlur:)` does not fire here at all (it fires from
 * validate(), called on blur).
 */
function onLiveChange(name: string): void {
    // A field inside a collection item may carry an index the server never
    // emitted (added with no round trip); its modifiers live under the
    // template's wildcard name, so that is the fallback. The bare variant is
    // last: only a simple() template registers a bare-wildcard name.
    const modifiers = liveTriggerFor(name);

    if (modifiers === undefined || modifiers.onBlur) {
        return;
    }

    if (modifiers.debounce === undefined) {
        reevaluate(name);

        return;
    }

    clearTimeout(debounceTimers.get(name));
    debounceTimers.set(
        name,
        setTimeout(() => {
            debounceTimers.delete(name);
            reevaluate(name);
        }, modifiers.debounce),
    );
}

const { saving, saveForm, onSaveChange } = useOrielFormAutosave(props, {
    form,
    fields,
    initialData,
    bodyFrom,
    fieldsIn,
    runBeforeSubmit,
    sendWhenArrived: (send) => sendWhenArrived(send),
    saveTriggerFor: (name) => saveTriggerFor(name),
    failureMessages,
});

/**
 * The three-name lookup both trigger maps share, so a field inside a
 * collection item resolves through its template's wildcard name: the reader
 * may have added that row with no round trip, so its concrete index was never
 * emitted and only the template name is registered.
 */
function saveTriggerFor(name: string): { onBlur: boolean } | undefined {
    return (
        saveTriggers.value.get(name) ??
        saveTriggers.value.get(templateNameFor(name)) ??
        saveTriggers.value.get(bareTemplateNameFor(name))
    );
}

function liveTriggerFor(name: string): LiveModifiers | undefined {
    return (
        liveModifiers.value.get(name) ??
        liveModifiers.value.get(templateNameFor(name)) ??
        liveModifiers.value.get(bareTemplateNameFor(name))
    );
}

/**
 * The errors nothing on this page can draw.
 *
 * A reader who submits, is refused, and finds no message anywhere has no way
 * forward: an error keyed to a field the schema does not render is drawn
 * nowhere, and the DOM cannot tell that apart from a 422 onto the visible
 * fields alone.
 *
 * A key is placeable when some field on the page answers for it: its own
 * name, or a dotted descendant of it. A key under a compound field's name is
 * left to the compound field, which keeps this notice off the
 * removed-repeater-row case the collection already owns with its own wording.
 *
 * What it says: the chrome sentence, then the server's own messages verbatim.
 * It invents no field label, since the field it would name is the one thing
 * this situation guarantees is not on screen.
 */
const placeableNames = computed<readonly string[]>(() => [
    ...collectPlaceableNames(props.node.children ?? [], activeRegistry),
    // A withheld section's fields will be drawn when it returns.
    ...parkedNames.value,
]);

/**
 * Scoped to this form's own submit, not a refinement: Inertia's error bag is
 * the page's, and a form that sets no errorBag reads the same object every
 * other form on the page reads. A page holding two forms would have the
 * second one report the first one's failure as unplaceable, since every key
 * of a sibling form is a key this form has no field for. `onError` is where
 * Inertia says the answer to THIS form's submit carried a key it cannot draw.
 */
const answeredOwnSubmit = ref(false);

const orphanErrors = computed<readonly string[]>(() => {
    if (!answeredOwnSubmit.value) {
        return [];
    }

    const bag = form.errors as Record<string, string | undefined>;
    const names = placeableNames.value;

    return Object.entries(bag)
        .filter(([key, message]) => message !== undefined && !names.some((name) => answersFor(name, key)))
        .map(([, message]) => message as string);
});

const orphanNotice = computed(
    () =>
        props.translations?.orphanErrors ??
        "This form could not be saved, and the problem below is not shown beside any field on this page.",
);

provide(orielFormSaveKey, { save: saveForm, saving: computed(() => saving.value) });

const context: OrielFormContext = {
    followUp: props.reactive !== undefined && props.reactiveAction === undefined ? followUpVisit : undefined,
    value: (name) => fields[name],
    setValue: (name, value) => {
        fields[name] = value;

        onLiveChange(name);
        onSaveChange(name);
    },
    // A nested collection commits its whole array through setValue above, so the
    // child that actually changed announces itself here.
    liveChanged: (name) => {
        onLiveChange(name);
        onSaveChange(name);
    },
    reevaluate: (name) => reevaluate(name ?? null),
    callAction: (action, at) => reevaluate(null, { action, ...(at === undefined ? {} : { field: at.field }), ...(at?.index === undefined ? {} : { item: at.index }) }),
    callState: (item) => ({
        [REACTIVE_KEY]: {
            state: form.data() as Record<string, unknown>,
            // A form with no name is found by the position its call url carries.
            ...(reactiveNameOf(props.node) === undefined ? {} : { [REACTIVE_FORM]: reactiveNameOf(props.node) }),
            ...(item === undefined ? {} : { [REACTIVE_CALL]: { field: item.field, item: item.index } }),
        },
    }),
    errorFor: (name) => (form.errors as Record<string, string | undefined>)[name],
    // Aggregates a compound field's own error with any dotted child errors
    // Laravel emits (tags.1, settings.apiKey), so a child-key failure surfaces
    // under the one field. A scalar field has no children, so this returns
    // just its own error.
    errorsFor: (name) => {
        const all = form.errors as Record<string, string | undefined>;
        const result: string[] = [];
        const own = all[name];

        if (own !== undefined) {
            result.push(own);
        }

        const childPrefix = `${name}.`;

        for (const [key, message] of Object.entries(all)) {
            if (key.startsWith(childPrefix) && message !== undefined) {
                result.push(message);
            }
        }

        return result;
    },
    // The same fold, keyed. A repeater routes by the index inside the key, so
    // the messages alone are not enough to place them.
    errorKeysFor: (name) => {
        const all = form.errors as Record<string, string | undefined>;
        const childPrefix = `${name}.`;

        return Object.keys(all).filter(
            (key) => (key === name || key.startsWith(childPrefix)) && all[key] !== undefined,
        );
    },
    // Inertia's own clearErrors, which takes field names varargs. Cast because
    // its FormDataKeys generic does not describe a dotted item key
    // (`items.1.title`), the only shape this is ever called with. Guarded on a
    // non-empty list: clearErrors() with no arguments clears the WHOLE bag.
    clearErrors: (keys) => {
        if (keys.length > 0) {
            (form.clearErrors as (...fields: string[]) => void)(...keys);
        }
    },
    setErrors: (errors) => {
        (form.setError as (errors: Record<string, string>) => unknown)(errors);
    },
    // Every validate-only request carries the guard, so a status the
    // precognition client cannot route (419, 429, a dead network) is classified
    // and reported instead of rejecting a promise nobody holds.
    validate: (name) => {
        runBeforeSubmit();

        // Beside a submit in flight a validate is a request that can finish after
        // it (see afterValidation), and the submit's own answer validates all.
        if (!form.processing) {
            form.validate(name, countedGuard() as Parameters<typeof form.validate>[1]);
        }

        // The blur half of live(): an adapter calls this on blur when the field
        // is live, so this is where `live(onBlur: true)` belongs; the keystroke
        // and debounce variants already fired from setValue.
        if (liveTriggerFor(name)?.onBlur === true) {
            reevaluate(name);
        }
    },
    /**
     * What leaving a field means. Two features want this event and each has its
     * own rule, so both live here rather than in six templates: `live()` in any
     * of its forms validates on blur, and `savesOnChange(onBlur: true)` commits.
     */
    blurred: (name) => {
        if (liveTriggerFor(name) !== undefined) {
            context.validate(name);
        }

        if (saveTriggerFor(name)?.onBlur === true) {
            saveForm();
        }
    },
    // The step gate. `only` overrides the client's accumulated `touched` set,
    // which makes a step's request the step's own rather than the union of
    // everything the reader has blurred so far.
    //
    // `settled` detects the third outcome: onFinish always fires, and always
    // after whichever of the two handlers ran. Reaching it with neither having
    // run means the response was neither a 204 nor a 422.
    onBeforeSubmit: (callback) => {
        beforeSubmit.push(callback);

        return () => {
            const at = beforeSubmit.indexOf(callback);

            if (at !== -1) {
                beforeSubmit.splice(at, 1);
            }
        };
    },
    trackWork: () => {
        workInFlight.value++;

        let released = false;

        return () => {
            if (!released) {
                released = true;
                workInFlight.value--;
            }
        };
    },
    validateOnly: (patterns, outcome) => {
        let settled = false;
        const guard = countedGuard();

        runBeforeSubmit();

        // A click is not a keystroke: inside the debounce window of an earlier check (the refused
        // step's own) the gate would be the trailing call and wait the window out. A fresh
        // validator makes it the leading call, which leaves at once; its `only` covers whatever
        // blur check it drops.
        form.setValidationTimeout(VALIDATION_TIMEOUT);

        form.validate({
            only: [...patterns],
            onStart: guard.onStart,
            onPrecognitionSuccess: () => {
                settled = true;
                outcome.onValid();
            },
            onValidationError: () => {
                settled = true;
                outcome.onInvalid();
            },
            onFinish: () => {
                // Composes with the gate's third-outcome detection rather than
                // replacing it: the gate says the step could not be checked, the
                // guard says why.
                guard.onFinish();

                if (!settled) {
                    outcome.onUnavailable();
                }
            },
        } as Parameters<typeof form.validate>[0]);
    },
};

provide(orielFormKey, context);

/**
 * Reconciles the form to a schema that has just changed shape.
 *
 * A revealed field needs registering, not just rendering: Inertia deep-clones
 * the object handed to useForm() and keys `data()` off that clone, so a key
 * written onto the proxy afterwards is reactive and visible in the DOM but
 * still absent from every submitted body. `form.defaults()` with an object is
 * the API that widens that key set, so a field that appears is registered
 * through it and seeded from its own registry default (or the value a $set
 * wrote, arriving as that field's `default` prop).
 *
 * A vanished field's verdict has to go with it: a message left behind has no
 * owner the reader can see, keeping a wizard step or tab marked as erroring
 * with nothing to point to.
 *
 * Nothing here resurrects a verdict on re-show: keys are dropped, not
 * remembered, so a field that comes back comes back clean.
 */
const liveModifiers = computed(() => collectLiveModifiers(props.node));

const saveTriggers = computed(() => collectSaveTriggers(props.node));

const withheldKeys = computed(() => collectWithheldKeys(props.node));

/**
 * The field names each deferred container held when it last arrived. Every
 * full response withholds a container again, the redirect after a failed
 * submit among them, and its fields are then parked rather than gone: the
 * form keeps their values and verdicts, counts them as placeable, and does not
 * re-seed them when the container returns.
 */
const namesInside = shallowReactive(new Map<string, readonly string[]>());

// Every keyed node that arrives is recorded, because a loaded deferred
// container carries no marker saying it defers. Nodes sharing a key are
// recorded together, and a key withheld on this response keeps what it last
// held: another node that happens to share it must not replace those names.
function recordContainers(root: OrielNode): void {
    for (const [key, names] of arrivedContainers(root, activeRegistry)) {
        namesInside.set(key, names);
    }
}

recordContainers(props.node);

const parkedNames = computed(() => new Set([...withheldKeys.value].flatMap((key) => namesInside.get(key) ?? [])));

let renderedFields = collectFieldNames(props.node, activeRegistry);

watch(
    () => props.node,
    (node) => {
        recordContainers(node);

        const next = collectFieldNames(node, activeRegistry);
        const parked = parkedNames.value;

        const revealed: Record<string, FieldValue> = {};
        collectFieldData(node, activeRegistry, revealed);

        const appeared = [...next].filter((name) => !renderedFields.has(name));
        const vanished = [...renderedFields].filter((name) => !next.has(name) && !parked.has(name));

        // A $set's writes are the one case where an incoming default WINS over
        // what the form currently holds, because the server was asked to decide
        // that value. Everything else is left alone so a keystroke that raced the
        // request survives it.
        for (const path of props.reactiveWrites ?? []) {
            if (Object.prototype.hasOwnProperty.call(revealed, path)) {
                fields[path] = revealed[path] as FieldValue;

                continue;
            }

            const item = rowsWithItemWrite(path, revealed, (name) => fields[name]);

            if (item !== undefined) {
                fields[item.owner] = item.rows;
            }
        }

        if (appeared.length > 0) {
            const seeds = Object.fromEntries(appeared.map((name) => [name, revealed[name] as FieldValue]));

            form.defaults(seeds as Parameters<typeof form.defaults>[0]);

            for (const [name, value] of Object.entries(seeds)) {
                fields[name] = value;
                formKeys.add(name);
            }
        }

        for (const name of vanished) {
            context.clearErrors(context.errorKeysFor(name));
        }

        renderedFields = new Set([...next, ...parked]);
    },
    { deep: true },
);

/**
 * Whether a node the page built for this position disagrees with what the
 * reader holds: a field the reader sees that it would not draw, or a field
 * both draw whose seed is not the reader's value. A field inside a container
 * either node withholds is parked, not missing or changed, and a field that
 * appears is an arrival, not a disagreement.
 */
function divergesFrom(next: OrielNode): boolean {
    const names = collectFieldNames(next, activeRegistry);
    const withheld = collectWithheldKeys(next);

    const parked = new Set([...withheld].flatMap((key) => namesInside.get(key) ?? []));

    if ([...renderedFields].some((name) => !names.has(name) && !parked.has(name))) {
        return true;
    }

    const seeds: Record<string, FieldValue> = {};

    collectFieldData(next, activeRegistry, seeds);

    const parkedNow = parkedNames.value;

    // Only a field the reader sees now: a parked one arriving keeps the reader's
    // value over its seed by design. Read off the form by the
    // field's own name, since the form's data nests a dotted one.
    return [...renderedFields].some(
        (name) =>
            !parkedNow.has(name) &&
            Object.prototype.hasOwnProperty.call(seeds, name) &&
            Object.prototype.hasOwnProperty.call(fields, name) &&
            stringifyJson(fields[name]) !== stringifyJson(seeds[name]),
    );
}

// A rebuild this form did not send: kept off the page while the form asks for
// itself again, so a field the reader revealed never leaves, not even for the
// length of the round trip, and what the server now draws for the reader's
// entries arrives in the answer; adopted at once when nothing the reader holds
// disagrees with it. One round trip per rebuild, and none for a form still at
// its seed. It cannot feed itself: the answer is drawn here and never touches
// the tree, and Inertia keeps a deep-equal prop's old object, so a rebuild that
// changed nothing hands this position no new node.
hold?.keep((next) => {
    // Another node, not this form rebuilt: a parent that keys its children by
    // index (childKeys keys them by type and form) can hand this position its
    // neighbour's node. That node is drawn as it is.
    if (next.type !== "form" || reactiveNameOf(next) !== reactiveNameOf(props.node)) {
        return false;
    }

    if (!divergesFrom(next)) {
        return false;
    }

    queueMicrotask(() => reevaluate(null));

    return true;
});

// A lone wizard child owns the submit. The core refuses steps() beside
// schema(), so for an action modal this is a guarantee rather than a guess;
// for a page form it is the shape the author wrote.
const wizardOwnsSubmit = computed(
    () => props.node.children?.length === 1 && props.node.children[0]?.type === "wizard",
);

provide(orielWizardHostKey, {
    ownsSubmit: wizardOwnsSubmit,
    submitLabel: computed(() => props.submitLabel),
    processing: computed(() => submitBusy.value),
});

// When this form owns a modal's schema it drives the modal's lifecycle: the
// modal closes on a successful submit unless it opted to keep open, and the
// form's in-flight state is mirrored up so the modal can block a dismiss
// mid-submit. A page form injects nothing here and keeps its prior behaviour:
// one handler and one form serve both a page and a dialog with no branching.
const modal = inject(orielModalKey, null);

// A submit waiting on a Precognition validate (afterValidation, below). The
// button says so; left enabled, a second press sent a second submit when the
// validate landed.
const waitingToSubmit = ref(false);

if (modal) {
    watchEffect(() => {
        modal.processing.value = form.processing || waitingToSubmit.value;
    });

    // What an action nested inside this modal reads of it. A fill writes as a reader typing
    // would, so a live field reacts; the server already cut it to this form's fields.
    modal.lend?.({
        state: () => fieldBody(form.data() as Record<string, unknown>),
        setErrors: (errors) => {
            (form.setError as (errors: Record<string, string>) => unknown)(errors);
        },
        clearErrors: () => {
            form.clearErrors();
        },
        fill: (values) => {
            for (const [name, value] of Object.entries(values)) {
                context.setValue(name, value);
            }
        },
    });
}

const reloadScope = useOrielReloadScope();

const { holding, submitQueued, sendWhenArrived } = useOrielFormDeferHold({
    deferred,
    reloadScope,
    followUp: context.followUp,
    workInFlight,
    withheldKeys,
    namesInside,
    form,
    setDropQueued: (stop) => {
        dropQueued = stop;
    },
});

// Which button was pressed, read by onSuccess below. A plain ref rather than
// anything on the modal context because both ends live here: the click
// handler sets it before the native submit event fires, and the success
// handler is the only reader. `keepOpen` on the modal stays a property of the
// modal itself (all-or-nothing); this is the per-submit sibling it could
// never be.
const keepOpenThisSubmit = ref(false);
const page = usePage();

// A second submit in the footer, as in v5, is this form's own submit with its press's extras
// and keep-open choice, refused while one is already on its way, a submit still queued behind
// a round trip included.
const submitBusy = computed(() => form.processing || holding.value || waitingToSubmit.value || submitQueued.value);

provide(orielFormSubmitKey, {
    busy: submitBusy,
    submit: (extras, keepOpen) => {
        if (submitBusy.value) {
            return;
        }

        pressExtras.value = extras;
        keepOpenThisSubmit.value = keepOpen;
        onSubmit();
    },
});

// A page form's create-another names itself in the body, so the page answering it returns to an
// empty create form; in a modal the modal itself stays open (ADR-0160).
function pressCreateAnother(): void {
    keepOpenThisSubmit.value = true;

    if (!drawnInModal) {
        pressExtras.value = { [ANOTHER_KEY]: true };
    }
}

const cancelHref = computed(() => navigableUrl(props.cancelUrl, "form cancelUrl"));

// An Inertia visit, leaving a modified or middle click to the browser.
function cancel(event: MouseEvent): void {
    if (cancelHref.value === undefined || event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) {
        return;
    }

    event.preventDefault();
    router.visit(cancelHref.value);
}

// A press while one is already on its way, queued behind an upload or a round trip included,
// adds nothing: a second queue would overwrite the first one's stop handle.
function onSubmit(): void {
    if (submitBusy.value) {
        return;
    }

    submitQueued.value = true;
    supersedeReevaluations();
    sendWhenArrived(submitAfterRoundTrips);
}

/**
 * Laravel saves the whole session at the end of every request, so a round
 * trip the submit abandoned on the client still ran on the server and,
 * finishing after the submit, overwrote the errors or notice the submit had
 * flashed for its redirect. So the submit waits for this form's round trip in
 * flight, whose answer it has already superseded, and a page form's submit
 * takes the page's lane, so no form's round trip runs beside it either.
 */
function submitAfterRoundTrips(): void {
    // Again as it leaves: a held submit may have waited out re-evaluations asked
    // meanwhile, and it carries the latest values anyway.
    supersedeReevaluations();

    if (hold !== undefined && deferred !== undefined) {
        deferred.roundTrip(laneOwner, "submit", submitNow, () => {
            submitQueued.value = false;
        });

        return;
    }

    if (roundTripsInFlight.value === 0) {
        submitNow();

        return;
    }

    const stop = watch(roundTripsInFlight, (count) => {
        if (count === 0) {
            stop();
            dropQueued = null;
            submitNow();
        }
    });

    dropQueued = stop;
}

/**
 * A Precognition validate is a request too, and one finishing on the server
 * after the submit would save the session over the refusal the submit had
 * flashed. So the submit waits for the validate in flight, and drops the one
 * still waiting out the validator's debounce. Resetting the timeout is the
 * one public door to the validator's cancel.
 */
function afterValidation(send: () => void, drop: () => void): void {
    form.setValidationTimeout(VALIDATION_TIMEOUT);

    if (validatesInFlight.value === 0) {
        dropWaiting = null;
        send();

        return;
    }

    const stop = watch(validatesInFlight, (count) => {
        if (count === 0) {
            stop();
            afterValidation(send, drop);
        }
    });

    dropWaiting = () => {
        stop();
        drop();
    };
}

// A submit waiting on a validate when its form goes away is dropped: sent
// later it would post from a page the reader has left.
let dropWaiting: (() => void) | null = null;

// So is a submit still queued behind a round trip.
let dropQueued: (() => void) | null = null;

onBeforeUnmount(() => {
    dropWaiting?.();
    dropWaiting = null;
    dropQueued?.();
    dropQueued = null;
});

/**
 * A submit waiting on a validate is already on its way, with the values it will
 * read as it leaves, so another press adds nothing and is released at once.
 */
function submitNow(done: () => void = () => {}): void {
    submitQueued.value = false;

    if (waitingToSubmit.value || form.processing) {
        done();

        return;
    }

    waitingToSubmit.value = true;

    afterValidation(
        () => {
            waitingToSubmit.value = false;
            sendSubmit(done);
        },
        () => {
            waitingToSubmit.value = false;
            done();
        },
    );
}

const formElement = ref<HTMLFormElement | null>(null);

/**
 * v5's `handleFormValidationError()` (schemas/resources/js/index.js): once the concealing tabs and
 * sections have revealed the error (orielConcealedErrors), the first invalid field's wrapper is
 * scrolled into view after v5's 200ms for their expansion. Focus stays where it was, as in v5.
 */
function scrollToFirstError(): void {
    void nextTick(() => {
        setTimeout(() => {
            const invalid = formElement.value?.querySelector('[aria-invalid="true"]');

            (invalid?.closest('[data-slot="field"]') ?? invalid)?.scrollIntoView({ behavior: "smooth", block: "start", inline: "start" });
        }, 200);
    });
}

function sendSubmit(done: () => void): void {
    runBeforeSubmit();

    // A fresh submit retires the previous one's verdict. Left set, a notice
    // from an earlier failure would sit above a form that has since been
    // answered differently.
    answeredOwnSubmit.value = false;

    let started = false;

    // Noted where the submit leaves, not in bodyFrom(), which a Precognition validate runs too. A
    // page form's non-navigating save carries no chain and notes nothing.
    noteDispatch(parentLinks);

    form.submit({
        preserveScroll: true,
        // A live filters form stays as the reader left it, focus included, and each change replaces
        // the history entry rather than stacking one per pick.
        ...(liveVisit ? { preserveState: true, replace: true } : {}),
        onStart: () => {
            started = true;
        },
        onFinish: () => {
            done();
        },
        // A write's refusal or policy 404/409 is a toast, with the page, modal and form as they were. A GET (a filters form) writes nothing.
        ...(props.method === "get" ? {} : { onHttpException: toastRefusedCall }),
        onError: (errors) => {
            answeredOwnSubmit.value = true;
            keepOpenThisSubmit.value = false;
            scrollToFirstError();

            // A parent's failures belong on the parent's fields; the summary stays here.
            const routed = parentLinks.length > 0 ? routeParentErrors(errors ?? {}, parentLinks) : [];

            if (routed.length > 0) {
                form.clearErrors(...(routed as Parameters<typeof form.clearErrors>));
            }
        },
        onSuccess: () => {
            answeredOwnSubmit.value = false;

            const another = keepOpenThisSubmit.value;
            keepOpenThisSubmit.value = false;

            // An action hook's halt() (ADR-0166): v5 keeps the modal open and reports no success.
            if (orielShared(page)?.halted === true) {
                return;
            }

            // Reported before the close decision so it runs under keepOpen too:
            // a create-another loop that also deselects still deselects, and
            // the modal stays open.
            modal?.succeeded?.();

            if (modal && !modal.keepOpen && !another) {
                modal.close();

                return;
            }

            // A create-another submit resets whether or not the modal was
            // configured to, because the whole point of the button is the next
            // entry: leaving the previous one in the boxes would make the loop
            // read as a failed submit.
            if (props.resetOnSuccess || another) {
                form.reset();
                emit("reset");
                reevaluateHeldValues();
            }

            // After the reset, so a reset still returns to the seeds.
            keepDefaultsFlat();
        },
    });

    // The body was built as submit() ran, so a second submit's extras end with it, a visit an
    // onBefore prevented included.
    pressExtras.value = {};

    // A visit an onBefore prevented fires nothing, not even onFinish.
    if (!started) {
        done();
    }
}
</script>

<template>
    <form :id="id" ref="formElement" class="flex flex-col gap-4" novalidate @submit.prevent="onSubmit">
        <slot />
        <!--
          The footer row: the form's own submit, then whatever the consumer puts
          after it. A modal fills that slot with its extraModalFooterActions
          (v5's submit-then-extras order); a page form leaves it empty.
        -->
        <!--
          The notice sits with the submit rather than at the top of the form,
          because that is where the reader's attention already is: they pressed
          the button beneath it and nothing happened. role=alert announces it
          regardless of where it sits, so placement is a sighted reader's
          question and this is the answer for a long form.
        -->
        <div
            v-if="orphanErrors.length > 0"
            role="alert"
            class="flex flex-col gap-1 rounded-md border border-destructive/50 bg-destructive/10 p-3 text-sm text-destructive"
            data-slot="oriel-form-orphan-errors"
        >
            <p class="font-medium">{{ orphanNotice }}</p>
            <p v-for="(message, index) in orphanErrors" :key="index">{{ message }}</p>
        </div>
        <div
            v-if="!wizardOwnsSubmit"
            class="flex flex-wrap items-center gap-2"
            :class="[actionsAlignmentClass, stickyFooter ? 'bg-background sticky bottom-0 z-10 py-2' : '']"
            data-slot="form-actions"
            :data-oriel-sticky-footer="stickyFooter ? '' : undefined"
        >
            <Button v-if="!props.hideSubmitAction && !liveVisit" type="submit" :class="actionWidthClass" :disabled="submitBusy">
                <LoaderCircle v-if="submitBusy" class="size-4 animate-spin" />
                {{ submitLabel }}
            </Button>
            <!--
              A second submit on this same form, not an action: it shares the
              schema, validation and handler, and differs only in a local ref
              this component's own onSuccess reads after success.
            -->
            <Button
                v-if="createAnotherLabel !== undefined"
                type="submit"
                variant="secondary"
                :class="actionWidthClass"
                :disabled="submitBusy"
                data-slot="create-another"
                @click="pressCreateAnother"
            >
                {{ createAnotherLabel }}
            </Button>
            <Button v-if="cancelHref !== undefined" variant="outline" :class="actionWidthClass" as-child>
                <a :href="cancelHref" data-slot="form-cancel" @click="cancel">{{ cancelLabel }}</a>
            </Button>
            <slot name="footer" />
        </div>
        <!--
          A wizard that owns the submit draws it on its last step, so the row
          above would be a second one. Any consumer-supplied footer still
          renders: core refuses extraModalFooterActions beside steps(), so in
          practice this is empty, but suppressing it silently would make the
          refusal the only thing keeping the two in step.
        -->
        <div v-else-if="$slots.footer" class="flex flex-wrap items-center gap-2">
            <slot name="footer" />
        </div>
    </form>
</template>
