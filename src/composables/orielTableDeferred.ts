import { watch } from "vue";
import { useOrielDeferredRegistry } from "@/composables/orielDeferred";
import { useOrielOnScreen } from "@/composables/orielOnScreen";
import { isDev } from "@/protocol";

/** What the deferred-loading watches read from the table's props. */
export interface TableDeferredProps {
    id?: string;
    withheld?: "load" | "visible";
    columns?: unknown[];
}

/**
 * Asks the page's deferred registry for a withheld table's records, and again after a cancelled
 * follow-up. Called where the watches stood, before the table's poll.
 */
export function useOrielTableDeferred(props: TableDeferredProps, scopedProps: () => string[] | undefined, element: () => Element | undefined): void {
    // The trigger is a watch, never onMounted: a same-page action patches this table in place with
    // preserveState, so a table withheld again by that response is not remounted. `columns` is in the
    // source because every response changing the envelope brings a new array, which is how a
    // still-withheld table learns a newer response re-drew it mid-follow-up, and renews the follow-up.
    const deferredRegistry = useOrielDeferredRegistry();
    // A table withheld until visible asks once it is on screen, as a lazy v5 relation manager.
    const waits = (): boolean => props.withheld === "visible" && !onScreen();
    const onScreen = useOrielOnScreen(element, () => {
        const only = scopedProps();

        if (props.withheld !== undefined && props.id !== undefined && only !== undefined) {
            deferredRegistry?.request(props.id, only);
        }
    });

    watch(
        () => [props.withheld, props.columns] as const,
        ([withheld], previous) => {
            const key = props.id;

            if (withheld === undefined || key === undefined) {
                if (key !== undefined) {
                    deferredRegistry?.arrived(key);
                }

                return;
            }

            if (waits()) {
                return;
            }

            const only = scopedProps();

            if (deferredRegistry === undefined || only === undefined) {
                if (isDev()) {
                    console.warn(`[oriel] The table "${key}" defers its loading outside an OrielPage, so nothing can fetch its records.`);
                }

                return;
            }

            deferredRegistry.request(key, only, previous !== undefined);
        },
        { immediate: true },
    );

    // A follow-up Inertia cancelled (a visit leaving the path cancels the async requests aimed at
    // it) is asked for again at the next response; its node may see no change of its own, since
    // Inertia keeps a deep-equal envelope's old object.
    watch(
        () => deferredRegistry?.responses.value,
        () => {
            const key = props.id;
            const only = scopedProps();

            if (props.withheld !== undefined && !waits() && key !== undefined && only !== undefined && deferredRegistry?.isOwed(key) === true) {
                deferredRegistry.request(key, only);
            }
        },
    );
}
