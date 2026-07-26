import { describe, expect, it } from "vitest";

// The non-visit seam guard (ADR-0035 Part B, promoted to an enforced rule).
//
// Oriel has exactly three requests that are not Inertia visits: a modal's
// prefill fetch (ADR-0018 D3), an async options fetch (ADR-0031 D1), and an
// inline cell edit (ADR-0033 D1). Part B gave all three one failure
// classification, but nothing stopped a fourth call site from appearing with a
// bare fetch and inventing a fourth silence, which is exactly the defect Part B
// existed to close. This test makes the seam structural: network access lives in
// the sanctioned modules below and nowhere else in src/, so a new non-visit call
// is a conversation (an ADR) rather than an import.
//
// Blind spots, recorded rather than hidden (the orielVariantDrift precedent):
//
//  - It is a TEXTUAL scan over comment-stripped source, not a parse. Comments
//    are stripped because they are where this codebase talks ABOUT fetching:
//    the un-stripped first draft flagged `OrielModal.vue` and `OrielForm.vue`
//    for the prose "prefill fetch (ADR-0018 D3)". String literals are NOT
//    stripped, so a pattern named inside one still trips it; that direction is
//    the cheap one to be wrong in.
//  - The line-comment stripper is protocol-aware (it leaves `https://` alone)
//    but not string-aware, so a `//` inside a non-URL string literal truncates
//    the rest of that line from the scan. A real call sharing a line with such
//    a literal would be missed.
//  - It cannot see INDIRECT access. A third-party module that fetches on our
//    behalf, a dynamic `globalThis["fe" + "tch"]`, a remote `import()`, or a
//    reka-ui primitive that talks to the network would all pass. The guard
//    bounds what this repo writes, not what it can reach.
//  - It scans `src/**` only. `tests/**` may stub whatever it likes, and the
//    published surface is `src`.
//  - Sanctioning is per FILE, not per call. A sanctioned module can grow a
//    second, worse call without the guard noticing; review still owns that.
const sources = import.meta.glob("../src/**/*.{ts,vue}", {
    query: "?raw",
    import: "default",
    eager: true,
}) as Record<string, string>;

/**
 * The only modules in `src/**` allowed to touch the network, each with the
 * reason it is its own entry. Paths are repo-relative.
 *
 * `lib/nonVisit.ts` is the seam: the shared failure classification plus the
 * read-only GET every non-visit reader goes through. `lib/cellEdit.ts` is
 * sanctioned separately because it POSTs and nonVisit exports no writer; it
 * already imports nonVisit's classification, so the two agree on failure even
 * though the transport call is duplicated. Collapsing that POST into nonVisit
 * would leave one entry here, and is filed rather than done, because it is a
 * renderer change no feature asked for.
 */
const SANCTIONED = ["src/lib/nonVisit.ts", "src/lib/cellEdit.ts"];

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
    // Not in the original three, and deliberately guarded: ADR-0035 N5 keeps
    // broadcast out for an architectural reason, so a long-lived connection
    // smuggled in as an implementation detail is exactly what should stop here.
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
        // The guard's own red-first proof, kept rather than deleted: the same
        // matcher run over a hand-written offender must flag it.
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

    it("finds network access only in the sanctioned modules", () => {
        const offenders = offendingFiles();

        expect(
            offenders,
            `network access outside the sanctioned modules (${SANCTIONED.join(", ")}): ${offenders.join(", ") || "(none)"}. ` +
                "A new non-visit call needs an ADR, not just a fetch.",
        ).toEqual([]);
    });
});
