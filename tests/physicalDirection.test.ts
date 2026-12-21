import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Oriel's own components are drawn in logical directions (`ms-`, `pe-`, `text-start`, `border-s`,
 * `rounded-e`, `start-`, `end-`) so a right to left page mirrors them. This reads every source
 * file outside the vendored `ui` tree and fails on a physical utility. A token carrying an `rtl:`
 * or `ltr:` variant is a deliberate flip and passes. Anything else physical needs an entry below,
 * with the reason it stays.
 */
const SRC = join(__dirname, "..", "src");

const PHYSICAL =
    /(?<![\w-])-?(?:(?:scroll-)?[mp][lr]-|(?:left|right|inset-[lr]|float|origin-(?:left|right|top-left|top-right|bottom-left|bottom-right)|space-x|divide-x|translate-x)-|text-(?:left|right)(?![\w-])|rounded-(?:[lr]|[tb][lr])(?![a-z])|border-[lr](?![a-z]))/g;

/** file (relative to src) -> physical literal -> why it stays. */
const CHECKBOX_PADDING = "restores the end padding the vendored cell zeroes with a physical pr-0; the rtl: pair beside it mirrors it";

const ALLOWED: Record<string, Record<string, string>> = {
    "lib/tableClasses.ts": { "pr-": CHECKBOX_PADDING },
    "components/OrielTable.vue": { "pr-": CHECKBOX_PADDING },
    "components/actions/OrielMenuItems.vue": { "ml-": "zeroes the vendored submenu trigger's physical ml-auto so the logical ms-auto beside it takes the chevron to the end" },
    "lib/displayTuners.ts": { "-space-x-": "Tailwind v4 compiles space-x to margin-inline, so the overlap already follows the direction" },
};

function files(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const path = join(dir, entry.name);

        if (entry.isDirectory()) {
            return relative(SRC, path) === "components/ui" ? [] : files(path);
        }

        return /\.(vue|ts)$/.test(entry.name) ? [path] : [];
    });
}

function prose(source: string): string {
    return source
        .replace(/<!--[\s\S]*?-->/g, "")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .split("\n")
        .filter((line) => !/^\s*\/\//.test(line))
        .join("\n");
}

export function physicalUtilities(source: string): string[] {
    return [...prose(source).matchAll(/[^\s"'`]+/g)].flatMap(([token]) => {
        const found = [...token.matchAll(PHYSICAL)].filter((hit) => !/(?:^|[^\w-])(?:rtl|ltr):/.test(token.slice(0, hit.index)));

        return found.map((hit) => hit[0]);
    });
}

describe("physical direction utilities", () => {
    const checked = files(SRC);

    it("reads every source file outside the vendored tree", () => {
        expect(checked.length).toBeGreaterThan(250);
        expect(checked.every((path) => readFileSync(path, "utf8").length > 0)).toBe(true);
    });

    it("finds a planted physical class and passes a flipped one", () => {
        expect(physicalUtilities('<div class="ml-2 text-left">')).toEqual(["ml-", "text-left"]);
        expect(physicalUtilities('<div class="rtl:ml-2 ms-2 sm:border-s">')).toEqual([]);
    });

    it.each(checked.map((path) => [relative(SRC, path), path]))("%s uses logical sides", (name, path) => {
        const allowed = ALLOWED[name] ?? {};
        const stray = physicalUtilities(readFileSync(path, "utf8")).filter((hit) => !(hit in allowed));

        expect(stray, `physical utilities in ${name}; use the logical form or allow it with a reason`).toEqual([]);
    });
});
