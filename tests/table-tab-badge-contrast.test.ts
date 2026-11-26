import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { enableAutoUnmount, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it } from "vitest";
import OrielTableTabs from "@/components/table/OrielTableTabs.vue";
import { badgeVariants } from "@/components/ui/badge";
import { surfaceColor } from "@/lib/colorVariant";

enableAutoUnmount(afterEach);

/**
 * A tab badge's text against what is drawn behind it, in both modes of the renderer's own tokens.
 * Every badge surface is opaque except the destructive one, a tint of the destructive colour, so
 * what shows through it decides its contrast: the strip seats each badge on the page background,
 * and the composite is computed here as the browser paints it (alpha blended in sRGB). Over the
 * playground's tokens and the current tab's muted fill, the same computation gives the 4.02 to 1 the
 * Orders "Cancelled" tab measured.
 */

const TOKENS = readFileSync(resolve(__dirname, "../styles/tokens.css"), "utf8");

type Linear = [number, number, number];

function tokens(selector: ":root" | ".dark"): Record<string, Linear> {
    const block = TOKENS.slice(TOKENS.indexOf(`${selector} {`));
    const body = block.slice(0, block.indexOf("}"));
    const found: Record<string, Linear> = {};

    for (const [, name, l, c, h] of body.matchAll(/--([a-z-]+):\s*oklch\(([\d.]+) ([\d.]+) ([\d.]+)\);/g)) {
        found[name!] = oklchToLinear(Number(l), Number(c), Number(h));
    }

    return found;
}

// The two token sets, the success, warning and info surfaces taken from Oriel's own layer.
function palette(dark: boolean): Record<string, Linear> {
    const layer = TOKENS.slice(TOKENS.indexOf("@layer oriel-tokens"));
    const added = layer.slice(layer.indexOf(dark ? ".dark {" : ":root {"));
    const own: Record<string, Linear> = {};

    for (const [, name, l, c, h] of added.slice(0, added.indexOf("}")).matchAll(/--([a-z-]+):\s*oklch\(([\d.]+) ([\d.]+) ([\d.]+)\);/g)) {
        own[name!] = oklchToLinear(Number(l), Number(c), Number(h));
    }

    return { ...tokens(":root"), ...(dark ? tokens(".dark") : {}), ...own };
}

function oklchToLinear(l: number, c: number, h: number): Linear {
    const a = c * Math.cos((h * Math.PI) / 180);
    const b = c * Math.sin((h * Math.PI) / 180);
    const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
    const clamp = (value: number) => Math.min(1, Math.max(0, value));

    return [
        clamp(4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_),
        clamp(-1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_),
        clamp(-0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_),
    ];
}

const encode = (value: number) => (value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055);
const decode = (value: number) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);

function over(top: Linear, alpha: number, bottom: Linear): Linear {
    return top.map((channel, index) => decode(alpha * encode(channel) + (1 - alpha) * encode(bottom[index]!))) as Linear;
}

function ratio(one: Linear, two: Linear): number {
    const y = ([r, g, b]: Linear) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const [high, low] = [Math.max(y(one), y(two)), Math.min(y(one), y(two))];

    return (high + 0.05) / (low + 0.05);
}

/**
 * The text and surface a badge colour paints, read off the vendored cva classes and the colour map
 * so a change to either is measured: `bg-x/N` is x at N percent, `dark:bg-x/N` replaces it in dark
 * mode.
 */
function paint(color: string | undefined, dark: boolean, backdrop: Linear, values: Record<string, Linear>): { text: Linear; surface: Linear } {
    const resolved = surfaceColor(color, "badge");
    const classes = `${badgeVariants({ variant: resolved.variant })} ${resolved.class}`.split(/\s+/);
    const pick = (prefix: string) =>
        [...classes].reverse().find((token) => (dark && token.startsWith(`dark:${prefix}`)) || token.startsWith(prefix))?.replace(/^dark:/, "");
    const background = pick("bg-")!;
    const text = pick("text-")!.slice("text-".length);
    const [name, percent] = background.slice("bg-".length).split("/");

    return { text: values[text]!, surface: over(values[name!]!, percent === undefined ? 1 : Number(percent) / 100, backdrop) };
}

const COLORS = [undefined, "gray", "danger", "success", "warning", "info"];

describe("a badge on a list tab", () => {
    it("is seated on the page background, whichever tab is current", () => {
        const wrapper = mount(OrielTableTabs, {
            props: {
                tabs: [
                    { key: "", label: "All", badge: { label: "10" } },
                    { key: "cancelled", label: "Cancelled", badge: { label: "3", color: "danger" }, active: true },
                ],
                label: "Filter records",
                href: (key: string) => `/orders?tab=${key}`,
                select: () => {},
            },
        });

        for (const tab of wrapper.findAll('[data-slot="table-tab"]')) {
            const seat = tab.find('[data-slot="badge"]').element.parentElement!;

            expect(seat.getAttribute("data-slot")).toBe("table-tab-badge");
            expect(seat.classList).toContain("bg-background");
        }
    });

    it.each([false, true])("clears 4.5 to 1 for every colour (dark %s)", (dark) => {
        const values = palette(dark);

        for (const color of COLORS) {
            const { text, surface } = paint(color, dark, values.background!, values);

            expect(ratio(text, surface), `${color ?? "primary"}`).toBeGreaterThanOrEqual(4.5);
        }
    });
});
