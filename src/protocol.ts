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
 * Dev/prod switch per ADR-0002 tolerance rules. Kept as a call-time check
 * so the consumer bundler's static NODE_ENV replacement decides, and tests
 * can stub the environment.
 */
export function isDev(): boolean {
    return process.env.NODE_ENV !== "production";
}
