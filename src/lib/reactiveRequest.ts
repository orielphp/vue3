import { router } from "@inertiajs/vue3";
import { type OrielParentLink, parentPayload } from "@/composables/orielParents";
import { withPageQuery } from "@/lib/bulkActions";
import { REACTIVE_ACTION, REACTIVE_OUTER_RECORDS, REACTIVE_PARENTS, REACTIVE_RECORD, REACTIVE_REGION } from "@/protocol";
import type { OrielNode } from "@/protocol";

type VisitOptions = Parameters<typeof router.post>[2];

/**
 * A reactive round trip: the form's state posted to the page's re-evaluation endpoint. Every one
 * merges the page's query onto the endpoint and keeps the page, its scroll, its errors and its
 * address as they were; what it asks for (`only`), its lane and its callbacks stay the caller's.
 * The endpoint is POST-only and exists to rebuild the page, so the browser's location stays the
 * page's own URL: otherwise a later ValidationException redirect (which prefers Referer) would
 * GET-follow this POST-only route and render a 405 instead of the messages.
 *
 * The body is a plain nested object, which is what a submit sends too; Inertia's
 * FormDataConvertible does not describe that shape, so the cast lives here once.
 */
export function postReactive(url: string, body: Record<string, unknown>, options: VisitOptions): void {
    router.post(withPageQuery(url), body as unknown as Parameters<typeof router.post>[1], {
        ...options,
        preserveState: true,
        preserveScroll: true,
        preserveErrors: true,
        preserveUrl: true,
    });
}

/**
 * What an action node says about the modal it opens: the key its round trips name it by (core
 * sends `reactiveKey` where a table's action shares a key with a page action, v5's table
 * context), the row it was drawn for and every row on the path to its table.
 */
export function modalIdentityOf(node: OrielNode): { action: string | undefined; record: string | undefined; outerRecords: readonly string[] } {
    const { reactiveKey, record, outerRecords } = node.props ?? {};

    return {
        action: typeof reactiveKey === "string" ? reactiveKey : node.key,
        record: typeof record === "string" ? record : undefined,
        outerRecords: Array.isArray(outerRecords) ? (outerRecords as string[]) : [],
    };
}

/** The members of a modal's round trip that name its scope, in the order the server reads them. */
export function modalScopeBody(
    identity: { action: string; region?: string; record?: string; outerRecords: readonly string[] },
    links: OrielParentLink[],
): Record<string, unknown> {
    return {
        [REACTIVE_ACTION]: identity.action,
        ...(identity.region === undefined ? {} : { [REACTIVE_REGION]: identity.region }),
        ...(identity.record === undefined ? {} : { [REACTIVE_RECORD]: identity.record }),
        ...(identity.outerRecords.length === 0 ? {} : { [REACTIVE_OUTER_RECORDS]: identity.outerRecords }),
        ...(links.length > 0 ? { [REACTIVE_PARENTS]: parentPayload(links) } : {}),
    };
}
