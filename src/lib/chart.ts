/**
 * The Chart.js loader. `chart.js` is an optional peer dependency, externalised and reached only
 * through the dynamic `import()` below, so a consumer with no chart never downloads it.
 *
 * Registration is modular where v5 imports `chart.js/auto`. The set below is what v5's eight
 * chart types need.
 *
 * No `TimeScale` is registered, so v5's luxon adapter is not needed: a date axis is a category
 * axis whose labels the server formatted.
 */

import { customColorToken } from "@/lib/customColor";
import { ownEntry } from "@/lib/ownEntry";

/** The minimal Chart.js surface the adapters use, enumerated rather than indexed. */
export interface ChartLike {
    data: { labels?: unknown[]; datasets: Array<Record<string, unknown>> };
    options: Record<string, unknown>;
    update(mode?: string): void;
    resize(): void;
    destroy(): void;
}

export interface ChartConstructor {
    new (canvas: HTMLCanvasElement, config: Record<string, unknown>): ChartLike;
}

let loading: Promise<ChartConstructor> | undefined;

/** The library once loaded, so a plugin registered after the first chart is registered at once. */
let loaded: { register: (...items: never[]) => void } | undefined;

/**
 * Chart.js plugins an application registered before the library loaded, applied when it does. A
 * client seam rather than a prop, as in v5: a plugin is a JavaScript object with hook functions, so
 * it has no wire shape.
 */
const plugins: unknown[] = [];

/**
 * Registers Chart.js plugins for every chart this renderer draws. A plugin registered after a chart
 * has drawn reaches the next chart rather than redrawing a drawn one, as v5 hands its plugin list to
 * every chart it builds.
 */
export function registerChartPlugins(...additions: unknown[]): void {
    if (loaded !== undefined) {
        loaded.register(...(additions as never[]));

        return;
    }

    plugins.push(...additions);
}

/**
 * Loads Chart.js once per page and registers the controllers, elements, scales and plugins
 * v5's eight types need. Later callers share the promise, so a dashboard of six widgets performs
 * one import and one registration.
 */
export function loadChart(): Promise<ChartConstructor> {
    loading ??= import("@/lib/chartRuntime").then((module) => {
        const {
            Chart,
            BarController,
            LineController,
            PieController,
            DoughnutController,
            PolarAreaController,
            RadarController,
            ScatterController,
            BubbleController,
            BarElement,
            LineElement,
            PointElement,
            ArcElement,
            CategoryScale,
            LinearScale,
            RadialLinearScale,
            Filler,
            Legend,
            Tooltip,
            Title,
        } = module;

        Chart.register(
            BarController,
            LineController,
            PieController,
            DoughnutController,
            PolarAreaController,
            RadarController,
            ScatterController,
            BubbleController,
            BarElement,
            LineElement,
            PointElement,
            ArcElement,
            CategoryScale,
            LinearScale,
            RadialLinearScale,
            Filler,
            Legend,
            Tooltip,
            Title,
        );

        // After the built-ins, so a plugin can override one.
        if (plugins.length > 0) {
            Chart.register(...(plugins as Parameters<typeof Chart.register>));
        }

        loaded = Chart as unknown as typeof loaded;

        return Chart as unknown as ChartConstructor;
    }, (error: unknown) => {
        // Not kept: one failed chunk fetch would leave every later chart unavailable until a hard
        // reload, so the next chart asks again, as lazyComponent does for a failed adapter chunk.
        loading = undefined;

        throw error;
    });

    return loading;
}

/**
 * The colour vocabulary resolved to a real CSS colour, read off the live computed style so the
 * chart follows the host's theme. A canvas cannot read a CSS custom property, so the value goes
 * over as a literal. The element is the chart's own container, so a scoped override on an ancestor
 * resolves.
 */
export function chartColorValue(element: Element, color: string | undefined): string {
    const token = color === undefined || color === "primary" ? "--primary" : ownEntry(COLOR_TOKENS, color) ?? customColorToken(color) ?? "--primary";
    const value = getComputedStyle(element).getPropertyValue(token).trim();

    return value === "" ? "currentColor" : value;
}

const COLOR_TOKENS: Record<string, string> = {
    primary: "--primary",
    danger: "--destructive",
    success: "--success",
    warning: "--warning",
    info: "--info",
    gray: "--muted-foreground",
};

/** The palette a multi-series chart cycles through when no series names a colour. */
export const CHART_SERIES_COLORS = ["primary", "info", "success", "warning", "danger", "gray"] as const;

/** The foreground and grid colours the axes and legend paint in, and the card surface behind the chart. */
export function chartChromeColors(element: Element): { text: string; grid: string; surface: string } {
    const style = getComputedStyle(element);
    const text = style.getPropertyValue("--muted-foreground").trim();
    const grid = style.getPropertyValue("--border").trim();
    const surface = style.getPropertyValue("--card").trim();

    return {
        text: text === "" ? "currentColor" : text,
        grid: grid === "" ? "currentColor" : grid,
        surface: surface === "" ? "transparent" : surface,
    };
}

/**
 * Runs `callback` whenever the active colour scheme changes. A canvas holds painted literals that
 * nothing re-resolves when the cascade changes, so a chart drawn in light mode keeps its colours
 * after a switch to dark. Two sources, as in v5: the class the host toggles on the root element,
 * and the operating system's `prefers-color-scheme`.
 *
 * Returns the unsubscribe function.
 */
export function onOrielThemeChange(callback: () => void): () => void {
    if (typeof document === "undefined" || typeof window === "undefined") {
        return () => {};
    }

    const observer = new MutationObserver(callback);

    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-theme", "style"] });

    const query = window.matchMedia("(prefers-color-scheme: dark)");

    query.addEventListener("change", callback);

    return () => {
        observer.disconnect();
        query.removeEventListener("change", callback);
    };
}
