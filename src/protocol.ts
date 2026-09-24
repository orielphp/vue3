/**
 * Hand-written mirror of ../oriel/protocol/oriel-protocol.schema.json
 * (codegen is a future ADR). Runtime input is never assumed to satisfy
 * these types; the renderer applies the ADR-0002 tolerance rules.
 */

export interface OrielNode {
    type: string;
    key?: string;
    props?: Record<string, unknown>;
    children?: OrielNode[];
    slots?: Record<string, OrielNode[]>;
}

export interface OrielEnvelope {
    /** Typed number, not literal 1: the wire may declare any version. */
    protocol: number;
    schema: OrielNode;
}

/** The protocol version this renderer declares per ADR-0002. */
export const SUPPORTED_PROTOCOL = 1;

/**
 * The payload key a reactive schema re-evaluation travels under (ADR-0048 D1),
 * matching `Oriel\Oriel\Page::REACTIVE_KEY` on the server.
 *
 * Exported rather than inlined so the browser tests asserting the request (rule 9)
 * reference the same constant the client sends, instead of a second copy of the
 * string that could drift from it silently.
 */
export const REACTIVE_KEY = "_oriel_reactive";

/**
 * The page prop a modal's re-evaluation is answered under (ADR-0102), matching
 * `Oriel\Oriel\Page::ACTION_SCOPE_PROP`: the one action the request named,
 * re-serialized against the modal's posted state. A sibling of the envelope, so
 * a modal's round trip leaves the envelope and every page form in it untouched.
 */
export const ACTION_SCOPE_PROP = "actionScope";

/**
 * The payload member naming the action a re-evaluation answers (ADR-0102),
 * matching `Oriel\Oriel\Page::REACTIVE_ACTION_KEY`. A page form's own
 * re-evaluation never carries it, which is how the server tells the two apart.
 */
export const REACTIVE_ACTION = "action";

/**
 * The payload member naming the region the modal's action was opened from
 * (ADR-0102), matching `Oriel\Oriel\Page::REACTIVE_REGION_KEY`, and absent for an
 * action in the page's own content. With it the server builds only that scope.
 */
export const REACTIVE_REGION = "region";

/**
 * Dev/prod switch per ADR-0002 tolerance rules. Kept as a call-time check
 * so the consumer bundler's static NODE_ENV replacement decides, and tests
 * can stub the environment.
 */
export function isDev(): boolean {
    return process.env.NODE_ENV !== "production";
}
