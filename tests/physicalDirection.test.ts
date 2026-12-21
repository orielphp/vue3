import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Oriel's own components are drawn in logical directions (`ms-`, `pe-`, `text-start`, `border-s`,
 * `rounded-e`, `start-`, `end-`) so a right to left page mirrors them. This reads every source
 * file, the vendored `ui` tree included, and fails on a physical utility. A token carrying an `rtl:`
 * or `ltr:` variant is a deliberate flip and passes. Anything else physical needs an entry below,
 * with the reason it stays.
 */
const SRC = join(__dirname, "..", "src");

const PHYSICAL =
    /(?<![\w-])-?(?:(?:scroll-)?[mp][lr]-|(?:left|right|inset-[lr]|float|origin-(?:left|right|top-left|top-right|bottom-left|bottom-right)|space-x|divide-x|translate-x)-|text-(?:left|right)(?![\w-])|rounded-(?:[lr]|[tb][lr])(?![a-z])|border-[lr](?![a-z]))/g;

/** file (relative to src) -> physical literal -> why it stays. */
const CENTRED = "centred by an inline offset with a negative translate, and an rtl: variant beside it restores the centre";
const PAIRED = "paired with an rtl: variant that undoes it";

const ALLOWED: Record<string, Record<string, string>> = {
    "components/ui/alert-dialog/AlertDialogContent.vue": { "-translate-x-": CENTRED },
    "components/ui/dialog/DialogContent.vue": { "-translate-x-": CENTRED },
    "components/ui/radio-group/RadioGroupItem.vue": { "-translate-x-": CENTRED },
    "components/ui/select/SelectContent.vue": { "-translate-x-": PAIRED, "translate-x-": PAIRED },
    "components/ui/sidebar/SidebarMenuSub.vue": { "translate-x-": PAIRED },
    "components/ui/sidebar/SidebarMenuSubButton.vue": { "-translate-x-": PAIRED },
    "components/ui/calendar/CalendarGrid.vue": { "space-x-": "upstream pairs it with rtl:space-x-reverse; the gap is 4px between table cells" },
    "components/ui/sheet/SheetContent.vue": { "left-": "the sheet's side prop is physical (top, right, bottom, left), so its slide classes are too; OrielModal and the shell pass the side from the direction", "right-": "see left-" },
    "components/ui/switch/Switch.vue": { "translate-x-": "upstream leaves the thumb's travel physical; styles/oriel.css flips it in right to left" },
    "components/ui/sidebar/SidebarRail.vue": { "-right-": "Oriel draws no sidebar rail", "left-": "Oriel draws no sidebar rail", "translate-x-": "Oriel draws no sidebar rail" },
    "components/ui/sidebar/index.ts": { "pr-": "padding for a menu button that holds a menu action, which Oriel's shell never draws" },
    "components/ui/tabs/TabsTrigger.vue": { "-right-": "the underline of a vertical tabs list, under a `data-vertical` variant that reka never sets (it sets data-orientation), so it never applies" },
    "components/ui/alert-dialog/AlertDialogHeader.vue": { "text-left": "OrielConfirmDialog passes text-start over it" },
    "lib/displayTuners.ts": { "-space-x-": "Tailwind v4 compiles space-x to margin-inline, so the overlap already follows the direction" },
};

function files(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const path = join(dir, entry.name);

        if (entry.isDirectory()) {
            return files(path);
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

    it("reads every source file, the vendored tree included", () => {
        expect(checked.length).toBeGreaterThan(400);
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
