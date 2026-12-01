import { inject, type Ref } from "vue";
import { toast } from "vue-sonner";
import { argumentsPayload, fireOrielAction, type OrielActionProps, stateCall } from "@/composables/orielAction";
import { messageFor, orielErrorMessages } from "@/composables/orielErrors";
import { orielFormKey } from "@/composables/orielForm";
import { postFormSave } from "@/lib/formSave";
import { pushInlineBag } from "@/lib/inlineBag";
import { stringifyJson } from "@/lib/json";

export const ITEM_KEY = "_oriel_item";

/** What an item action needs of the collection; methods, so a typed row list is accepted. */
interface ItemActionCollection {
    snapshot(): void;
    committedRows(): unknown[];
    applyAnswer(next: readonly unknown[]): void;
}

/**
 * Posts an item action to its own handler: `{ _oriel_item: {field, index, state},
 * _oriel_arguments }`, then applies the JSON answer over the enclosing form, as a form's own
 * non-navigating save does. One request per field at a time. Shared by the repeater and the
 * builder.
 */
export function useItemActions(options: {
    field: () => string;
    disabled: () => boolean;
    collection: ItemActionCollection;
}): { fire: (props: OrielActionProps, processing: Ref<boolean>, position: number, onHalted?: () => void) => Promise<void> } {
    const parent = inject(orielFormKey, undefined);
    const failureMessages = orielErrorMessages();
    let inFlight = false;

    async function fire(props: OrielActionProps, processing: Ref<boolean>, position: number, onHalted?: () => void): Promise<void> {
        if (props.writesState !== undefined) {
            if (!options.disabled()) {
                parent?.callAction?.(props.writesState, { field: options.field(), index: position });
            }

            return;
        }

        // A closure on the page's call route: a visit carrying the form's state, the field and the item (core ADR-0172).
        if (props.postsState === true) {
            if (!options.disabled()) {
                // The order the call leaves in, so an error keyed by an index reaches the item that held it.
                parent?.clearErrors(parent.errorKeysFor(options.field()));
                options.collection.snapshot();
                fireOrielAction(props, processing, undefined, onHalted, stateCall(props, parent, { field: options.field(), index: position }));
            }

            return;
        }

        if (inFlight || options.disabled() || props.action === undefined) {
            return;
        }

        inFlight = true;
        processing.value = true;

        const field = options.field();

        // Errors already in the bag were read against the order of the submit that raised them,
        // and taking a new snapshot would read them against this one, so this field's are retired
        // first.
        parent?.clearErrors(parent.errorKeysFor(field));

        // The order the request leaves in, so a 422 keyed by an index reaches the item that held
        // it.
        options.collection.snapshot();

        const sent = options.collection.committedRows();
        const sentJson = stringifyJson(sent);
        const body = {
            [ITEM_KEY]: { field, index: position, state: sent },
            ...argumentsPayload(props.arguments),
        };

        try {
            const response = await postFormSave(props.action, props.method ?? "post", body);

            pushInlineBag(response.oriel);

            if (response.ok) {
                parent?.clearErrors(parent.errorKeysFor(field));

                for (const [name, value] of Object.entries(response.state ?? {})) {
                    if (name !== field) {
                        parent?.setValue(name, value);

                        continue;
                    }

                    // An answer about the list as it was sent: a list the reader changed since
                    // (reordered, typed, added, removed) is theirs, and the answer is not applied.
                    if (Array.isArray(value) && stringifyJson(options.collection.committedRows()) === sentJson) {
                        options.collection.applyAnswer(value);
                    }
                }

                return;
            }

            if (response.errors !== undefined) {
                parent?.setErrors(response.errors);

                return;
            }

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
            inFlight = false;
            processing.value = false;
        }
    }

    return { fire };
}
