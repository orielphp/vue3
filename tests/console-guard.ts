import type { MockInstance } from "vitest";
import { afterEach, beforeEach, expect, vi } from "vitest";

export interface ConsoleSpies {
    warn: MockInstance;
    error: MockInstance;
}

/**
 * Fails any test that lets an unasserted console.warn or console.error
 * escape (including Vue's own dev warnings). Tests that expect a warning
 * must assert it, then mockClear() the spy.
 */
export function installConsoleGuard(): ConsoleSpies {
    const spies = {} as ConsoleSpies;

    beforeEach(() => {
        spies.warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        spies.error = vi.spyOn(console, "error").mockImplementation(() => {});
    });

    afterEach(() => {
        const warnCalls = spies.warn.mock.calls;
        const errorCalls = spies.error.mock.calls;
        vi.restoreAllMocks();

        expect(warnCalls, "unexpected console.warn calls").toEqual([]);
        expect(errorCalls, "unexpected console.error calls").toEqual([]);
    });

    return spies;
}
