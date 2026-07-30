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
import { useForm } from "@inertiajs/vue3";
import { computed, inject, provide, watchEffect } from "vue";
import { toast } from "vue-sonner";
import { Button } from "@/components/ui/button";
import type { OrielFormContext } from "@/composables/orielForm";
import { orielFormKey, orielWizardHostKey } from "@/composables/orielForm";
import { messageFor, orielErrorMessages } from "@/composables/orielErrors";
import { orielModalKey } from "@/composables/orielModals";
import type { SelectionPayload } from "@/composables/orielSelection";
import { precognitionGuard } from "@/lib/precognition";
import type { OrielNode } from "@/protocol";
import { defaultRegistry, registryKey } from "@/registry";

const props = withDefaults(
    defineProps<{
        node: OrielNode;
        action?: string;
        method?: string;
        submitLabel?: string;
        id?: string;
        resetOnSuccess?: boolean;
        // Initial field values that override the registry defaults, used when a
        // modal seeds the form from a fetch (ADR-0018 D3). Keyed by field name.
        prefill?: Record<string, string | number | boolean>;
        // A bulk form modal (ADR-0026 D2) supplies the selection envelope getter
        // merged into the submit body; a page or single-record form omits it.
        selection?: () => SelectionPayload;
        // Extra body fields the form's opener needs on the submit (ADR-0046:
        // the create-option correlation token a select minted). Merged through
        // the same transform as the selection, and never a rendered field.
        submitExtras?: Record<string, unknown>;
    }>(),
    { submitLabel: "Submit", method: "post" },
);

// The whole subtree is walked because fields may sit inside layout containers
// (cards, stacks) rather than being direct children of the form. Each field
// type's initial value comes from the registry (ADR-0011 D6): the core field
// types register a resolver ("" for text, false for a checkbox, [] for a tags
// or checkbox list, {} for a key-value), and a host-registered custom field
// with its own resolver seeds its value the same way without a package change
// (ADR-0027 D1 widens the value to the compound array and object shapes).
type FieldValue = string | number | boolean | Array<string | number | boolean> | Record<string, string>;

const injectedRegistry = inject(registryKey, undefined);
const activeRegistry = injectedRegistry?.value ?? defaultRegistry();

function collectFieldData(node: OrielNode, into: Record<string, FieldValue>): void {
    const resolveDefault = activeRegistry.fieldDefault(node.type);
    const name = node.props?.name;

    if (resolveDefault && typeof name === "string") {
        into[name] = resolveDefault(node) as FieldValue;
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
    if (node.props?.createOption !== undefined) {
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

const initialData: Record<string, FieldValue> = {};
collectFieldData(props.node, initialData);

// A fetched prefill overrides the registry defaults for the fields it names,
// leaving any field it omits at its default (ADR-0018 D3).
Object.assign(initialData, props.prefill ?? {});

const method = (props.method ?? "post") as "post" | "put" | "patch" | "delete";
const form = useForm(method, props.action ?? "", initialData);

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
if (props.selection !== undefined || props.submitExtras !== undefined) {
    const selection = props.selection;
    const extras = props.submitExtras;

    form.transform((data) => ({ ...data, ...(selection?.() ?? {}), ...(extras ?? {}) }));
}

// The one live-validation debounce for the whole form; a live field just
// asks the form to validate on blur or change and Inertia handles timing.
form.setValidationTimeout(600);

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

const context: OrielFormContext = {
    value: (name) => fields[name],
    setValue: (name, value) => {
        fields[name] = value;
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
        form.validate(name, precognitionGuard(reportPrecognitionFailure) as Parameters<typeof form.validate>[1]);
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
        const guard = precognitionGuard(reportPrecognitionFailure);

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

// ADR-0041 S1: a lone wizard child owns the submit. The core refuses steps()
// beside schema(), so for an action modal this is a guarantee rather than a
// guess; for a page form it is the shape the author wrote.
const wizardOwnsSubmit = computed(
    () => props.node.children?.length === 1 && props.node.children[0]?.type === "wizard",
);

provide(orielWizardHostKey, {
    ownsSubmit: wizardOwnsSubmit,
    submitLabel: computed(() => props.submitLabel),
    processing: computed(() => form.processing),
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

if (modal) {
    watchEffect(() => {
        modal.processing.value = form.processing;
    });
}

function onSubmit(): void {
    runBeforeSubmit();

    form.submit({
        preserveScroll: true,
        onSuccess: () => {
            // Reported before the close decision so it runs under keepOpen too
            // (ADR-0040 T2): a create-another loop that also deselects still
            // deselects, and the modal stays open.
            modal?.succeeded?.();

            if (modal && !modal.keepOpen) {
                modal.close();

                return;
            }

            if (props.resetOnSuccess) {
                form.reset();
            }
        },
    });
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
        <div v-if="!wizardOwnsSubmit" class="flex flex-wrap items-center gap-2">
            <Button type="submit" class="w-fit" :disabled="form.processing">
                {{ submitLabel }}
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
