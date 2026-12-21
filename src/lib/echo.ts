/**
 * The two Laravel Echo channel methods the shell uses, as a structural type: the renderer imports
 * no `laravel-echo`. A real `Echo` private channel satisfies it. `stopListening` takes the
 * callback so the shell removes only its own listeners, which Echo 2.x supports.
 */
export interface OrielEchoChannel {
    listen(event: string, callback: (payload: unknown) => void): unknown;
    stopListening(event: string, callback?: (payload: unknown) => void): unknown;
}

/** What `new Echo(...)` gives the application, as far as the shell needs it. */
export interface OrielEcho {
    private(channel: string): OrielEchoChannel;
}

export function isOrielEcho(value: unknown): value is OrielEcho {
    return typeof value === "object" && value !== null && typeof (value as { private?: unknown }).private === "function";
}
