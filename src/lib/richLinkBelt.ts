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

interface Extendable {
    extend(config: Record<string, unknown>): unknown;
}

/**
 * Links carry no class on the display belt, so a link's `class` is dropped on parse and never
 * rendered: the client is no wider than the server's filter, and a host utility class cannot
 * survive a re-save inside the editing surface. A global attribute cannot do this, because the
 * link's own `class` attribute is read after it, so the Link extension inside the kit is extended.
 */
export function withoutLinkClass<T extends Extendable>(starterKit: T): unknown {
    return starterKit.extend({
        addExtensions(this: { parent?: () => Extendable[] }) {
            return (this.parent?.() ?? []).map((extension) =>
                (extension as unknown as { name: string }).name === "link"
                    ? extension.extend({
                          addAttributes(this: { parent?: () => Record<string, unknown> }) {
                              return { ...this.parent?.(), class: { default: null, parseHTML: () => null, renderHTML: () => ({}) } };
                          },
                      })
                    : extension,
            );
        },
    });
}
