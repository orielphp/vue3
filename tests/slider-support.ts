/**
 * noUiSlider asks `CSS.supports("touch-action", "none")` as it creates a slider
 * (`nouislider.ts` `getSupportsTouchActionNone`), and happy-dom's `window.CSS`
 * has no `supports`, so a real slider throws before it draws. Answering false
 * only makes noUiSlider also call `preventDefault()` on touch, which no test
 * here reaches.
 */
export function supportCssSupports(): void {
    const css = (window as unknown as { CSS?: Record<string, unknown> }).CSS;

    if (css !== undefined && typeof css.supports !== "function") {
        css.supports = () => false;
    }
}
