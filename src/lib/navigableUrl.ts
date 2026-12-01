import { isDev } from "@/protocol";

// The schemes that run script or draw a document of their own when followed (core ADR-0008).
const REFUSED = new Set(["javascript:", "data:", "vbscript:"]);

const warned = new Set<string>();

/**
 * Whether the browser would follow the url into script. The scheme is the one `new URL` resolves
 * against the document, which drops tabs, newlines and leading controls and lowers the case as a
 * browser does, so `" Java\tScript:"` is judged as `javascript:`. A value the parser rejects
 * cannot be followed either; it is judged by its spelling, so a refused scheme stays refused.
 */
export function isScriptUrl(url: string): boolean {
    try {
        return REFUSED.has(new URL(url, document.baseURI).protocol);
    } catch {
        const scheme = /^([a-z][a-z\d+.-]*:)/i.exec(url.replace(/[\t\n\r]/g, "").replace(/^[\0-\x20]+/, ""))?.[1];

        return scheme !== undefined && REFUSED.has(scheme.toLowerCase());
    }
}

/**
 * The url a link or a visit may follow, or undefined for a `javascript:`, `data:` or `vbscript:`
 * one, so the control draws as it does with no url. `member` names what carried it in the
 * development warning.
 */
export function navigableUrl(url: string | undefined, member: string): string | undefined {
    if (url === undefined || !isScriptUrl(url)) {
        return url;
    }

    if (isDev() && !warned.has(`${member}\n${url}`)) {
        warned.add(`${member}\n${url}`);
        console.warn(`[oriel] ${member} was given a script url, which Oriel neither follows nor draws: ${JSON.stringify(url)}`);
    }

    return undefined;
}
