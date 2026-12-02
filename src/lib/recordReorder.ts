import { sendJson } from "@/lib/nonVisit";
import { decodeWrite, toWriteMethod, type WriteResponse } from "@/lib/nonVisitWrite";

/**
 * The non-navigating reorder claim, shaped like the cell edit. A visit would re-run the table
 * query to hand back rows the reader already sees in the order they just set, so the claim posts
 * on its own, the server answers with its inline bag only, and the client keeps its optimistic
 * order.
 *
 * The payload is the full ordered list of the keys the reader saw: a stateless server cannot
 * interpret "moved X to position N" without the order that gave N its meaning, and only a list can
 * express a multi-row move. v5 also sends a `$draggedRecordKey` its server never reads; that is
 * not reproduced.
 *
 * It rides the shared non-visit seam, so it carries a visit's credentials. The request URL keeps
 * the caller's query string: `Table::validateReorder()` resolves the claim's scope from the
 * filter, search and namespace parameters there, so stripping them would refuse every filtered
 * reorder.
 */

export type OrielRecordReorderResponse = WriteResponse;

/** The request body, and the whole of it. */
export interface OrielRecordReorderPayload {
    keys: string[];
}

/**
 * Posts one completed reorder. Never navigates, never throws: a refused claim and
 * a dead network both come back resolved with ok false, because the caller's job
 * in either case is to roll the rows back and say so.
 */
export async function postRecordReorder(
    url: string,
    method: string,
    payload: OrielRecordReorderPayload,
    signal?: AbortSignal,
): Promise<OrielRecordReorderResponse> {
    // The boundary validates under the `keys` key, so a refusal lands there.
    return decodeWrite(await sendJson(toWriteMethod(method), url, payload, signal), ["keys"]);
}
