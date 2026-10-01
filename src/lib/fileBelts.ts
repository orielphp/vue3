/**
 * The belts a file field puts between untrusted input and the browser (ADR-0127 T3 and T4). A
 * descriptor's name and URL are written by an application or by a reader's own file, and each lands
 * somewhere that does something with it: an `href`, an `img` source, a fetch.
 */

/** Types a browser runs as a page when they are opened, so an open link is never drawn for one. */
const ACTIVE_CONTENT = new Set([
    "image/svg+xml",
    "text/html",
    "application/xhtml+xml",
    "text/xml",
    "application/xml",
]);

export function isActiveContent(mime: string | undefined): boolean {
    if (mime === undefined) {
        return false;
    }

    return ACTIVE_CONTENT.has(mime.split(";")[0]!.trim().toLowerCase());
}

/**
 * The URL when it is one a link may carry: `http:`, `https:`, `blob:` or a relative path. The URL
 * parser is the judge rather than a pattern, since it drops the tabs and newlines a browser drops
 * from a scheme (`java\tscript:` parses as `javascript:`), which a regular expression would pass.
 */
export function safeFileUrl(url: string | undefined): string | undefined {
    if (url === undefined || url === "") {
        return undefined;
    }

    try {
        const parsed = new URL(url, window.location.href);

        return ["http:", "https:", "blob:"].includes(parsed.protocol) ? url : undefined;
    } catch {
        return undefined;
    }
}

/** "w:h" or "w/h" as a number, or undefined for anything else. */
export function ratioOf(ratio: string | undefined): number | undefined {
    const match = ratio === undefined ? null : /^(\d+(?:\.\d+)?)\s*[:/]\s*(\d+(?:\.\d+)?)$/.exec(ratio.trim());

    if (match === null) {
        return undefined;
    }

    const value = Number(match[1]) / Number(match[2]);

    return Number.isFinite(value) && value > 0 ? value : undefined;
}

/** A CSS length the server validated and the client checks again before it reaches a style. */
export function safeLength(length: string | undefined): string | undefined {
    return length !== undefined && /^\d+(\.\d+)?(px|rem|em|vh|%)$/.test(length) ? length : undefined;
}
