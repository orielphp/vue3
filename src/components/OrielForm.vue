<script lang="ts">
// OrielForm builds its Inertia form state by walking its wire subtree, so
// it needs the raw node, not just the rendered children. This marker opts
// it into receiving that node from OrielNodeRenderer. inheritAttrs is off
// so unknown wire attrs never leak onto the <form> element.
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
import { orielFormKey, orielFormSaveKey, orielWizardHostKey } from "@/composables/orielForm";
import { messageFor, orielErrorMessages } from "@/composables/orielErrors";
import { orielModalKey } from "@/composables/orielModals";
import { orielRegionNameKey, orielRegionPropPath } from "@/composables/orielPage";
import type { SelectionPayload } from "@/composables/orielSelection";
import { postFormSave } from "@/lib/formSave";
import { pushInlineBag } from "@/lib/inlineBag";
import { bareTemplateNameFor, deepCloneRow, templateNameFor } from "@/lib/itemFields";
import { precognitionGuard } from "@/lib/precognition";
import { orielLoadedHeaders, useOrielDeferredRegistry, useOrielReloadScope, type OrielFollowUpVisit } from "@/composables/orielDeferred";
import { orielNodeHoldKey } from "@/composables/orielNodeHold";
import type { OrielNode } from "@/protocol";
import { ACTION_SCOPE_PROP, FORM_SCOPE_PROP, REACTIVE_ACTION, REACTIVE_FORM, REACTIVE_KEY, REACTIVE_REGION } from "@/protocol";
import { defaultRegistry, registryKey } from "@/registry";

const props = withDefaults(
    defineProps<{
        node: OrielNode;
        action?: string;
        method?: string;
        submitLabel?: string;
        /**
         * ADR-0082: modalSubmitAction(false) removes the submit control, for a
         * modal whose body is a report rather than a form.
         *
         * SPELLED AS THE SUPPRESSION rather than as the presence, and that is
         * the Vue trap this project has already paid for once: a declared
         * boolean prop that is not passed arrives as `false`, never
         * `undefined`, so a `submitAction` prop would read as "removed" on
         * every form that never mentioned it.
         */
        hideSubmitAction?: boolean;
        /** ADR-0082: pin the footer row while the body scrolls. */
        stickyFooter?: boolean;
        id?: string;
        resetOnSuccess?: boolean;
        // ADR-0093. The word for a SECOND submit that keeps an enclosing modal
        // open for the next entry. Absent means no such button, which is every
        // form but a multiple() select's create-option modal.
        createAnotherLabel?: string;
        // The form's own chrome (ADR-0074). Always present on the wire, because
        // the server cannot know at serialization time whether the response it
        // is about to send will carry an error key no field answers for; the
        // fallback below is a tolerance for an older core only (ADR-0014).
        translations?: { orphanErrors?: string };
        // Initial field values that override the registry defaults, used when a
        // modal seeds the form from a fetch (ADR-0018 D3) or from literal data
        // carried on the node (ADR-0065 D1). Keyed by field name.
        //
        // `unknown` rather than the scalar union it used to declare. A field's
        // value is not always a scalar (a repeater holds rows, a KeyValue a map),
        // so the old type was already untrue of a fetched prefill for any form
        // holding one; the literal mode carries the same shapes and the two now
        // agree.
        prefill?: Record<string, unknown>;
        // A bulk form modal (ADR-0026 D2) supplies the selection envelope getter
        // merged into the submit body; a page or single-record form omits it.
        selection?: () => SelectionPayload;
        // Extra body fields the form's opener needs on the submit (ADR-0046:
        // the create-option correlation token a select minted). Merged through
        // the same transform as the selection, and never a rendered field.
        submitExtras?: Record<string, unknown>;
        // Where this form's state POSTs to have its schema re-evaluated
        // (ADR-0048 D1). Absent on a form that cannot re-evaluate, which is the
        // whole reason core makes it a URL rather than a boolean.
        reactive?: string;
        // The state paths a server-side `$set` wrote during THIS re-evaluation
        // (ADR-0048 D4). Present only on a response that ran a hook, and the only
        // values the client overwrites from an incoming patch.
        reactiveWrites?: string[];
        // The key of the action whose modal this form is (ADR-0102). Present
        // only on a modal the page wired, and it changes where a re-evaluation
        // goes: the payload names the action, and the answer comes back under
        // the action scope prop rather than the envelope, handed to the modal
        // through `reevaluated` because the modal, not this form, owns the node.
        reactiveAction?: string;
        // The region that action was opened from, named on the round trip so
        // the server builds that scope alone (ADR-0102).
        reactiveRegion?: string;
        // Where this form COMMITS without navigating (ADR-0068 D1). A url and a
        // verb, the same pair `editable` carries on a column, and absent on every
        // form that has no non-navigating save, which is all of them by default.
        save?: { url: string; method?: string };
    }>(),
    { submitLabel: "Submit", method: "post" },
);

const emit = defineEmits<{
    // The re-evaluated action node of a modal's round trip (ADR-0102), or null
    // when the page answered that no visible action carries the key.
    reevaluated: [node: OrielNode | null];
    // The form reset its values for the next entry (ADR-0102): a modal drops
    // the fields its previous answers revealed.
    reset: [];
}>();

// The whole subtree is walked because fields may sit inside layout containers
// (cards, stacks) rather than being direct children of the form. Each field
// type's initial value comes from the registry (ADR-0011 D6): the core field
// types register a resolver ("" for text, false for a checkbox, [] for a tags
// or checkbox list, {} for a key-value), and a host-registered custom field
// with its own resolver seeds its value the same way without a package change
// (ADR-0027 D1 widens the value to the compound array and object shapes).
type FieldValue = string | number | boolean | Array<string | number | boolean> | Record<string, string>;

const injectedRegistry = inject(registryKey, undefined);

/**
 * The ADR-0039 region this form sits in, if any.
 *
 * ADR-0070 D5 found why this has to exist. A re-evaluation was scoped to
 * `only: ["envelope"]` unconditionally, and a form inside a REGION is not in the
 * envelope: its nodes travel in the sibling `regions.<name>` prop. So the server
 * re-evaluated the schema correctly and answered with a payload the client never
 * asked for, and a conditional field inside a region never appeared. PRE-EXISTING
 * and unrelated to deferral — an eager region had the identical hole — and it
 * survived because no demo had ever put a reactive form in a region.
 *
 * The fix is the idiom `useOrielTableState` already ships for exactly this
 * (`scopedProps()`): read the enclosing region's name off the injection
 * `OrielRegion` provides, and address that instead of the envelope.
 */
const enclosingRegion = inject(orielRegionNameKey, undefined);
const deferred = useOrielDeferredRegistry();

/**
 * The position this page form is drawn at (the ADR-0048 amendment of
 * 2026-09-24), where it draws the answers to its own re-evaluations and keeps
 * what the reader sees when the page is rebuilt around it. A modal's form never
 * takes one, and neither does a form a host mounted by hand, whose nearest
 * position draws some other node: that one keeps the envelope transport.
 */
const injectedHold = props.reactive !== undefined && props.reactiveAction === undefined ? inject(orielNodeHoldKey, undefined) : undefined;
const hold = injectedHold !== undefined && injectedHold.drawn() === props.node ? injectedHold : undefined;

/**
 * What a re-evaluation names a form by, the server's rule read off the node
 * (`Form::reactiveScopeKey()`): its key, else a non-empty action, else the url
 * of its save that does not navigate (ADR-0068). Never a position.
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

function collectFieldData(node: OrielNode, into: Record<string, FieldValue>): void {
    const resolveDefault = activeRegistry.fieldDefault(node.type);
    const name = node.props?.name;

    if (resolveDefault && typeof name === "string") {
        // Cloned at the hand-off (ADR-0063 V3): useForm's live state is a
        // shallow spread of this object, so an uncloned compound default would
        // make the field's MODEL the wire node's own object.
        into[name] = deepCloneRow(resolveDefault(node, activeRegistry)) as FieldValue;
    }

    // A repeater owns every value beneath it (ADR-0043): its own key holds the
    // whole ordered array, and its expanded items plus its template carry field
    // names like `items.0.title` and `items.*.title`. Collecting those as flat
    // keys would put them in the submitted body beside the array, where Laravel
    // reads them as neither array elements nor anything else.
    // A create-option form (ADR-0046) rides its select's children, but it is a
    // DIFFERENT form: it submits to its own route and its fields belong to that
    // request, not this one. Collecting them here put a create form's `name`
    // into the parent's state and blanked the parent's own field of that name,
    // which is exactly what happened to the project form's title.
    // An option modal's fields are not this form's fields: they belong to a form
    // that opens over it (ADR-0046, ADR-0053 D2b), and both now ride slots.
    if (node.props?.createOption !== undefined || node.props?.editOption !== undefined) {
        return;
    }

    if (activeRegistry.ownsSubtreeState(node.type)) {
        return;
    }

    for (const child of node.children ?? []) {
        collectFieldData(child, into);
    }

    for (const region of Object.values(node.slots ?? {})) {
        for (const child of region) {
            collectFieldData(child, into);
        }
    }
}

/**
 * ADR-0048 D3: every live field's trigger modifiers, keyed by field name, read off
 * the same walk that collects the defaults.
 *
 * Keeping this here rather than in each field adapter is what makes the trigger
 * ONE decision instead of twelve. The form already walks its own subtree, so it
 * already knows which fields are live and how; an adapter only has to keep doing
 * what it already does (write on change, call validate on blur) and the form
 * decides what that means. The alternative touched every adapter and put v5's
 * three-way modifier logic in twelve places.
 */
interface LiveModifiers {
    onBlur: boolean;
    debounce: number | undefined;
}

function collectLiveModifiers(node: OrielNode, into: Map<string, LiveModifiers>): void {
    const name = node.props?.name;

    if (typeof name === "string" && node.props?.live === true) {
        const raw = node.props.liveDebounce;
        const debounce = typeof raw === "number" ? raw : typeof raw === "string" ? Number.parseInt(raw, 10) : undefined;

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
 * ADR-0068 D4: every field that TRIGGERS the non-navigating save, keyed by name,
 * read off the same walk.
 *
 * Deliberately the same shape as collectLiveModifiers above, and for the same
 * reason it gave: keeping the trigger here rather than in each adapter makes it
 * ONE decision instead of twelve. An adapter keeps doing exactly what it already
 * does (write on change, call validate on blur) and the form decides what that
 * means, so `savesOnChange()` reached every field type at once without a single
 * adapter changing.
 */
function collectSaveTriggers(node: OrielNode, into: Map<string, { onBlur: boolean }>): void {
    const name = node.props?.name;

    if (typeof name === "string" && node.props?.savesOnChange === true) {
        into.set(name, { onBlur: node.props.savesOnBlur === true });
    }

    // A create-option modal is a form of its OWN (the same boundary
    // collectLiveModifiers draws), so its fields never trigger this form's save.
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
    collectFieldData(node, names);

    return new Set(Object.keys(names));
}

const initialData: Record<string, FieldValue> = {};
collectFieldData(props.node, initialData);

// A prefill overrides the registry defaults for the fields it names, leaving any
// field it omits at its default (ADR-0018 D3). Both prefill modes land here, so
// literal data and fetched data seed a form identically (ADR-0065 D1).
//
// The cast is where the payload stops being arbitrary JSON and starts being form
// state. Nothing validates it against the schema on purpose: an omitted key keeps
// its field default and a key naming no field is inert, which is the tolerance
// the fetched mode has always had.
Object.assign(initialData, (props.prefill ?? {}) as Record<string, FieldValue>);

const method = (props.method ?? "post") as "post" | "put" | "patch" | "delete";
const form = useForm(method, props.action ?? "", initialData);

// The flat field names Inertia's defaults are keyed by, widened with every field
// registered later. After a successful submit Inertia rebuilds its defaults from
// `data()` unless onSuccess sets them, and `data()` NESTS a dotted name, so the
// key set lost `team.name` for a `team` the form holds nothing under and the next
// submit posted nothing for it (ADR-0104, found live).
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
// outgoing body (ADR-0026 D2), co-located here where the form already owns what
// the POST carries. transform only reshapes the request body, never the response
// handling, so the onSubmit close/keep-open lifecycle below stays untouched and a
// validation error keeps the modal open exactly as before. A construction-time
// guard in core rejects a field named after a selection key, so the spread can
// never shadow one.
// The same seam carries the opener's extras (ADR-0046). A create-option modal
// never also carries a selection, but both are folded into one transform rather
// than two so a later pairing cannot silently drop whichever was registered first.
// ADR-0048 D2, CLIENT SIDE: a field the schema no longer renders stops
// submitting. That is v5's behaviour (a hidden component is Arr::forget'd out of
// the dehydrated state) and here it has to be said explicitly, because Inertia
// deep-clones the defaults object at useForm() time and keys `data()` off THAT,
// so a field whose node has gone would otherwise keep posting its last value
// forever.
//
// The filter is applied only on a reactive form. On every other form nothing can
// vanish, so filtering would be a no-op that could still surprise: a prefill key
// naming something the walk does not treat as a field would start being dropped.
// Restricting it to the forms that need it keeps every existing form posting
// exactly what it posts today.
//
// This is a client-side courtesy, NOT the authority. The server never trusts it:
// D2's verdict is that the FormRequest scopes conditional rules itself, through
// Rule::excludeIf, because a payload is a payload whatever the client believed.
const shouldFilterToRenderedFields = props.reactive !== undefined;

/**
 * The submit body, from the form's own state. Named and shared rather than
 * inlined into transform() because the ADR-0068 non-navigating save sends THE
 * SAME BODY, and that identity is the whole of D1: the selection envelope, the
 * opener's extras and the rendered-field filter apply to both transports, so one
 * FormRequest validates both and the two cannot drift. Two copies of this would
 * be exactly the second state model D1 refused.
 */
/**
 * The part of the form's data a field this form draws holds. Inertia's form data
 * NESTS a dotted field name (`set(carry, key, ...)` in its useForm), so `team.name`
 * and `meta.code` arrive as objects, and a filter comparing top-level keys with
 * field names dropped every one of them: a reactive form never posted a dotted
 * field, and a relation container's fields not at all (ADR-0104). The filter
 * looks into an object that holds a drawn field and keeps only what is drawn.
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

function bodyFrom(data: Record<string, unknown>): Record<string, unknown> {
    let body = data;

    if (shouldFilterToRenderedFields) {
        body = pickRendered(body, collectFieldNames(props.node));
    }

    return { ...body, ...(props.selection?.() ?? {}), ...(props.submitExtras ?? {}) };
}

if (props.selection !== undefined || props.submitExtras !== undefined || shouldFilterToRenderedFields) {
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

// The shared ADR-0035 Part B messages, resolved once in setup because
// orielErrorMessages() reads the page props and cannot run from a callback.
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
 * request leaves (ADR-0043 N2). A repeater snapshots the order its items are in
 * here, because the server will key each per-item error by the index it received
 * and the reader is free to reorder afterwards. They run for the wizard's submit
 * too, since that routes through this same handler.
 */
const beforeSubmit: Array<() => void> = [];

/**
 * Runs before ANY request that can come back carrying this form's error keys,
 * not only the final submit (ADR-0043 amendment).
 *
 * A repeater's callback records the order its rows are in, and an index-keyed
 * error is unroutable without it. A Precognition round trip returns exactly
 * those keys, so a wizard step gating on `tasks.0.name` used to block correctly
 * and then draw the message nowhere at all: the array had been sent, but no
 * snapshot said what order it went in.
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
 * ADR-0048 D1: posts the form's current state so the server can rebuild the
 * schema, and patches the result in.
 *
 * It is an ORDINARY INERTIA VISIT, which is the load-bearing property rather
 * than an implementation detail. It means the response is the page's own
 * `envelope` prop, so ADR-0039 R3's verified guarantees apply for free: the
 * client's dotted-key deep merge leaves sibling props alone, `router.post`
 * hardcodes `preserveState: true` so a sibling input keeps what the reader typed,
 * and the same-component swap patches rather than remounts. It also means this
 * call is NOT a member of the non-visit seam and needs no entry in its allowlist,
 * because the seam exists for requests that bypass the router and this one does
 * not.
 *
 * `preserveErrors: true` for the reason ADR-0039 R4 found the hard way: Laravel
 * shares `errors` through Inertia::always(), so a partial resolves it from a
 * session whose flashed bag a failing submit already consumed, and the client's
 * shallow prop spread then writes that empty object over live validation
 * messages. Without this, typing in a reactive field after a failed submit would
 * silently wipe the form's errors.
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

    // The body and the loaded set are read when the round trip leaves, not
    // when it is asked for: it may wait its turn behind another form's. The
    // loaded set rides along, so a section this form already holds comes back
    // filled rather than withheld again (ADR-0099 D6).
    if (hold !== undefined) {
        postScoped(() => reactiveBody(name), () => orielLoadedHeaders(deferred), name);

        return;
    }

    const body = reactiveBody(name);

    const only = [enclosingRegion === undefined ? "envelope" : orielRegionPropPath(enclosingRegion)];

    // With no position to draw an answer at, the re-evaluation rebuilds the
    // whole scope, so it supersedes a follow-up in flight whose older response
    // would otherwise land after it (ADR-0099), and carries the page's query so
    // a sorted table in that scope keeps its order (ADR-0099 review, finding 6).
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
            // The endpoint is POST-only and exists to rebuild THIS page, so the
            // browser's location must stay the page's own URL. Without this the
            // visit made `{page}/_oriel/reactive` the location, and every request
            // after it carried that as its Referer: Laravel's ValidationException
            // redirects to previous(), which prefers the Referer, so a FAILED submit
            // of a reactive form GET-followed a POST-only route and rendered a 405
            // where the reader expected the messages (ADR-0048 amendment, 2026-09-03,
            // found by ADR-0073's demo, the first to exercise that failure path).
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
 * A page form's round trip for ITSELF (the ADR-0048 amendment of 2026-09-24):
 * the payload names this form, the server hands the state to it alone and
 * answers under the form scope prop, and the answer is drawn at this form's own
 * position. The envelope is left exactly as it was, so no other form on the page
 * is rebuilt from its defaults and no table beside it queries again.
 *
 * Async, so neither side interrupts the other: a keystroke here never cancels a
 * sort the reader started beside the form, and that sort never cancels this.
 * Answers are drawn in the order they were asked, never older over newer; a
 * follow-up's answer is ordered with the rest, and the newer answer that
 * supersedes it carried the same loaded set, so the section it asked for still
 * arrives. The submit supersedes a re-evaluation still in flight and waits for
 * it to finish rather than cancelling it (submitAfterRoundTrips()).
 */
let scopedSent = 0;
let scopedDrawn = 0;
const scopedReevaluations = new Set<() => void>();

/**
 * The fields whose re-evaluation someone ELSE cancelled, owed until the next
 * response. The lane keeps page forms from cancelling each other, but any other
 * visit to another path still cancels what is in flight (a modal's round trip,
 * another form's submit), and left alone this form's conditions would answer for
 * an older state until the reader touched it again. Owed by field, so a hook's
 * round trip is sent again for its own field even when a later round trip naming
 * none was sent after it (review finding 3). Sent through the lane, so a round
 * trip sent again can never cancel another.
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
// redraws the form. A follow-up is never superseded, because a hold waits on one.
let submittedThrough = 0;

/**
 * `reevaluating` is the field a re-evaluation was sent for (null for one naming
 * none); undefined marks a follow-up, whose bookkeeping is the registry's. The
 * round trip goes through the page's lane (the registry's `roundTrip`), one at a
 * time across every page form, and a re-evaluation waiting its turn is replaced
 * by a newer one for the same field.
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
            // Drawn as the page updates rather than on success, because the page
            // update is what every other reader of the response watches: a hold
            // counting its section's arrival reads the response in the same flush,
            // and on success it would read the section as still withheld and drop
            // the submit. Inertia skips this for an answer that lands after the
            // reader has left the page, which is exactly when it must not draw.
            onBeforeUpdate: (page) => {
                const answer = (page?.props as Record<string, unknown> | undefined)?.[FORM_SCOPE_PROP];

                // A form that has left its position draws nothing there: the
                // position now draws some other node (the review's second pass).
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

        // A visit Inertia starts calls onStart before router.post returns. One
        // that did not start (an onBefore or an inertia:before listener prevented
        // it) fires nothing at all, not even onFinish, so the lane moves on here
        // or it would wait for the rest of the page's life (the review's second
        // pass). A follow-up that never left is not coming, so it says so.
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

/** This form's round trips outside the page's lane (a modal's, the envelope's) still on the server. */
const roundTripsInFlight = ref(0);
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
            // this names and to no other (the ADR-0048 amendment of 2026-09-24).
            [REACTIVE_FORM]: reactiveNameOf(props.node),
            ...(enclosingRegion === undefined ? {} : { [REACTIVE_REGION]: enclosingRegion }),
        },
    } as unknown as Parameters<typeof router.post>[1];
}

/**
 * How a withheld container inside this page form fetches its content
 * (ADR-0103): the same re-evaluation a live field sends, naming no field, so
 * the page builds that content against what the reader has entered. A plain
 * reload would rebuild this form from its defaults, so a condition inside the
 * arriving content would read the defaults and the fields the reader's own
 * state had revealed would vanish. The registry owns the scope, the loaded set
 * and the bookkeeping; this owns only the transport, and it supersedes nothing,
 * because it IS the follow-up.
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
        // A follow-up never interrupts a visit the reader started (ADR-0099),
        // and a sync visit interrupts every sync visit in flight (review F2).
        async: true,
        preserveState: true,
        preserveScroll: true,
        preserveErrors: true,
        preserveUrl: true,
    });
}

/**
 * A MODAL'S round trip (ADR-0102): the same state, posted to the same endpoint,
 * naming the action, and answered under the action scope prop alone.
 *
 * Scoped that narrowly for what it must leave alone. Asking for the envelope
 * would rebuild every page form with none of its own state, so under a
 * click-through modal the page form the reader can still see would lose the
 * fields its own state had revealed; asking only for the action keeps the
 * envelope exactly as it was. The page, in turn, never hands this state to a
 * page form. So neither side's round trip can reach into the other's.
 *
 * No deferred follow-up is superseded and no loaded set is sent, because the
 * answer builds no deferred node. The location and the errors are preserved
 * for the reasons the page form's round trip gives above.
 */
function reevaluateModal(url: string, name: string | null, action: string): void {
    const body = {
        [REACTIVE_KEY]: {
            state: form.data() as Record<string, unknown>,
            updated: name,
            [REACTIVE_ACTION]: action,
            ...(props.reactiveRegion === undefined ? {} : { [REACTIVE_REGION]: props.reactiveRegion }),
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
        onSuccess: (page) => {
            const scope = (page.props as Record<string, unknown>)[ACTION_SCOPE_PROP];

            emit("reevaluated", typeof scope === "object" && scope !== null ? (scope as OrielNode) : null);
        },
    });
}

// A modal that opens holding values it did not render with (a fetched or a
// literal prefill) re-evaluates once as it mounts, so its conditions read those
// values rather than the literal defaults its first paint was built from. A
// page form never needs this: an edit screen's values are filled server side
// before it serializes.
function reevaluateHeldValues(): void {
    if (props.reactiveAction !== undefined && Object.keys(props.prefill ?? {}).length > 0) {
        reevaluate(null);
    }
}

onMounted(reevaluateHeldValues);

// A debounced re-evaluation still waiting when the form goes away, or when its
// own submit starts, is dropped: after a close it would rebuild a scope nothing
// reads, and during a submit its visit would interrupt the submit's own, so the
// server could commit while the client dropped the answer (found by the ADR-0102
// refuter; page forms shared the missing clear). The submit carries the latest
// values anyway.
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
 * What a live field's change means, per ADR-0048 D3 and v5's three modifiers.
 *
 * A bare `live()` fires here on every keystroke (v5's `wire:model.live`), a
 * `live(debounce:)` fires here after the delay (`wire:model.live.debounce.500`),
 * and a `live(onBlur:)` does not fire here at all: it fires from validate(),
 * which is what the adapters already call on blur (`wire:model.live.blur`).
 */
function onLiveChange(name: string): void {
    // A field inside a collection ITEM may carry an index the server has never
    // emitted, because the reader added that row with no round trip (ADR-0043 N1). Its
    // modifiers live under the template's wildcard name, so that is the fallback:
    // without it a live() field in an added row silently did nothing, which is how a
    // per-row conditional came to work in the first row and nowhere else. The bare
    // variant is LAST (ADR-0064): only a simple() template registers a bare-wildcard
    // name, so it hits nothing anywhere else.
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
 * The ADR-0068 non-navigating save.
 *
 * COALESCED RATHER THAN GUARDED, and the difference is a lost update. An
 * in-flight guard that simply drops the second call is right for a poll
 * (ADR-0059 D2, `orielPoll`'s own `if (poll.inFlight) return`), because a skipped
 * refresh costs nothing and the next tick will fetch the same thing. It is wrong
 * here: a reader who flips two toggles quickly would have the second one dropped
 * on the floor with nothing to say so. So a call arriving mid-flight sets a flag
 * and re-fires once, and because the body is read from the form's state AT SEND
 * TIME, the re-fire carries the latest values rather than a replay of the ones
 * that were queued. Last write wins, and no write is lost.
 */
const saving = ref(false);
let savePending = false;

/**
 * The values the SERVER is known to hold, so a refused change can be put back.
 *
 * Seeded from `initialData` rather than from `form.data()`, and that is the more
 * correct baseline as well as the cheaper one: `initialData` IS the creation-time
 * state, prefill included, which on an edit surface is the record itself because
 * fill() has already written each value through fillDefault by then. Reading it
 * back out of the form at setup would ask the form a question it was just given
 * the answer to.
 *
 * Advanced only when a save is ACCEPTED, so it always holds what the server is
 * known to hold. A field revealed later by a reactive round trip has no entry here
 * until its first successful save, and rollBack() skips what it does not know
 * rather than guessing a value for it.
 *
 * Without this, a refused save left the reader looking at their own change: the
 * toggle stayed on while the record said off, which is a lie the reader then acts
 * on. It is the same discipline the ADR-0033 cell edit has, where an optimistic
 * cell rolls back on any failure.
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

    // The same hook a submit runs, for the same reason (ADR-0043 N2): a repeater
    // has to snapshot the order its rows are in at the moment the request leaves,
    // because the server keys a per-item error by the index it received.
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

            // An accepted save is a fresh verdict on everything it carried, so the
            // errors those keys were a verdict ABOUT are retired, exactly as
            // retireVerdict does on an edit. Scoped to what was sent rather than
            // clearing the bag, because clearErrors() with no arguments clears all
            // of it and another field's failure is still true.
            const answered = Object.keys(sent).filter((key) => key in form.errors);

            if (answered.length > 0) {
                (form.clearErrors as (...fields: string[]) => void)(...answered);
            }

            // What the SERVER decided, written back over the named fields only
            // (the apply-button shape). Never the whole state: the reader may have
            // typed into another field while this was in flight, and re-asserting
            // everything would discard those keystrokes. Same rule, same reason,
            // as ADR-0048's reactiveWrites.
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

        // Everything else speaks the shared ADR-0035 Part B vocabulary, which now
        // has a word for a refusal. `fatal` stays silent by design.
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
 *
 * Scoped by the SAME rule the success patch uses, and for the same reason: a field
 * whose current value no longer matches what was sent has been typed into since the
 * request left, and restoring it would discard those keystrokes. So only the
 * untouched ones go back.
 */
function rollBack(sent: Record<string, unknown>): void {
    for (const [name, value] of Object.entries(sent)) {
        if (! (name in committed)) {
            continue;
        }

        if (JSON.stringify(fields[name]) === JSON.stringify(value)) {
            fields[name] = committed[name];
        }
    }
}

/**
 * What a save-triggering field's change means (ADR-0068 D4), the exact shape
 * onLiveChange draws for `live()`: a bare `savesOnChange()` commits here, and
 * `savesOnChange(onBlur: true)` does not fire here at all — it fires from
 * validate(), which is what the adapters already call on blur.
 */
function onSaveChange(name: string): void {
    const trigger = saveTriggerFor(name);

    if (trigger === undefined || trigger.onBlur) {
        return;
    }

    saveForm();
}

/**
 * The three-name lookup both trigger maps share, so a field inside a collection
 * item resolves through its template's wildcard name (ADR-0043 N1, ADR-0064): the
 * reader may have added that row with no round trip, so its concrete index was
 * never emitted and only the template name is registered.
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
 * THE ERRORS NOTHING ON THIS PAGE CAN DRAW (ADR-0074).
 *
 * The contract this closes is stated in the forms documentation: "a form may
 * never hide a validation failure". A reader who submits, is refused, and finds
 * no message anywhere has no way forward, and until this notice existed that was
 * a reachable state rather than a hypothetical: an error keyed to a field the
 * schema does not render was drawn NOWHERE, and the DOM could not tell that
 * apart from a 422 onto the visible fields alone (ADR-0073 D8, where a browser
 * suite stayed green under a mutant that produced exactly this).
 *
 * WHICH KEYS COUNT. A key is placeable when some field on the page answers for
 * it, under the same fold the form context applies: its own name, or a dotted
 * descendant of it. That single rule draws the two boundaries this notice needs.
 * A key with a field is left to that field. A key under a COMPOUND field's name
 * is left to the compound field, which is what keeps this notice off the
 * removed-repeater-row case the collection already owns with its own wording
 * (ADR-0043 amendment 2): `lines` is placeable, so `lines.4.hours` is too, and
 * the collection decides whether it becomes a removed-row notice.
 *
 * WHAT IT SAYS. The chrome sentence, then the SERVER'S OWN messages verbatim.
 * It invents no field label, because the field it would name is the one thing
 * this situation guarantees is not on screen; the server's message is the only
 * honest description of the failure available here.
 */
const placeableNames = computed<readonly string[]>(() => [
    ...collectPlaceableNames(props.node.children ?? [], activeRegistry),
    // A withheld section's fields will be drawn when it returns (ADR-0103).
    ...parkedNames.value,
]);

/**
 * WHY THIS IS SCOPED TO THIS FORM'S OWN SUBMIT, and it is not a refinement.
 *
 * Inertia's error bag is the PAGE's, and a form that sets no errorBag reads the
 * same object every other form on the page reads. So a page holding two forms
 * (the reactive demo holds exactly two) would have the second one report the
 * first one's failure as unplaceable, because it genuinely is unplaceable
 * THERE — every key of a sibling form is a key this form has no field for. The
 * notice would then fire on the form the reader never touched, which is worse
 * than the silence it replaces.
 *
 * The truthful predicate is therefore not "this bag holds a key I cannot draw"
 * but "the answer to MY submit holds a key I cannot draw", and only the form
 * that submitted knows which of those it is. `onError` is where Inertia says so.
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
    // child that actually changed announces itself here (ADR-0053 D4).
    liveChanged: (name) => {
        onLiveChange(name);
        onSaveChange(name);
    },
    errorFor: (name) => (form.errors as Record<string, string | undefined>)[name],
    // Aggregates a compound field's own error with any dotted child errors
    // Laravel emits (tags.1, settings.apiKey), so a child-key failure surfaces
    // under the one field (ADR-0027 D2). A scalar field has no children, so this
    // returns just its own error.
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
    // the messages alone are not enough to place them (ADR-0043 amendment).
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
    // Every validate-only request carries the guard, so a status the
    // precognition client cannot route (419, 429, a dead network) is classified
    // and reported instead of rejecting a promise nobody holds. ADR-0041 left
    // this floating; ADR-0035 Part B is what it now speaks.
    validate: (name) => {
        runBeforeSubmit();

        // Beside a submit in flight a validate is a request that can finish after
        // it (see afterValidation), and the submit's own answer validates all.
        if (!form.processing) {
            form.validate(name, countedGuard() as Parameters<typeof form.validate>[1]);
        }

        // The blur half of ADR-0048 D3. An adapter calls this on blur when the
        // field is live, so this is exactly where `live(onBlur: true)` belongs;
        // the keystroke and debounce variants have already fired from setValue,
        // and re-firing here would double every one of them.
        if (liveTriggerFor(name)?.onBlur === true) {
            reevaluate(name);
        }
    },
    /**
     * WHAT LEAVING A FIELD MEANS (ADR-0068 D4). Two features want this event and
     * each has its own rule, so both rules live here rather than in six templates.
     *
     * `live()` in any of its forms validates on blur, which is exactly what
     * `@blur="live && validate()"` did in each adapter before this existed; that
     * condition is now this first branch, unchanged in effect.
     *
     * `savesOnChange(onBlur: true)` commits. It needed this seam because it has no
     * other way in: an adapter's blur handler was gated on `live`, so a field that
     * saves on blur without being live saw no blur at all.
     */
    blurred: (name) => {
        if (liveTriggerFor(name) !== undefined) {
            context.validate(name);
        }

        if (saveTriggerFor(name)?.onBlur === true) {
            saveForm();
        }
    },
    // The step gate (ADR-0041). `only` overrides the client's accumulated
    // `touched` set, which is what makes a step's request the step's own rather
    // than the union of everything the reader has blurred so far.
    //
    // `settled` is how the third outcome is detected at all: onFinish runs in a
    // `finally`, so it always fires and always AFTER whichever of the two
    // handlers ran. Reaching it with neither having run means the response was
    // not a 204 and not a 422, and per rule 9 that has to be classified rather
    // than silently read as a failed validation.
    onBeforeSubmit: (callback) => {
        beforeSubmit.push(callback);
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
                // The guard's own disarm composes with the gate's third-outcome
                // detection rather than replacing it: the gate says the step could
                // not be checked, the guard says why when the status survived.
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
 * ADR-0048: reconciles the form to a schema that has just changed shape.
 *
 * Two things have to happen when a re-evaluation patch lands, and neither is
 * optional.
 *
 * A REVEALED field needs registering, not just rendering. Inertia deep-clones the
 * object handed to useForm() and keys `data()` off that clone, so a key written
 * onto the proxy afterwards is reactive and visible in the DOM and still absent
 * from every submitted body. `form.defaults()` with an object is the one API that
 * widens that key set, so a field that appears is registered through it and then
 * seeded from its own registry default (or from the value a $set wrote, which
 * arrives as that field's `default` prop).
 *
 * A VANISHED field's VERDICT has to go with it. This is the owner-death case the
 * bag doctrine already names, and until now only item collections could reach it:
 * `claimOrphans` drops a removed repeater row's keys, and there was no equivalent
 * for a plain field, because until this record no plain field could disappear. A
 * message left behind has no owner the reader can see, which is precisely the
 * state ADR-0043 amendment 2 was written about: it keeps a wizard step and a tab
 * marked as erroring and paints an invalid treatment on nothing.
 *
 * Nothing here resurrects a verdict on re-show. The keys are dropped, not
 * remembered, so a field that comes back comes back clean and only a fresh
 * response can mark it again.
 */
const liveModifiers = computed(() => {
    const modifiers = new Map<string, LiveModifiers>();
    collectLiveModifiers(props.node, modifiers);

    return modifiers;
});

/** ADR-0068 D4: the save triggers, beside the live modifiers they mirror. */
const saveTriggers = computed(() => {
    const triggers = new Map<string, { onBlur: boolean }>();
    collectSaveTriggers(props.node, triggers);

    return triggers;
});

/**
 * The keys of every withheld container inside this form (ADR-0103), read off
 * the node, which names each one whether or not its placeholder has entered
 * the viewport. An option modal is a form of its own and keeps its own.
 */
function collectWithheldKeys(node: OrielNode, into: Set<string>): void {
    // A table is asked for by its id, the key its own follow-up names (review F11).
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
 * ADR-0103: the field names each deferred container held when it last arrived.
 * Every full response withholds a container again (ADR-0099 D3), the redirect
 * after a failed submit among them, and its fields are then PARKED rather than
 * gone: the form keeps their values and their verdicts, counts them as
 * placeable, and does not re-seed them when the container returns, so a 422 on
 * a field inside it is still drawn beside that field once it is back.
 */
const namesInside = shallowReactive(new Map<string, readonly string[]>());

// Every keyed node that arrives is recorded, because a loaded deferred
// container carries no marker saying it defers. Nodes sharing a key are
// recorded together, and a key withheld on this response keeps what it last
// held: another node that happens to share it must not replace those names
// (review F7).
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
        collectFieldData(node, revealed);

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
 * Whether a node the page built for this position disagrees with what the reader
 * holds (the ADR-0048 amendment of 2026-09-24): a field the reader sees that it
 * would not draw, or a field both draw whose seed is not the reader's value. A
 * rebuild this form did not ask for is serialized from the form's seed, so this
 * is exactly "the reader has moved the form away from what the page would draw".
 * A field inside a container either node withholds is parked, not missing or
 * changed (ADR-0103 D4), and a field that appears is an arrival, not a
 * disagreement.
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

    collectFieldData(next, seeds);

    const parkedNow = parkedNames.value;

    // Only a field the reader sees now: a parked one arriving keeps the reader's
    // value over its seed by design (ADR-0103 D4). Read off the form by the
    // field's own name, since the form's data nests a dotted one.
    return [...renderedFields].some(
        (name) =>
            !parkedNow.has(name) &&
            Object.prototype.hasOwnProperty.call(seeds, name) &&
            Object.prototype.hasOwnProperty.call(fields, name) &&
            JSON.stringify(fields[name]) !== JSON.stringify(seeds[name]),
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
    // form is unmounted (review finding 2).
    if (next.type !== "form" || reactiveNameOf(next) !== reactiveNameOf(props.node)) {
        return false;
    }

    if (!divergesFrom(next)) {
        return false;
    }

    queueMicrotask(() => reevaluate(null));

    return true;
});

// ADR-0041 S1: a lone wizard child owns the submit. The core refuses steps()
// beside schema(), so for an action modal this is a guarantee rather than a
// guess; for a page form it is the shape the author wrote.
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
// mid-submit (ADR-0018 amendment A1/A5). A page form injects nothing here and
// keeps its prior behaviour, which is the presentation-agnostic property: one
// handler and one form serve both a page and a dialog with no branching.
const modal = inject(orielModalKey, null);

// A submit waiting on a Precognition validate (afterValidation, below). The
// button says so; left enabled, a second press sent a second submit when the
// validate landed (the ADR-0105 review's F2).
const waitingToSubmit = ref(false);

if (modal) {
    watchEffect(() => {
        modal.processing.value = form.processing || waitingToSubmit.value;
    });
}

const reloadScope = useOrielReloadScope();

/**
 * THE PRE-ARRIVAL SEND (ADR-0103), decided as a HOLD. A request carrying this
 * form's body, the submit or the ADR-0068 save that sends the same body, waits
 * until every withheld container inside the form has arrived, and asks for any
 * that has not been asked for yet, since one below the fold or in a closed tab
 * would otherwise never be. Sent early it would post none of those fields, so
 * the server's rules would fail a required one the reader never saw, and on an
 * edit screen they hold the record's values. Carrying the loaded set so the
 * server skipped those rules was refused: a client could then name any section
 * to skip its validation. The server stays strict either way; this only stops
 * the client sending what it knows is incomplete.
 *
 * A follow-up that fails leaves the hold dropped with nothing sent, the reader
 * having seen Inertia's own error, and the next press asks again. One that
 * cannot be asked at all (the attempt cap, or no page) sends at once and lets
 * the server answer.
 */
const holding = ref(false);
const heldSends = new Set<() => void>();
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

    if (send) {
        for (const run of sends) {
            run();
        }
    }
}

function sendWhenArrived(send: () => void): void {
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
// this response revealed for the first time, a nested one among them (review
// F6). Asking again on the cancel itself raced the visit that cancelled it
// (review F2).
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
// shown nowhere while a hidden panel waits for a viewport it never enters
// (review F3).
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

// ADR-0093. Which button was pressed, read by onSuccess below. It is a plain
// ref rather than anything on the modal context because BOTH ends live here:
// the click handler sets it before the native submit event fires, and the
// success handler forty lines down is the only reader. `keepOpen` on the modal
// stays what it is — a property of the MODAL, snapshotted at provide time and
// therefore all-or-nothing — and this is the per-SUBMIT sibling it could never
// be.
const keepOpenThisSubmit = ref(false);

function onSubmit(): void {
    supersedeReevaluations();
    sendWhenArrived(submitAfterRoundTrips);
}

/**
 * Laravel saves the whole session at the end of every request, so a round trip
 * the submit abandoned on the client still ran on the server and, finishing
 * after the submit, overwrote the errors or the notice the submit had flashed
 * for its redirect: measured live, a refusal vanished on 2 of 5 clicks that
 * left a live(onBlur) field (ADR-0104 rule 6). So the submit waits for this
 * form's round trip in flight, whose answer it has already superseded, and a
 * page form's submit takes the page's lane, so no form's round trip runs
 * beside it either.
 */
function submitAfterRoundTrips(): void {
    // Again as it leaves: a held submit may have waited out re-evaluations asked
    // meanwhile, and it carries the latest values anyway.
    supersedeReevaluations();

    if (hold !== undefined && deferred !== undefined) {
        deferred.roundTrip(laneOwner, "submit", submitNow);

        return;
    }

    if (roundTripsInFlight.value === 0) {
        submitNow();

        return;
    }

    const stop = watch(roundTripsInFlight, (count) => {
        if (count === 0) {
            stop();
            submitNow();
        }
    });
}

/**
 * A Precognition validate is a request too, and one finishing on the server
 * after the submit saved the session over the refusal the submit had flashed,
 * as a re-evaluation did (ADR-0048 D8). So the submit waits for the validate in
 * flight, and drops the one still waiting out the validator's debounce, which
 * would otherwise leave after it. Resetting the timeout is the one public door
 * to the validator's cancel.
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

onBeforeUnmount(() => {
    dropWaiting?.();
    dropWaiting = null;
});

/**
 * A submit waiting on a validate is already on its way, with the values it will
 * read as it leaves, so another press adds nothing and is released at once.
 */
function submitNow(done: () => void = () => {}): void {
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

    // A fresh submit retires the previous one's verdict (ADR-0074). Left set, a
    // notice from an earlier failure would sit above a form that has since been
    // answered differently.
    answeredOwnSubmit.value = false;

    let started = false;

    form.submit({
        preserveScroll: true,
        onStart: () => {
            started = true;
        },
        onFinish: () => {
            done();
        },
        onError: () => {
            answeredOwnSubmit.value = true;
            keepOpenThisSubmit.value = false;
        },
        onSuccess: () => {
            answeredOwnSubmit.value = false;

            const another = keepOpenThisSubmit.value;
            keepOpenThisSubmit.value = false;

            // Reported before the close decision so it runs under keepOpen too
            // (ADR-0040 T2): a create-another loop that also deselects still
            // deselects, and the modal stays open.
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
          after it. A modal fills that slot with its extraModalFooterActions,
          which is v5's submit-then-extras order (ADR-0040 M3); a page form
          leaves it empty and the row renders as the single button it always was.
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
              A SECOND SUBMIT on this same form, not an action (ADR-0093). v5
              builds it as `makeModalSubmitAction('createAnother')`, which
              re-enters the same mounted action with one extra argument, so it
              shares the schema, the validation and the handler and differs only
              in what happens after success. Here it differs only in a local ref
              this component's own onSuccess reads, which is why nothing about
              it crosses the modal: the button at this line and the decision
              that reads it are forty lines apart in one file.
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
