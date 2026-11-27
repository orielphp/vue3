/**
 * v5's `mask()` with a plain pattern, which v5 hands to Alpine's `x-mask`: `9` takes a digit, `a`
 * a letter, `*` a letter or digit, and every other character is a literal the mask writes. This is
 * Alpine's own two passes (MIT): strip the typed text down to the characters the wildcards accept,
 * then build it back up through the pattern, stopping where the typed text runs out.
 */
const WILDCARDS: Record<string, RegExp> = { "9": /[0-9]/, a: /[a-zA-Z]/, "*": /[a-zA-Z0-9]/ };

export function formatMasked(pattern: string, input: string): string {
    let rest = input;
    let wildcards = "";

    for (const character of pattern) {
        if (character in WILDCARDS) {
            wildcards += character;

            continue;
        }

        const literal = rest.indexOf(character);

        if (literal !== -1) {
            rest = rest.slice(0, literal) + rest.slice(literal + 1);
        }
    }

    const accepted: string[] = [];

    for (const wildcard of wildcards) {
        const index = [...rest].findIndex((character) => WILDCARDS[wildcard]!.test(character));

        if (index === -1) {
            break;
        }

        accepted.push(rest[index]!);
        rest = rest.slice(0, index) + rest.slice(index + 1);
    }

    let output = "";

    for (const character of pattern) {
        if (!(character in WILDCARDS)) {
            output += character;

            continue;
        }

        const next = accepted.shift();

        if (next === undefined) {
            break;
        }

        output += next;
    }

    return output;
}
