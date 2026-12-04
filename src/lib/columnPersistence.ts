import type { PersistedState } from "@/composables/orielColumnManager";
import { pushInlineBag } from "@/lib/inlineBag";
import { sendJson } from "@/lib/nonVisit";
import { decodeWrite } from "@/lib/nonVisitWrite";

/**
 * Posts a table's column state to its page's columns endpoint, one request at a time: a change made
 * while one is in flight waits, and only the latest waiting state is sent, so the host ends on the
 * reader's last layout without a request per keypress.
 */
export function columnStateSender(
    url: string,
    onFailure: (failure: { message?: string; spokenByServer: boolean; expired: boolean; throttled: boolean; forbidden: boolean }) => void,
): (state: PersistedState) => void {
    let inFlight = false;
    let waiting: PersistedState | null = null;

    async function send(state: PersistedState): Promise<void> {
        inFlight = true;

        const response = decodeWrite(await sendJson("post", url, { columns: state }));

        pushInlineBag(response.oriel);

        if (!response.ok) {
            onFailure({
                message: response.error,
                spokenByServer: (response.oriel?.notifications?.length ?? 0) > 0,
                expired: response.expired,
                throttled: response.throttled,
                forbidden: response.forbidden,
            });
        }

        inFlight = false;

        if (waiting !== null) {
            const next = waiting;

            waiting = null;
            void send(next);
        }
    }

    return (state) => {
        if (inFlight) {
            waiting = state;

            return;
        }

        void send(state);
    };
}
