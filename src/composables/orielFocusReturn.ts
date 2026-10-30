import { nextTick, watch, type Ref } from "vue";

/**
 * Where focus goes when a confirmation closes, taken over from reka's `close-auto-focus`. A
 * cancelled one returns to the trigger at once. A confirmed one dispatches a visit that
 * disables the trigger, which blurs it whether focus got there first or not, so the return is
 * made once the visit frees it, and lands only if focus was lost to the page body meanwhile,
 * never pulling it back from where the reader moved it.
 */
export function useFocusReturn(
    trigger: () => HTMLElement | null | undefined,
    busy: Readonly<Ref<boolean>>,
): { returnFocus: (event: Event) => void; afterDispatch: () => void } {
    let pending = false;

    watch(busy, (value) => {
        if (value || !pending) {
            return;
        }

        pending = false;

        void nextTick(() => {
            const active = document.activeElement;

            if (active === null || active === document.body) {
                trigger()?.focus();
            }
        });
    });

    return {
        returnFocus: (event) => {
            event.preventDefault();
            trigger()?.focus();
        },
        afterDispatch: () => {
            pending = true;
        },
    };
}
