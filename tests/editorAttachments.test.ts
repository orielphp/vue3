import { describe, expect, it } from "vitest";

import { DEFAULT_ATTACHMENT_TYPES, refusesAttachmentType } from "@/lib/editorAttachments";

// The two editors' attachment acceptance, and the guard that keeps it ONE rule.
//
// `editorAttachments.ts` already shared the default type list between
// `OrielMarkdownEditor` and `OrielRichEditor`, on its own stated reasoning that
// two copies of "which files a reader may upload" stay correct only until one
// side is edited. The PREDICATE was never shared, and it diverged exactly there:
// on an empty accepted-types list Markdown accepted everything and Rich refused
// everything, so the same wire produced opposite behaviour in two editors.
//
// The elected semantic (2026-08-19) is that an empty list means the author
// declared no restriction, so everything is accepted. That is what the SERVER
// already does for both editors -- `HasFileAttachments::validateFileAttachment()`
// adds a `mimetypes:` rule only when the list is non-empty -- and what HTML's own
// `accept=""` means. Refusing every attachment is expressed by not declaring the
// endpoint at all, so it needs no second spelling.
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

// The structural half, on the `nonVisitSeam` precedent: sharing the rule is only
// durable if both call sites USE it. A re-inlined comparison in either editor is
// how the divergence happened once, so it fails the suite rather than review.
//
// Blind spots, recorded rather than hidden (the nonVisitSeam precedent): this is
// a TEXTUAL scan, so a comparison spelled some other way (a `find()`, a `Set`, a
// regex over the type) would pass it, and it bounds only these two files.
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

    it.each(Object.entries(sources))("%s calls refusesAttachmentType", (_path, source) => {
        expect(source).toContain("refusesAttachmentType(");
    });

    it.each(Object.entries(sources))("%s spells no accepted-type comparison of its own", (_path, source) => {
        expect(source).not.toContain("includes(file.type)");
    });
});
