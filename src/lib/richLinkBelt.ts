/**
 * The rich editor's link belt, narrowed to the display belt's schemes. Tiptap's Link allows http,
 * https, ftp, ftps, mailto, tel, callto, sms, cid and xmpp; the display belt
 * (`symfony/html-sanitizer` in `RichContentRenderer::allowList()`) allows http, https, mailto and
 * relative links. Neither executes script, so this is fidelity: without it a stored `tel:` link
 * would survive an edit and vanish on display.
 *
 * `protocols` can only add to Tiptap's list, so the default validator runs first and this narrows
 * what it allows. Running it first keeps Tiptap's own defence, which strips unicode whitespace
 * before matching (defeating `java\tscript:`).
 */
export const DISPLAY_BELT_LINK_SCHEMES = ["http", "https", "mailto"];

/** Tiptap's own pattern (its `helpers/whitespace.ts`), so the scheme read here sees the string its validator matched. */
const UNICODE_WHITESPACE = /[\0- \xA0\u1680\u180E\u2000-\u2029\u205F\u3000]/g;

export function isDisplayBeltUri(url: string, defaultValidate: (candidate: string) => boolean): boolean {
    if (!defaultValidate(url)) {
        return false;
    }

    const scheme = url.replace(UNICODE_WHITESPACE, "").match(/^([a-zA-Z][a-zA-Z0-9+.-]*):/)?.[1];

    // A relative URL carries no scheme at all, and the display belt allows
    // relative links, so it passes with the three named schemes.
    return scheme === undefined || DISPLAY_BELT_LINK_SCHEMES.includes(scheme.toLowerCase());
}
