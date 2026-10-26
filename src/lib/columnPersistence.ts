import type { PersistedState } from "@/composables/orielColumnManager";
import { type NonVisitFailure, sendJson } from "@/lib/nonVisit";

/**
 * Posts a table's column state to its page's columns endpoint, one request at a time: a change made
 * while one is in flight waits, and only the latest waiting state is sent, so the host ends on the
 * reader's last layout without a request per keypress.
 */
export function columnStateSender(url: string, onFailure: (failure: NonVisitFailure) => void): (state: PersistedState) => void {
    let inFlight = false;
    let waiting: PersistedState | null = null;

    async function send(state: PersistedState): Promise<void> {
        inFlight = true;

        const result = await sendJson("post", url, { columns: state });

        if (!result.ok) {
            onFailure(result.failure);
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
