import { describe, expect, it } from "vitest";

// The non-visit seam guard: network access lives in the one sanctioned module below and nowhere
// else in src/, so a new non-visit call is a conversation rather than an import. The calls today:
// the modal prefill fetch, the async options fetch, the markdown preview, three upload/attachment
// posts, and four writes (the inline cell edit, the record reorder, the non-navigating form save
// and a table's persisted column state).
//
// Blind spots:
//
// - A textual scan over comment-stripped source, not a parse: comments are where this codebase
// talks about fetching. String literals are not stripped, so a pattern inside one still trips it,
// the cheap direction to be wrong in.
// - The line-comment stripper leaves `https://` alone but is not string-aware, so a `//` inside a
// non-URL string truncates the rest of that line from the scan.
// - It cannot see indirect access: a third-party module fetching for us, a dynamic
// `globalThis["fe" + "tch"]`, a remote `import()`, or a reka-ui primitive talking to the network.
// - It scans `src/**` only; `tests/**` may stub what it likes.
// - Sanctioning is per file, not per call, so a sanctioned module can grow a second, worse call
// unnoticed; review owns that.
const sources = import.meta.glob("../src/**/*.{ts,vue}", {
    query: "?raw",
    import: "default",
    eager: true,
}) as Record<string, string>;

/**
 * The only module in `src/**` allowed to touch the network (repo-relative path): the shared
 * failure classification and the single `sendJson` transport every non-visit call runs on.
 */
const SANCTIONED = ["src/lib/nonVisit.ts"];

/**
 * Each pattern is anchored so an identifier that merely CONTAINS the word does
 * not match: `prefetch(`, `chrome.fetchError`, and `refetch()` are all ordinary
 * renderer vocabulary and none of them opens a socket.
 */
const NETWORK_PATTERNS: ReadonlyArray<{ label: string; pattern: RegExp }> = [
    { label: "fetch()", pattern: /(?<![\w.$])fetch\s*\(/ },
    { label: "XMLHttpRequest", pattern: /(?<![\w.$])XMLHttpRequest(?![\w$])/ },
    { label: "axios", pattern: /(?<![\w.$])axios(?![\w$])/ },
    { label: "useHttp", pattern: /(?<![\w.$])useHttp(?![\w$])/ },
    { label: "http.getClient", pattern: /\bhttp\s*\.\s*getClient\s*\(/ },
    // Guarded deliberately: broadcast is kept out for an architectural reason, so a long-lived
    // connection smuggled in as an implementation detail should stop here.
    { label: "WebSocket", pattern: /(?<![\w.$])WebSocket(?![\w$])/ },
    { label: "EventSource", pattern: /(?<![\w.$])EventSource(?![\w$])/ },
    { label: "navigator.sendBeacon", pattern: /\bnavigator\s*\.\s*sendBeacon\s*\(/ },
];

/** `../src/lib/nonVisit.ts` (as import.meta.glob keys it) to `src/lib/nonVisit.ts`. */
function repoPath(globKey: string): string {
    return globKey.replace(/^\.\.\//, "");
}

/**
 * Drops block and line comments. The `(?<!:)` on the line-comment rule keeps a
 * `https://` URL intact, which is the one place a colon precedes a double slash
 * in ordinary source.
 */
export function stripComments(source: string): string {
    return source.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(?<!:)\/\/[^\n]*/g, " ");
}

function offendingFiles(): string[] {
    const offenders = new Set<string>();

    for (const [globKey, raw] of Object.entries(sources)) {
        const path = repoPath(globKey);

        if (SANCTIONED.includes(path)) {
            continue;
        }

        const source = stripComments(raw);

        for (const { label, pattern } of NETWORK_PATTERNS) {
            if (pattern.test(source)) {
                offenders.add(`${path} (${label})`);
            }
        }
    }

    return [...offenders].sort();
}

describe("the non-visit seam (src/lib/nonVisit)", () => {
    it("scans a non-empty src tree, the vendored ui/** included", () => {
        const paths = Object.keys(sources).map(repoPath);

        expect(paths.length).toBeGreaterThan(100);
        expect(paths.some((path) => path.startsWith("src/components/ui/"))).toBe(true);
    });

    it("still sees every sanctioned module, so the allowlist cannot rot into a no-op", () => {
        const paths = new Set(Object.keys(sources).map(repoPath));
        const stale = SANCTIONED.filter((path) => !paths.has(path));

        expect(stale, `sanctioned modules that no longer exist: ${stale.join(", ") || "(none)"}`).toEqual([]);
    });

    it("would catch a stray call, so a green result means something", () => {
        // The guard's own red-first proof: the same matcher over a hand-written offender must flag
        // it.
        const strayed = NETWORK_PATTERNS.filter(({ pattern }) =>
            pattern.test('const r = await fetch("/x"); new WebSocket("wss://y"); axios.get("/z");'),
        ).map(({ label }) => label);

        expect(strayed).toEqual(["fetch()", "axios", "WebSocket"]);

        // ...and must NOT flag the renderer's ordinary fetch-shaped vocabulary,
        // nor the prose that describes fetching, which is what the comment
        // stripper is for (both examples below are real source lines).
        const innocuous = NETWORK_PATTERNS.filter(({ pattern }) =>
            pattern.test(
                stripComments(
                    "Link.prefetch(); chrome.fetchError; const { refetch } = q; refetch();\n" +
                        "// The read-only prefill fetch (ADR-0018 D3): one of the project's three\n" +
                        "/* modal seeds the form from a fetch (ADR-0018 D3). */",
                ),
            ),
        );

        expect(innocuous).toEqual([]);
    });

    it("keeps a URL's own double slash out of the comment stripper", () => {
        // The stripper must not eat the rest of a line that merely holds a URL,
        // or a real call sitting beside one would go unseen.
        expect(stripComments('const u = "https://example.test/x"; fetch(u);')).toContain("fetch(u)");
    });

    it("finds network access only in the sanctioned seam", () => {
        const offenders = offendingFiles();

        expect(
            offenders,
            `network access outside the sanctioned seam (${SANCTIONED.join(", ")}): ${offenders.join(", ") || "(none)"}. ` +
                "A new non-visit call needs an ADR, not just a fetch.",
        ).toEqual([]);
    });
});
