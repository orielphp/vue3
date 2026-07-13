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
 * Dev/prod switch per ADR-0002 tolerance rules. Kept as a call-time check
 * so the consumer bundler's static NODE_ENV replacement decides, and tests
 * can stub the environment.
 */
export function isDev(): boolean {
    return process.env.NODE_ENV !== "production";
}
