import { describe, expect, it } from "vitest";

import { DEFAULT_ATTACHMENT_TYPES, refusesAttachmentType } from "@/lib/editorAttachments";

// The two editors' attachment acceptance, and the guard that keeps it one rule. An empty
// accepted-types list means the author declared no restriction, so everything is accepted, as the
// server does for both editors (`HasFileAttachments::validateFileAttachment()` adds `mimetypes:`
// only for a non-empty list) and as HTML's `accept=""` means. Refusing every attachment is spelled
// by declaring no endpoint.
describe("refusesAttachmentType", () => {
    it("accepts any type when the author declared no restriction", () => {
        expect(refusesAttachmentType("application/pdf", [])).toBe(false);
        expect(refusesAttachmentType("text/html", [])).toBe(false);
    });

    it("refuses a type outside a declared list", () => {
        expect(refusesAttachmentType("application/pdf", ["image/png"])).toBe(true);
    });

    it("accepts a type inside a declared list", () => {
        expect(refusesAttachmentType("image/png", ["image/png"])).toBe(false);
    });

    // The positive control the empty-list case needs: the shipped defaults must
    // actually refuse something, or "accepts everything" would be indistinguishable
    // from a predicate that never refuses at all.
    it("refuses against the shipped defaults while accepting every one of them", () => {
        expect(refusesAttachmentType("text/html", DEFAULT_ATTACHMENT_TYPES)).toBe(true);

        for (const type of DEFAULT_ATTACHMENT_TYPES) {
            expect(refusesAttachmentType(type, DEFAULT_ATTACHMENT_TYPES)).toBe(false);
        }
    });
});

// The structural half: sharing the rule lasts only if both call sites use it, so a re-inlined
// comparison in either editor fails the suite.
//
// Blind spots: this is a textual scan, so a comparison spelled another way (a `find()`, a `Set`, a
// regex) would pass, and it bounds only these two files.
describe("both editors resolve attachment acceptance through the shared rule", () => {
    const sources = import.meta.glob("../src/components/Oriel{MarkdownEditor,RichEditor}.vue", {
        query: "?raw",
        import: "default",
        eager: true,
    }) as Record<string, string>;

    it("scans exactly the two editors", () => {
        expect(Object.keys(sources).sort()).toEqual([
            "../src/components/OrielMarkdownEditor.vue",
            "../src/components/OrielRichEditor.vue",
        ]);
    });

    // The upload, refusal included, is one composable both editors run.
    it.each(Object.entries(sources))("%s runs the shared attachment upload", (_path, source) => {
        expect(source).toContain("useEditorAttachment(");
    });

    it("keeps the one call to refusesAttachmentType in that composable", () => {
        const [shared] = Object.values(
            import.meta.glob("../src/composables/orielEditorAttachment.ts", { query: "?raw", import: "default", eager: true }) as Record<string, string>,
        );

        expect(shared).toContain("refusesAttachmentType(");
    });

    it.each(Object.entries(sources))("%s spells no accepted-type comparison of its own", (_path, source) => {
        expect(source).not.toContain("includes(file.type)");
    });
});
