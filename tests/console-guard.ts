import type { MockInstance } from "vitest";
import { afterEach, beforeEach, expect, vi } from "vitest";

export interface ConsoleSpies {
    warn: MockInstance;
    error: MockInstance;
}

/**
 * The spies of the running test. Installed for every file by tests/setup.ts, which fails any test
 * that lets an unasserted console.warn or console.error escape (including Vue's own dev warnings).
 * A test that expects a warning asserts it, then calls mockClear() on the spy, which is the named
 * allowance: the assertion says what is allowed.
 */
export const consoleSpies = {} as ConsoleSpies;

export function installConsoleGuard(): void {
    beforeEach(() => {
        consoleSpies.warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        consoleSpies.error = vi.spyOn(console, "error").mockImplementation(() => {});
    });

    afterEach(() => {
        const warnCalls = consoleSpies.warn.mock.calls;
        const errorCalls = consoleSpies.error.mock.calls;
        vi.restoreAllMocks();

        expect(warnCalls, "unexpected console.warn calls").toEqual([]);
        expect(errorCalls, "unexpected console.error calls").toEqual([]);
    });
}
