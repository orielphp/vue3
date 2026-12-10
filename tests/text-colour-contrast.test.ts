import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { textColor } from "@/lib/colorVariant";

/**
 * A colour painting text (a stat's value or description, a column's text, a section icon) sits on a
 * card, a popover or the page. Each colour's text utility is resolved to its token in the renderer's
 * own tokens and measured against those three surfaces in both modes: the warning surface token is
 * amber, which text cannot use on white (1.9 to 1), so text reads its own pairing (ADR-0010
 * amendment).
 */

const TOKENS = readFileSync(resolve(__dirname, "../styles/tokens.css"), "utf8");

type Linear = [number, number, number];

function block(source: string, selector: string): Record<string, Linear> {
    const start = source.slice(source.indexOf(`${selector} {`));
    const found: Record<string, Linear> = {};

    for (const [, name, l, c, h] of start.slice(0, start.indexOf("}")).matchAll(/--([a-z-]+):\s*oklch\(([\d.]+) ([\d.]+) ([\d.]+)\);/g)) {
        const a = Number(c) * Math.cos((Number(h) * Math.PI) / 180);
        const b = Number(c) * Math.sin((Number(h) * Math.PI) / 180);
        const L = Number(l);
        const l_ = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
        const m_ = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
        const s_ = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
        const clamp = (value: number) => Math.min(1, Math.max(0, value));

        found[name!] = [
            clamp(4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_),
            clamp(-1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_),
            clamp(-0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_),
        ];
    }

    return found;
}

function palette(dark: boolean): Record<string, Linear> {
    const own = TOKENS.slice(TOKENS.indexOf("@layer oriel-tokens"));

    return { ...block(TOKENS, ":root"), ...(dark ? block(TOKENS, ".dark") : {}), ...block(own, dark ? ".dark" : ":root") };
}

function ratio(one: Linear, two: Linear): number {
    const y = ([r, g, b]: Linear) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

    return (Math.max(y(one), y(two)) + 0.05) / (Math.min(y(one), y(two)) + 0.05);
}

describe("a colour painting text", () => {
    it.each([false, true])("clears 4.5 to 1 on a card, a popover and the page for every colour (dark %s)", (dark) => {
        const values = palette(dark);

        for (const color of ["primary", "gray", "danger", "success", "warning", "info"]) {
            const token = textColor(color, "text").replace(/!$/, "").slice("text-".length);

            for (const surface of ["card", "popover", "background"]) {
                expect(ratio(values[token]!, values[surface]!), `${color} on ${surface}`).toBeGreaterThanOrEqual(4.5);
            }
        }
    });
});
