/**
 * Hand-written mirror of ../oriel/protocol/oriel-protocol.schema.json. Runtime input is never
 * assumed to satisfy these types; the renderer applies the protocol's tolerance rules.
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

export const SUPPORTED_PROTOCOL = 1;

/**
 * The payload key a reactive schema re-evaluation travels under, matching
 * `Oriel\Oriel\Page::REACTIVE_KEY`. Exported so the browser tests asserting the request reference
 * the constant the client sends.
 */
export const REACTIVE_KEY = "_oriel_reactive";
// A page form's "create another" submit (ADR-0160).
export const ANOTHER_KEY = "_oriel_another";

/**
 * The page prop a modal's re-evaluation is answered under, matching
 * `Oriel\Oriel\Page::ACTION_SCOPE_PROP`: the one action the request named, re-serialized against
 * the modal's posted state. A sibling of the envelope, so a modal's round trip leaves the envelope
 * and every page form in it untouched.
 */
export const ACTION_SCOPE_PROP = "actionScope";

/**
 * The payload member naming the action a re-evaluation answers, matching
 * `Oriel\Oriel\Page::REACTIVE_ACTION_KEY`. A page form's re-evaluation never carries it, which is
 * how the server tells the two apart.
 */
export const REACTIVE_ACTION = "action";

/**
 * The payload member naming the region the modal's action was opened from, matching
 * `Oriel\Oriel\Page::REACTIVE_REGION_KEY`; absent for an action in the page's own content. With it
 * the server builds only that scope.
 */
export const REACTIVE_REGION = "region";

/**
 * The payload member naming the row a row action's modal was opened from, matching
 * `Oriel\Oriel\Page::REACTIVE_RECORD_KEY`. The server draws that modal against the row's record,
 * so a modal holding a `record` prop sends it on every round trip.
 */
export const REACTIVE_RECORD = "record";

/**
 * The payload member naming the outer row, beside `record`, for a row action of a table
 * inside another table's row modal, matching `Oriel\Oriel\Page::REACTIVE_OUTER_RECORD_KEY`.
 * The table's node names the outer row as its own `record`, filled by the outer row's
 * substitution, and hands it to each of its rows' actions that names its row, so the server
 * asks the outer row action about the outer row before it answers the inner one.
 */
export const REACTIVE_OUTER_RECORD = "outerRecord";

/**
 * Every outer row of a row action's modal, outermost first, from the node's `outerRecords`, as the
 * call route's `outer` carries them, matching `Oriel\Oriel\Page::REACTIVE_OUTER_RECORDS_KEY`. It
 * reaches a table two or more row modals down, which one outer row cannot.
 */
export const REACTIVE_OUTER_RECORDS = "outerRecords";

/**
 * The payload member naming the page form a re-evaluation answers, matching
 * `Oriel\Oriel\Page::REACTIVE_FORM_KEY`: the form's key, or its action when it has none. The
 * server hands the posted state to that form alone.
 */
export const REACTIVE_FORM = "form";

/**
 * The re-evaluation payload member naming the action whose click sent it, `{action, field?, item?}`,
 * matching `Oriel\Oriel\Page::REACTIVE_CALL_KEY`: the server runs that action's closure, which
 * writes form state.
 */
export const REACTIVE_CALL = "call";

export interface ReactiveCall {
    action: string;
    field?: string;
    item?: number;
}

/**
 * The payload member carrying a nested modal's chain, nearest first, matching
 * `Oriel\Oriel\Page::REACTIVE_PARENTS_KEY`. Only state rides it; the server resolves the
 * parents from its own walk.
 */
export const REACTIVE_PARENTS = "parents";

/**
 * The payload member naming, until a nested modal's first answer lands, the fields still holding
 * what the renderer seeded at first paint, matching `Oriel\Oriel\Page::REACTIVE_OPENING_KEY`. A
 * default drawn from the parents is written into exactly those.
 */
export const REACTIVE_OPENING = "opening";

/**
 * The payload member, a literal true, marking a nested action's mount pass, matching
 * `Oriel\Oriel\Page::REACTIVE_MOUNTING_KEY`: sent on its click before its modal opens, it runs
 * the action's `mountUsing()`, whose failure declines the open.
 */
export const REACTIVE_MOUNTING = "mounting";

/**
 * The page prop a page form's re-evaluation is answered under, matching
 * `Oriel\Oriel\Page::FORM_SCOPE_PROP`: the one form the request named, built
 * against its posted state, beside an envelope the server leaves unbuilt.
 */
export const FORM_SCOPE_PROP = "formScope";

/**
 * Dev/prod switch for the tolerance rules. A call-time check, so the consumer bundler's static
 * NODE_ENV replacement decides and tests can stub the environment.
 */
export function isDev(): boolean {
    return process.env.NODE_ENV !== "production";
}
