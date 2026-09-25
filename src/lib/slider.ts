/**
 * The slider's wire props (ADR-0105), each under its v5 setter's name. The core
 * omits every one at its v5 default, so absent means default here.
 */
export interface SliderConfig {
    default?: number | number[];
    minValue?: number;
    maxValue?: number;
    step?: number;
    decimalPlaces?: number;
    rangePadding?: number | [number, number];
    fillTrack?: boolean[];
    vertical?: boolean;
    rtl?: boolean;
    behavior?: string;
    tooltips?: boolean | boolean[];
    pipsMode?: "range" | "steps" | "positions" | "count" | "values";
    pipsDensity?: number;
    pipsValues?: number | number[];
    steppedPips?: boolean;
    nonLinearPoints?: Record<string, number | [number, number]>;
    minDifference?: number;
    maxDifference?: number;
}

export type SliderValue = number | number[];

/**
 * The option object `noUiSlider.create()` takes, as far as this renderer fills
 * it. Declared here rather than imported, so the one component that loads
 * noUiSlider is the only module that names it (ADR-0105 D1, the wrap contract).
 */
export interface SliderOptions {
    behaviour: string;
    direction: "ltr" | "rtl";
    connect: boolean | boolean[];
    format: { to: (value: number) => number; from: (value: string) => number };
    limit?: number;
    margin?: number;
    orientation: "horizontal" | "vertical";
    padding?: number | [number, number];
    pips?: { density: number; mode: string; stepped: boolean; values?: number | number[] };
    range: Record<string, number | [number, number]>;
    start: SliderValue;
    step?: number;
    tooltips: boolean | boolean[];
}

const MIN = 0;
const MAX = 100;

function paddingStart(config: SliderConfig): number {
    const padding = config.rangePadding;

    return Array.isArray(padding) ? padding[0] : (padding ?? 0);
}

function paddingEnd(config: SliderConfig): number {
    const padding = config.rangePadding;

    return Array.isArray(padding) ? padding[1] : (padding ?? 0);
}

/**
 * Where noUiSlider draws a value, as 15.8.1 computes it (`checkHandlePosition()`
 * then `getStep()`): kept inside the padding, then rounded to the NEAREST step
 * counted from the minimum, ties up, even when that lands past the padding, and
 * kept on the track. The maximum itself is reached only with no end padding. A
 * non-linear track steps per section, so it is only kept inside.
 */
function landing(value: number, config: SliderConfig): number {
    const min = config.minValue ?? MIN;
    const max = config.maxValue ?? MAX;
    const end = paddingEnd(config);
    const kept = Math.min(Math.max(value, min + paddingStart(config)), max - end);
    const step = config.step;

    if (step === undefined || step <= 0 || config.nonLinearPoints !== undefined || (end === 0 && kept >= max)) {
        return kept;
    }

    const stepped = Number((min + Math.floor((kept - min) / step + 0.5) * step).toPrecision(12));

    return Math.min(Math.max(stepped, min), max);
}

/**
 * What a slider seeds: its default, else v5's minimum, each moved to where the
 * handle is drawn (ADR-0105 D4). v5 seeds the minimum (`Slider.php:87`), which a
 * range padding puts out of reach, and noUiSlider snaps a value off the step or
 * off the track, so the handle drew one value while the state held another,
 * which an untouched submit then posted and the field's own rules could refuse.
 */
export function sliderSeed(config: SliderConfig): SliderValue {
    const seed = config.default ?? config.minValue ?? MIN;

    return Array.isArray(seed) ? seed.map((value) => landing(value, config)) : landing(seed, config);
}

/** The decimals a step is written with, noUiSlider's own `countDecimals()`. */
function stepDecimals(step: number): number {
    const [mantissa = "", exponent] = String(step).split("e-");
    const decimals = (mantissa.split(".")[1] ?? "").length + (exponent === undefined ? 0 : Number(exponent));

    return Math.min(decimals, 20);
}

/**
 * v5's `format` (`slider.js:36-42`): a value rounded to `decimalPlaces` when it
 * is set, as a number, so the state is a number. Past v5, a stepped slider with
 * no decimal places is rounded to its step's decimals: noUiSlider reads a value
 * back from a percentage, so on a track the step does not divide it hands over
 * 20.000000000000004, which v5 posts as it is (measured on 0 to 95 by 10).
 */
export function sliderFormat(config: SliderConfig): { to: (value: number) => number; from: (value: string) => number } {
    const places = config.decimalPlaces ?? (config.step === undefined ? undefined : stepDecimals(config.step));

    return {
        to: (value) => (places === undefined ? value : +value.toFixed(places)),
        from: (value) => +value,
    };
}

/**
 * The options v5 hands `noUiSlider.create()` (`slider.js:32-65`), option for
 * option, from the wire props. `rtl` is resolved by the caller, since unset it
 * reads the page's direction, which only the mounted element knows.
 */
export function sliderOptions(config: SliderConfig, start: SliderValue, rtl: boolean): SliderOptions {
    return {
        behaviour: config.behavior ?? "tap",
        direction: rtl ? "rtl" : "ltr",
        connect: config.fillTrack ?? false,
        format: sliderFormat(config),
        limit: config.maxDifference,
        margin: config.minDifference,
        orientation: config.vertical === true ? "vertical" : "horizontal",
        padding: config.rangePadding,
        // v5 passes no pip formatter unless its RawJs one is set, so noUiSlider
        // labels a pip with its own default, the value rounded to a whole number.
        pips:
            config.pipsMode === undefined
                ? undefined
                : {
                      density: config.pipsDensity ?? 10,
                      mode: config.pipsMode,
                      stepped: config.steppedPips ?? false,
                      values: config.pipsValues,
                  },
        range: {
            min: config.minValue ?? MIN,
            ...(config.nonLinearPoints ?? {}),
            max: config.maxValue ?? MAX,
        },
        start: Array.isArray(start) ? [...start] : start,
        step: config.step,
        tooltips: config.tooltips ?? false,
    };
}

/** The value noUiSlider reports, in the state's shape: one number, or one per handle. */
export function sliderState(values: Array<number | string>): SliderValue {
    const numbers = values.map((value) => +value);

    return numbers.length > 1 ? numbers : (numbers[0] ?? MIN);
}

/** Whether two states hold the same numbers, so a set that changes nothing is skipped. */
export function sameSliderValue(left: SliderValue | undefined, right: SliderValue | undefined): boolean {
    const a = Array.isArray(left) ? left : [left];
    const b = Array.isArray(right) ? right : [right];

    return a.length === b.length && a.every((value, index) => value === b[index]);
}
