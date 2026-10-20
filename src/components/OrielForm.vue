<script lang="ts">
// Needs the raw wire node (not just rendered children) to walk the subtree for form state.
// inheritAttrs is off so unknown wire attrs never leak onto the <form> element.
export default {
    orielReceivesNode: true,
    inheritAttrs: false,
};
</script>

<script setup lang="ts">
import { router, useForm } from "@inertiajs/vue3";
import { computed, inject, onBeforeUnmount, onMounted, provide, ref, shallowReactive, watch, watchEffect } from "vue";
import { toast } from "vue-sonner";
import { Button } from "@/components/ui/button";
import type { OrielFormContext } from "@/composables/orielForm";
import { answersFor, collectPlaceableNames } from "@/composables/orielConcealedErrors";
import { orielFormKey, orielFormSaveKey, orielFormSubmitKey, orielWizardHostKey } from "@/composables/orielForm";
import { messageFor, orielErrorMessages } from "@/composables/orielErrors";
import { argumentsPayload } from "@/composables/orielAction";
import { orielModalKey } from "@/composables/orielModals";
import { keyedLinks, noteDispatch, PARENTS_KEY, parentPayload, routeParentErrors } from "@/composables/orielParents";
import type { OrielParentLink } from "@/composables/orielParents";
import { orielRegionNameKey, orielRegionPropPath } from "@/composables/orielPage";
import type { SelectionPayload } from "@/composables/orielSelection";
import { postFormSave } from "@/lib/formSave";
import { pushInlineBag } from "@/lib/inlineBag";
import { bareTemplateNameFor, templateNameFor } from "@/lib/itemFields";
import { parseJson, stringifyJson } from "@/lib/json";
import { collectFieldData, type FieldValue } from "@/lib/formSeed";
import { precognitionGuard } from "@/lib/precognition";
import { orielLoadedHeaders, useOrielDeferredRegistry, useOrielReloadScope, type OrielFollowUpVisit } from "@/composables/orielDeferred";
import { orielNodeHoldKey } from "@/composables/orielNodeHold";
import type { OrielNode } from "@/protocol";
import { ACTION_SCOPE_PROP, FORM_SCOPE_PROP, REACTIVE_ACTION, REACTIVE_FORM, REACTIVE_KEY, REACTIVE_OPENING, REACTIVE_OUTER_RECORD, REACTIVE_PARENTS, REACTIVE_RECORD, REACTIVE_REGION } from "@/protocol";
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
        /** Pins the footer row while the body scrolls. */
        stickyFooter?: boolean;
        id?: string;
        resetOnSuccess?: boolean;
        // Label for a second submit that keeps an enclosing modal open for another
        // entry. Absent means no such button.
        createAnotherLabel?: string;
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
        // The modal action's sealed arguments, posted with its submit (ADR-0117).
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
        /** The outer row beside it, for a table inside another table's row modal. */
        reactiveOuterRecord?: string;
        /** The modal this form's modal was opened from, whose chain its requests carry (ADR-0113). */
        parents?: OrielParentLink;
        /** A modal whose fields read its parents re-evaluates as it opens. */
        readsParent?: boolean;
        /** Drawn from its mount pass's answer, so the pass it would send as it opens is already answered (ADR-0114). */
        mounted?: boolean;
        // URL and verb for a non-navigating commit (the same pair `editable` carries
        // on a column); absent on every form that has no non-navigating save.
        save?: { url: string; method?: string };
    }>(),
    { submitLabel: "Submit", method: "post" },
);

const emit = defineEmits<{
    // Re-evaluated action node of a modal's round trip, or null when no visible
    // action carries the key.
    reevaluated: [node: OrielNode | null];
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

/**
 * What a re-evaluation names a form by: its key, else a non-empty action, else
 * the url of its non-navigating save. Never a position.
 */
function reactiveNameOf(node: OrielNode): string | undefined {
    const wire = (node.props ?? {}) as { action?: unknown; save?: { url?: unknown } };

    if (node.key !== undefined) {
        return node.key;
    }

    if (typeof wire.action === "string" && wire.action !== "") {
        return wire.action;
    }

    return typeof wire.save?.url === "string" ? wire.save.url : undefined;
}
const activeRegistry = injectedRegistry?.value ?? defaultRegistry();


/**
 * Every live field's trigger modifiers, keyed by field name, read off the same
 * walk that collects the defaults. Kept here rather than in each field adapter
 * so the trigger logic is one decision instead of one per field type.
 */
interface LiveModifiers {
    onBlur: boolean;
    debounce: number | undefined;
}

/** The core accepts `500`, `'500ms'` and `'2s'`. */
function debounceMilliseconds(raw: string): number | undefined {
    const match = /^(\d+)(ms|s)$/.exec(raw);

    if (match === null) {
        return undefined;
    }

    return Number(match[1]) * (match[2] === "s" ? 1000 : 1);
}

function collectLiveModifiers(node: OrielNode, into: Map<string, LiveModifiers>): void {
    const name = node.props?.name;

    if (typeof name === "string" && node.props?.live === true) {
        const raw = node.props.liveDebounce;
        const debounce = typeof raw === "number" ? raw : typeof raw === "string" ? debounceMilliseconds(raw) : undefined;

        into.set(name, {
            onBlur: node.props.liveOnBlur === true,
            debounce: debounce !== undefined && Number.isFinite(debounce) ? debounce : undefined,
        });
    }

    if (node.props?.createOption !== undefined) {
        return;
    }

    for (const child of node.children ?? []) {
        collectLiveModifiers(child, into);
    }

    for (const region of Object.values(node.slots ?? {})) {
        for (const child of region) {
            collectLiveModifiers(child, into);
        }
    }
}

/**
 * Every field that triggers the non-navigating save, keyed by name, read off
 * the same walk. Deliberately the same shape as collectLiveModifiers above.
 */
function collectSaveTriggers(node: OrielNode, into: Map<string, { onBlur: boolean }>): void {
    const name = node.props?.name;

    if (typeof name === "string" && node.props?.savesOnChange === true) {
        into.set(name, { onBlur: node.props.savesOnBlur === true });
    }

    // A create-option modal is a form of its own, so its fields never trigger
    // this form's save.
    if (node.props?.createOption !== undefined) {
        return;
    }

    for (const child of node.children ?? []) {
        collectSaveTriggers(child, into);
    }

    for (const region of Object.values(node.slots ?? {})) {
        for (const child of region) {
            collectSaveTriggers(child, into);
        }
    }
}

/** Every field name the CURRENT schema renders, for the two reactive contracts below. */
function collectFieldNames(node: OrielNode): Set<string> {
    const names: Record<string, FieldValue> = {};
    collectFieldData(node, activeRegistry, names);

    return new Set(Object.keys(names));
}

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
    return shouldFilterToRenderedFields ? pickRendered(data, collectFieldNames(props.node)) : data;
}

// The keyed modals this form's modal was opened from, nearest first (ADR-0113). Fixed for the
// form's life: a modal's opener does not change. A GET submit carries none, since a query string
// is logged; the re-evaluation is always a POST.
const scopeLinks = keyedLinks(props.parents);
const parentLinks = props.method === "get" ? [] : scopeLinks;

// What one press of a second submit adds to the body (its sealed arguments), until that submit is
// answered.
const pressExtras = ref<Record<string, unknown>>({});

function bodyFrom(data: Record<string, unknown>): Record<string, unknown> {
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

if (props.selection !== undefined || props.submitExtras !== undefined || props.submitArguments !== undefined || drawnInModal || shouldFilterToRenderedFields || parentLinks.length > 0) {
    form.transform((data) => bodyFrom(data as Record<string, unknown>));
}

// The one live-validation debounce for the whole form; a live field just
// asks the form to validate on blur or change and Inertia handles timing.
const VALIDATION_TIMEOUT = 600;

form.setValidationTimeout(VALIDATION_TIMEOUT);

/**
 * This form's Precognition validates on the server, counted off each request's
 * own start and finish. `form.validating` cannot be trusted for it: the validator
 * aborts a validate in flight when the debounced one leaves, and the aborted
 * request's `finally` clears `validating` while the new one is still in flight.
 */
const validatesInFlight = ref(0);

function countedGuard(): { onStart: () => void; onFinish: () => void } {
    const guard = precognitionGuard(reportPrecognitionFailure);

    return {
        onStart: () => {
            guard.onStart();
            validatesInFlight.value += 1;
        },
        onFinish: () => {
            guard.onFinish();
            validatesInFlight.value = Math.max(0, validatesInFlight.value - 1);
        },
    };
}

// Resolved once in setup because orielErrorMessages() reads the page props
// and cannot run from a callback.
const failureMessages = orielErrorMessages();

// A precognitive failure speaks exactly what the three non-visit surfaces speak:
// a toast for the two a reader can act on, silence for a 500 and for a dead
// network, and never a retry.
function reportPrecognitionFailure(failure: Parameters<typeof messageFor>[0]): void {
    const message = messageFor(failure, failureMessages);

    if (message !== undefined) {
        toast.error(message);
    }
}

/**
 * Callbacks a compound field registered to run at the last moment before a
 * request leaves. A repeater snapshots the order its items are in here, since
 * the server keys each per-item error by the index it received and the reader
 * is free to reorder afterwards.
 */
const beforeSubmit: Array<() => void> = [];

/**
 * Runs before any request that can come back carrying this form's error keys,
 * not only the final submit: a Precognition round trip returns those keys too,
 * so an index-keyed error is unroutable without the repeater's snapshot.
 */
function runBeforeSubmit(): void {
    for (const callback of beforeSubmit) {
        callback();
    }
}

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

function reevaluate(name: string | null): void {
    const url = props.reactive;

    if (url === undefined) {
        return;
    }

    if (props.reactiveAction !== undefined) {
        reevaluateModal(url, name, props.reactiveAction);

        return;
    }

    // Body and loaded set are read when the round trip leaves, not when asked
    // for: it may wait behind another form's. The loaded set rides along so a
    // section this form already holds comes back filled, not withheld again.
    if (hold !== undefined) {
        postScoped(() => reactiveBody(name), () => orielLoadedHeaders(deferred), name);

        return;
    }

    const body = reactiveBody(name);

    const only = [enclosingRegion === undefined ? "envelope" : orielRegionPropPath(enclosingRegion)];

    // With no position to draw an answer at, the re-evaluation rebuilds the
    // whole scope, so it supersedes a follow-up in flight whose older response
    // would otherwise land after it, and carries the page's query so a sorted
    // table in that scope keeps its order.
    deferred?.supersede(only);

    router.post(
        url + window.location.search,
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

        router.post((props.reactive ?? "") + window.location.search, body(), {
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

/** This form's identity in the page's lane. */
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
function reactiveBody(name: string | null): Parameters<typeof router.post>[1] {
    return {
        [REACTIVE_KEY]: {
            state: form.data() as Record<string, unknown>,
            updated: name,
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

    router.post((props.reactive ?? "") + window.location.search, reactiveBody(null), {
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
function reevaluateModal(url: string, name: string | null, action: string): void {
    const body = {
        [REACTIVE_KEY]: {
            state: form.data() as Record<string, unknown>,
            updated: name,
            [REACTIVE_ACTION]: action,
            ...(props.reactiveRegion === undefined ? {} : { [REACTIVE_REGION]: props.reactiveRegion }),
            ...(props.reactiveRecord === undefined ? {} : { [REACTIVE_RECORD]: props.reactiveRecord }),
            ...(props.reactiveOuterRecord === undefined ? {} : { [REACTIVE_OUTER_RECORD]: props.reactiveOuterRecord }),
            ...(scopeLinks.length > 0 ? { [REACTIVE_PARENTS]: parentPayload(scopeLinks) } : {}),
            ...(opening ? { [REACTIVE_OPENING]: untouchedFields() } : {}),
        },
    } as unknown as Parameters<typeof router.post>[1];

    router.post(url + window.location.search, body, {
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

/**
 * The non-navigating save.
 *
 * Coalesced rather than guarded: an in-flight guard that drops the second call
 * is fine for a poll, where a skipped refresh costs nothing, but wrong here: a
 * reader who flips two toggles quickly would have the second dropped silently.
 * A call arriving mid-flight sets a flag and re-fires once, reading the body
 * from the form's state at send time so the re-fire carries the latest values.
 */
const saving = ref(false);
let savePending = false;

/**
 * The values the server is known to hold, so a refused change can be put back.
 *
 * Seeded from `initialData` rather than `form.data()`: `initialData` is the
 * creation-time state, prefill included, which on an edit surface is already
 * the record itself.
 *
 * Advanced only when a save is accepted. A field revealed later by a reactive
 * round trip has no entry here until its first successful save, and
 * rollBack() skips what it does not know rather than guessing a value for it.
 */
let committed: Record<string, unknown> = { ...initialData };

function saveForm(): void {
    if (props.save === undefined) {
        return;
    }

    sendWhenArrived(saveNow);
}

function saveNow(): void {
    const target = props.save;

    if (target === undefined) {
        return;
    }

    if (saving.value) {
        savePending = true;

        return;
    }

    void sendSave(target);
}

async function sendSave(target: { url: string; method?: string }): Promise<void> {
    saving.value = true;

    // The same hook a submit runs: a repeater snapshots the order its rows are
    // in at the moment the request leaves, since the server keys a per-item
    // error by the index it received.
    runBeforeSubmit();

    const body = bodyFrom(form.data() as Record<string, unknown>);
    const sent = fieldsIn(body);

    try {
        const response = await postFormSave(target.url, target.method ?? "post", body);

        // The bag first, in every outcome: a refusal may carry its own
        // notification, and the server's word beats the client's generic one.
        pushInlineBag(response.oriel);

        if (response.ok) {
            committed = { ...committed, ...sent };

            // An accepted save is a fresh verdict on everything it carried, so those
            // errors are retired. Scoped to what was sent rather than clearing the
            // bag, since clearErrors() with no arguments clears all of it and
            // another field's failure is still true.
            const answered = Object.keys(sent).filter((key) => key in form.errors);

            if (answered.length > 0) {
                (form.clearErrors as (...fields: string[]) => void)(...answered);
            }

            // What the server decided, written back over the named fields only.
            // Never the whole state: the reader may have typed into another field
            // while this was in flight, and re-asserting everything would discard
            // those keystrokes.
            for (const [name, value] of Object.entries(response.state ?? {})) {
                fields[name] = value;
            }

            return;
        }

        // A 422 KEEPS the reader's input, because there is something for them to fix
        // and taking it away would take the correction away with it. Every other
        // failure means the change did not happen, so the screen must stop claiming
        // it did.
        if (response.errors !== undefined) {
            (form.setError as (errors: Record<string, string>) => unknown)(response.errors);

            return;
        }

        rollBack(sent);

        // `fatal` stays silent by design.
        const message = messageFor(
            {
                kind: response.expired
                    ? "expired"
                    : response.throttled
                        ? "throttled"
                        : response.forbidden
                            ? "forbidden"
                            : "fatal",
            },
            failureMessages,
        );

        if (message !== undefined) {
            toast.warning(message);
        }
    } finally {
        saving.value = false;

        if (savePending) {
            savePending = false;
            saveNow();
        }
    }
}

/**
 * Puts back what the server still holds, for the fields a refused save carried.
 * A field whose current value no longer matches what was sent has been typed
 * into since the request left, and restoring it would discard those
 * keystrokes, so only the untouched ones go back.
 */
function rollBack(sent: Record<string, unknown>): void {
    for (const [name, value] of Object.entries(sent)) {
        if (! (name in committed)) {
            continue;
        }

        if (stringifyJson(fields[name]) === stringifyJson(value)) {
            fields[name] = committed[name];
        }
    }
}

/**
 * What a save-triggering field's change means, the same shape onLiveChange
 * draws for `live()`: a bare `savesOnChange()` commits here, and
 * `savesOnChange(onBlur: true)` does not fire here at all, it fires from
 * validate(), called on blur.
 */
function onSaveChange(name: string): void {
    const trigger = saveTriggerFor(name);

    if (trigger === undefined || trigger.onBlur) {
        return;
    }

    saveForm();
}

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
const liveModifiers = computed(() => {
    const modifiers = new Map<string, LiveModifiers>();
    collectLiveModifiers(props.node, modifiers);

    return modifiers;
});

/** The save triggers, beside the live modifiers they mirror. */
const saveTriggers = computed(() => {
    const triggers = new Map<string, { onBlur: boolean }>();
    collectSaveTriggers(props.node, triggers);

    return triggers;
});

/**
 * The keys of every withheld container inside this form, read off the node,
 * which names each one whether or not its placeholder has entered the
 * viewport. An option modal is a form of its own and keeps its own.
 */
function collectWithheldKeys(node: OrielNode, into: Set<string>): void {
    // A table is asked for by its id, the key its own follow-up names.
    const key = node.type === "table" && typeof node.props?.id === "string" ? node.props.id : node.key;

    if (node.props?.withheld !== undefined && key !== undefined) {
        into.add(key);
    }

    if (node.props?.createOption !== undefined || node.props?.editOption !== undefined) {
        return;
    }

    for (const child of [...(node.children ?? []), ...Object.values(node.slots ?? {}).flat()]) {
        collectWithheldKeys(child, into);
    }
}

const withheldKeys = computed(() => {
    const keys = new Set<string>();
    collectWithheldKeys(props.node, keys);

    return keys;
});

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
    const withheld = new Set<string>();
    const found = new Map<string, Set<string>>();

    const walk = (node: OrielNode): void => {
        if (node.key !== undefined) {
            if (node.props?.withheld !== undefined) {
                withheld.add(node.key);
            } else {
                found.set(node.key, new Set([...(found.get(node.key) ?? []), ...collectFieldNames(node)]));
            }
        }

        if (node.props?.createOption !== undefined || node.props?.editOption !== undefined) {
            return;
        }

        for (const child of [...(node.children ?? []), ...Object.values(node.slots ?? {}).flat()]) {
            walk(child);
        }
    };

    walk(root);

    for (const [key, names] of found) {
        if (!withheld.has(key)) {
            namesInside.set(key, [...names]);
        }
    }
}

recordContainers(props.node);

const parkedNames = computed(() => new Set([...withheldKeys.value].flatMap((key) => namesInside.get(key) ?? [])));

let renderedFields = collectFieldNames(props.node);

watch(
    () => props.node,
    (node) => {
        recordContainers(node);

        const next = collectFieldNames(node);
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
    const names = collectFieldNames(next);
    const withheld = new Set<string>();

    collectWithheldKeys(next, withheld);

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
    // The position is handed another node, not this form rebuilt: a keyless
    // form's position gets its neighbour's node when an unkeyed node is added
    // above it (the tree patches by index). That node is drawn there, and this
    // form is unmounted.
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
    processing: computed(() => form.processing || waitingToSubmit.value || holding.value),
    submit: () => {
        onSubmit();
    },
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

    // What an action nested inside this modal reads of it (ADR-0113). A fill writes as a reader
    // typing would, so a live field reacts; the server already cut it to this form's fields.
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

/**
 * The pre-arrival send, decided as a hold. A request carrying this form's
 * body (the submit or the non-navigating save) waits until every withheld
 * container inside the form has arrived, asking for any not yet asked, since
 * one below the fold or in a closed tab would otherwise never be. Sent early
 * it would post none of those fields, so the server's rules would fail a
 * required one the reader never saw. The server stays strict either way;
 * this only stops the client sending what it knows is incomplete.
 *
 * A follow-up that fails leaves the hold dropped with nothing sent, the
 * reader having seen Inertia's own error, and the next press asks again. One
 * that cannot be asked at all sends at once and lets the server answer.
 */
const holding = ref(false);
const heldSends = new Set<() => void>();
// A submit pressed and not yet sent: held, queued behind a round trip, or on the page's lane.
const submitQueued = ref(false);
const askedInHold = new Set<string>();
const unaskable = new Set<string>();

function askWithheld(keys: Iterable<string>): boolean {
    let pending = false;

    for (const key of keys) {
        askedInHold.add(key);

        if (deferred !== undefined && reloadScope !== undefined && deferred.request(key, reloadScope, false, context.followUp)) {
            pending = true;
            unaskable.delete(key);
        } else {
            unaskable.add(key);
        }
    }

    return pending;
}

function release(send: boolean): void {
    const sends = [...heldSends];

    heldSends.clear();
    askedInHold.clear();
    unaskable.clear();
    holding.value = false;

    if (!send) {
        submitQueued.value = false;
    }

    if (send) {
        for (const run of sends) {
            run();
        }
    }
}

function sendWhenArrived(send: () => void): void {
    if (workInFlight.value > 0) {
        const stop = watch(workInFlight, (count) => {
            if (count === 0) {
                stop();
                dropQueued = null;
                sendWhenArrived(send);
            }
        });

        dropQueued = stop;

        return;
    }

    if (withheldKeys.value.size === 0) {
        send();

        return;
    }

    heldSends.add(send);

    if (holding.value) {
        return;
    }

    holding.value = true;

    if (!askWithheld(withheldKeys.value)) {
        release(true);
    }
}

// Nothing more is coming for what is still withheld: a failure drops the hold
// (the reader saw Inertia's error), and a key that could not be asked at all
// sends, so the server answers. A cancelled key is still coming: the visit
// that cancelled it fills it, or the next response asks again.
function settleHold(): void {
    const now = [...withheldKeys.value];

    if (now.some((key) => deferred?.isWaiting(key) === true || deferred?.isOwed(key) === true)) {
        return;
    }

    release(now.every((key) => unaskable.has(key)));
}

// A response, after the render, so an arrival has already replaced its
// placeholder. A section still withheld and owed is asked again, and so is one
// this response revealed for the first time, a nested one among them.
watch(
    [withheldKeys, () => deferred?.responses.value],
    () => {
        if (!holding.value) {
            return;
        }

        const now = [...withheldKeys.value];

        if (now.length === 0) {
            release(true);

            return;
        }

        askWithheld(now.filter((key) => deferred?.isOwed(key) === true || !askedInHold.has(key)));
        settleHold();
    },
    { flush: "post" },
);

// A follow-up that finished with no response: failed, or cancelled.
watch(
    () => deferred?.settled.value,
    () => {
        if (holding.value && withheldKeys.value.size > 0) {
            settleHold();
        }
    },
    { flush: "post" },
);

// A refusal naming a parked field asks for its container at once, so the
// message is drawn beside the field or its closed tab is marked, rather than
// shown nowhere while a hidden panel waits for a viewport it never enters.
watch(
    () => [withheldKeys.value, Object.keys(form.errors as Record<string, unknown>)] as const,
    ([keys, errorKeys]) => {
        const wanted = [...keys].filter(
            (key) =>
                deferred?.isWaiting(key) !== true &&
                (namesInside.get(key) ?? []).some((name) => errorKeys.some((errorKey) => answersFor(name, errorKey))),
        );

        for (const key of wanted) {
            if (deferred !== undefined && reloadScope !== undefined) {
                deferred.request(key, reloadScope, false, context.followUp);
            }
        }
    },
    { flush: "post" },
);

// Which button was pressed, read by onSuccess below. A plain ref rather than
// anything on the modal context because both ends live here: the click
// handler sets it before the native submit event fires, and the success
// handler is the only reader. `keepOpen` on the modal stays a property of the
// modal itself (all-or-nothing); this is the per-submit sibling it could
// never be.
const keepOpenThisSubmit = ref(false);

// A second submit in the footer (v5's `makeModalSubmitAction()`) is this form's own submit with its
// press's extras and keep-open choice, refused while one is already on its way, a submit still
// queued behind a round trip included.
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

function onSubmit(): void {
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
        onStart: () => {
            started = true;
        },
        onFinish: () => {
            done();
        },
        onError: (errors) => {
            answeredOwnSubmit.value = true;
            keepOpenThisSubmit.value = false;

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

            // After the reset, so a reset still returns to the seeds, as it did
            // when Inertia set the defaults after this callback.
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
    <form :id="id" class="flex flex-col gap-4" novalidate @submit.prevent="onSubmit">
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
            :class="stickyFooter ? 'bg-background sticky bottom-0 z-10 py-2' : ''"
            :data-oriel-sticky-footer="stickyFooter ? '' : undefined"
        >
            <Button v-if="!props.hideSubmitAction" type="submit" class="w-fit" :disabled="form.processing || holding || waitingToSubmit">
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
                class="w-fit"
                :disabled="form.processing || holding || waitingToSubmit"
                data-slot="create-another"
                @click="keepOpenThisSubmit = true"
            >
                {{ createAnotherLabel }}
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
