/**
 * THE LINK BELT, NARROWED TO THE DISPLAY BELT'S SCHEMES (the 2026-08-17 security
 * audit, finding L1).
 *
 * Tiptap's Link allow-list is http, https, ftp, ftps, mailto, tel, callto, sms,
 * cid and xmpp. The display belt is `symfony/html-sanitizer` with
 * `allowLinkSchemes(['http', 'https', 'mailto'])` plus `allowRelativeLinks()`
 * (`RichContentRenderer::allowList()`). Neither set executes script, so the gap
 * was never a vulnerability — it was a FIDELITY gap: a stored `tel:` or `ftp:`
 * link survived an edit round trip here and then vanished on display, so one
 * stored value rendered two different ways depending on which parser read it.
 *
 * The `protocols` option cannot express this, because it only ADDS to the list.
 * So the default validator runs FIRST and this narrows what it allows, making
 * the belt an intersection rather than a replacement. Running it first is what
 * keeps Tiptap's own defence: it strips unicode whitespace before matching,
 * which is what defeats `java\tscript:`, and re-implementing that here would be
 * a second copy of a security-relevant normalisation.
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
