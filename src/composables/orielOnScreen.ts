import { onBeforeUnmount, onMounted } from "vue";

/**
 * Calls `enter` each time the element comes into the viewport, the trigger a withheld container
 * and a table withheld until visible share. Its own IntersectionObserver rather than Inertia's
 * WhenVisible, which disconnects in `onFinish` even when the request failed; this one keeps
 * observing, so leaving the viewport and returning retries, v5's rule. The returned getter says
 * whether the element is on screen now.
 */
export function useOrielOnScreen(element: () => Element | undefined, enter: () => void): () => boolean {
    let observer: IntersectionObserver | undefined;
    let onScreen = false;

    onMounted(() => {
        const target = element();

        if (target === undefined) {
            return;
        }

        observer = new IntersectionObserver((entries) => {
            onScreen = entries.some((entry) => entry.isIntersecting);

            if (onScreen) {
                enter();
            }
        });

        observer.observe(target);
    });

    onBeforeUnmount(() => observer?.disconnect());

    return () => onScreen;
}
