import { describe, expect, it } from "vitest";
import { ref } from "vue";
import { useTagsCombobox } from "@/composables/orielTagsCombobox";

// A locale-naive stand-in for reka's useFilter().contains: empty query matches
// everything, otherwise a case-insensitive substring test.
const contains = (option: string, query: string): boolean => option.toLowerCase().includes(query.trim().toLowerCase());

function setup(options: { suggestions?: string[]; tags?: string[]; query?: string; showWhenEmpty?: boolean } = {}) {
    const suggestions = ref(options.suggestions ?? ["PHP", "Vue", "Laravel", "TypeScript"]);
    const tags = ref(options.tags ?? []);
    const query = ref(options.query ?? "");
    const showWhenEmpty = ref(options.showWhenEmpty ?? true);

    const combo = useTagsCombobox({
        suggestions: () => suggestions.value,
        tags,
        query,
        showWhenEmpty: () => showWhenEmpty.value,
        contains,
    });

    return { combo, suggestions, tags, query, showWhenEmpty };
}

describe("useTagsCombobox", () => {
    it("offers every not-yet-chosen suggestion when the query is empty", () => {
        const { combo } = setup({ tags: ["PHP"] });

        expect(combo.filteredOptions.value).toEqual(["Vue", "Laravel", "TypeScript"]);
    });

    it("narrows the suggestions as the query fills in", () => {
        const { combo, query } = setup();
        query.value = "ty";

        expect(combo.filteredOptions.value).toEqual(["TypeScript"]);
    });

    it("shows the whole list while empty by default (showSuggestionsWhenEmpty on)", () => {
        const { combo } = setup();

        expect(combo.listVisible.value).toBe(true);
        expect(combo.filteredOptions.value).toHaveLength(4);
    });

    it("stays closed while empty when showSuggestionsWhenEmpty is off, opening once the user types", () => {
        const { combo, query } = setup({ showWhenEmpty: false });

        expect(combo.listVisible.value).toBe(false);
        expect(combo.filteredOptions.value).toEqual([]);

        query.value = "la";
        expect(combo.listVisible.value).toBe(true);
        expect(combo.filteredOptions.value).toEqual(["Laravel"]);
    });

    it("has no listbox at all when no suggestions are configured", () => {
        const { combo } = setup({ suggestions: [] });

        expect(combo.hasSuggestions.value).toBe(false);
        expect(combo.listVisible.value).toBe(false);
        expect(combo.filteredOptions.value).toEqual([]);
    });

    it("commits arbitrary free text, deduped and trimmed, then clears the query", () => {
        const { combo, tags, query } = setup();
        query.value = "  GraphQL  ";

        combo.commitFreeText();

        expect(tags.value).toEqual(["GraphQL"]);
        expect(query.value).toBe("");
    });

    it("preserves a free-text value that is not among the suggestions", () => {
        const { combo, tags, query } = setup();
        query.value = "Rust";

        combo.commitFreeText();

        expect(tags.value).toEqual(["Rust"]);
    });

    it("does not add an empty or whitespace-only free-text value", () => {
        const { combo, tags, query } = setup();
        query.value = "   ";

        combo.commitFreeText();

        expect(tags.value).toEqual([]);
    });

    it("does not duplicate a free-text value already chosen", () => {
        const { combo, tags, query } = setup({ tags: ["PHP"] });
        query.value = "PHP";

        combo.commitFreeText();

        expect(tags.value).toEqual(["PHP"]);
    });

    it("tracks roving so a plain Enter and a roved Enter can diverge", () => {
        const { combo } = setup();

        expect(combo.roved.value).toBe(false);
        combo.markRoved();
        expect(combo.roved.value).toBe(true);
        combo.resetRove();
        expect(combo.roved.value).toBe(false);
    });

    it("resets roving and clears the query after a free-text commit", () => {
        const { combo, query } = setup();
        query.value = "Rust";
        combo.markRoved();

        combo.commitFreeText();

        expect(combo.roved.value).toBe(false);
        expect(query.value).toBe("");
    });
});
