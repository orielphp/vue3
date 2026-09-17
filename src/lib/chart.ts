/**
 * ADR-0059 D1: the Chart.js loader, and the third standing-rule-2 exception.
 *
 * `chart.js` is an OPTIONAL peer dependency, externalised in the library build
 * and reached only through the dynamic `import()` below, so a consumer whose
 * pages carry no chart and no stat sparkline never downloads a byte of it.
 * Every wire semantic lives in the adapters; this module knows nothing about
 * the protocol beyond the shapes it is handed.
 *
 * REGISTRATION IS MODULAR, where v5 imports `chart.js/auto`. Its own sparkline
 * moved the same way between 5.6.7 and 5.7.6 (206,491 bytes to 148,033), which
 * is the strongest evidence that this is the maintained direction rather than a
 * micro-optimisation. The set below is exactly what v5's eight chart types
 * need and nothing more.
 *
 * EXPLICITLY OUT, and the consequence stated rather than discovered later:
 * `chartjs-adapter-luxon` and `luxon`, which v5 bundles alongside Chart.js for
 * its time scale. No `TimeScale` or `TimeSeriesScale` is registered, so a date
 * axis is a category axis whose labels the SERVER formatted. That is a thing a
 * server-driven framework can always do, and it keeps two more dependencies and
 * a date-formatting dialect out of the renderer.
 */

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

/**
 * Loads Chart.js once per page and registers the controllers, elements, scales
 * and plugins v5's eight types need. Subsequent callers share the same promise,
 * so a dashboard of six widgets performs one import and one registration.
 */
/**
 * Chart.js plugins an application registered (ADR-0082), applied the first time
 * the library loads and to every chart after it.
 *
 * WHY THIS IS A CLIENT SEAM RATHER THAN A PROP. v5's own answer is the same
 * one: its documentation registers a plugin in JavaScript, because a plugin IS
 * a JavaScript object with hook functions on it and there is no wire shape for
 * that. Nothing crosses the protocol here, which is why the member is a
 * registration point rather than a node change.
 *
 * NOT THE ADR-0077 COMPONENT HATCH, which was checked because it is exactly the
 * kind of general escape hatch that could subsume a narrower need. It answers a
 * different question: how an application registers a new WIRE NODE TYPE. This
 * extends an existing node's internal third-party instantiation, which the
 * hatch says nothing about.
 */
const plugins: unknown[] = [];

/**
 * Registers Chart.js plugins for every chart this renderer draws. Call it once,
 * before the first chart mounts; a plugin registered after a chart has drawn
 * reaches the next one rather than redrawing that one, which is Chart.js's own
 * behaviour rather than a limitation added here.
 */
export function registerChartPlugins(...additions: unknown[]): void {
    plugins.push(...additions);
}

export function loadChart(): Promise<ChartConstructor> {
    loading ??= import("chart.js").then((module) => {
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

        // ADR-0082: whatever the application registered, after the built-ins so
        // a plugin can override one rather than being overridden by it.
        if (plugins.length > 0) {
            Chart.register(...(plugins as Parameters<typeof Chart.register>));
        }

        return Chart as unknown as ChartConstructor;
    });

    return loading;
}

/**
 * The ADR-0008 colour vocabulary resolved to a real CSS colour, read off the
 * live computed style so the chart follows the host's theme and the ADR-0010
 * light/dark switch without a second source of truth.
 *
 * Chart.js paints into a canvas, which no CSS custom property can reach, so the
 * value has to be read out of the cascade and handed over as a literal. The
 * element passed in is the chart's own container, so a scoped override on an
 * ancestor resolves correctly.
 */
export function chartColorValue(element: Element, color: string | undefined): string {
    const token = color === undefined || color === "primary" ? "--primary" : COLOR_TOKENS[color] ?? "--primary";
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

/** The foreground and grid colours the axes and legend paint in. */
export function chartChromeColors(element: Element): { text: string; grid: string } {
    const style = getComputedStyle(element);
    const text = style.getPropertyValue("--muted-foreground").trim();
    const grid = style.getPropertyValue("--border").trim();

    return {
        text: text === "" ? "currentColor" : text,
        grid: grid === "" ? "currentColor" : grid,
    };
}

/**
 * Runs `callback` whenever the active colour scheme changes.
 *
 * A canvas holds PAINTED LITERALS: `chartColorValue()` resolves a CSS custom
 * property to a concrete colour at draw time, and nothing re-resolves it when
 * the cascade changes underneath. So a chart drawn in light mode keeps its
 * light-mode colours after the reader flips to dark, which is a defect the
 * visual pass found and no test could have: presence, axe and the data table
 * all pass on a chart painted in the wrong palette.
 *
 * Two sources, because ADR-0010 has two: the host toggles a class on the root
 * element, and the operating system reports its own preference. v5 watches the
 * same pair (an Alpine store effect plus a `prefers-color-scheme` listener).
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
