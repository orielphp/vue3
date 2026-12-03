import { router } from "@inertiajs/vue3";
import { withPageQuery } from "@/lib/bulkActions";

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
