/**
 * The paste delimiter a tags field hands the vendored component, derived from v5's `splitKeys()`.
 * v5 uses one list both for the keys that commit a tag on keydown and, escaped into one
 * alternation, to split pasted text. Only the second job is the vendored component's: reka matches
 * a single `delimiter` against input data, while v5's entries are key names.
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

    // No `g` flag: reka calls both `delimiter.test(event.data)` and `value.split(delimiter)` on
    // this, and a g-flagged RegExp carries `lastIndex` across `test()` calls, answering true,
    // false, true for the same input. `split()` behaves the same without it.
    return new RegExp(characters.map((key) => key.replace(/[/\-\\^$*+?.()|[\]{}]/g, "\\$&")).join("|"));
}
