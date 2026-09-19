/**
 * The paste delimiter a tags field hands the vendored component, derived from
 * v5's `splitKeys()` (ADR-0089).
 *
 * v5 uses ONE list for two jobs (`forms/resources/js/components/tags-input.js`
 * `:76,91-99`): the keys that commit a tag on keydown, and the same strings
 * escaped into one alternation to split PASTED text. Only the second job is the
 * vendored component's, because reka takes a single `delimiter` matched against
 * input DATA while v5's entries are KEY NAMES.
 */
export function tagSplitDelimiter(keys: string[] | undefined): string | RegExp {
    if (keys === undefined || keys.length === 0) {
        return ",";
    }

    // Only a key that IS a character can split pasted text. "Tab" names a key
    // and matches no character, so including it would split on the letters of
    // the word itself.
    const characters = keys.filter((key) => key.length === 1);

    if (characters.length === 0) {
        return ",";
    }

    // NO `g` flag, deliberately, and it is not cosmetic. reka calls BOTH
    // `delimiter.test(event.data)` and `value.split(delimiter)` on this, and a
    // g-flagged RegExp carries `lastIndex` across `test()` calls, so it answers
    // true, false, true for the same input. `split()` behaves identically
    // without the flag. v5 can use it safely because its pattern only ever
    // reaches `split()`.
    return new RegExp(characters.map((key) => key.replace(/[/\-\\^$*+?.()|[\]{}]/g, "\\$&")).join("|"));
}
