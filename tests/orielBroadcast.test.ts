import { mount } from "@vue/test-utils";
import { defineComponent, h, nextTick, reactive, ref } from "vue";
import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from "vitest";

// Live notifications (core ADR-0035 amendment): the renderer opens no socket. An Echo the
// application made is handed in, and these tests give it a fake with Echo's two channel methods
// the renderer uses. Nothing here touches laravel-echo or a websocket server.
const hoisted = vi.hoisted(() => ({
    page: null as unknown as { url: string; props: Record<string, unknown> },
    reload: vi.fn<(options: Record<string, unknown>) => void>(),
}));

vi.mock("@inertiajs/vue3", () => ({
    usePage: () => hoisted.page,
    router: { reload: hoisted.reload, on: () => () => undefined },
}));

import { resetInlineBag, inlineNotifications } from "@/lib/inlineBag";
import { useOrielBroadcast } from "@/composables/orielBroadcast";
import { reloadOrielProp } from "@/composables/orielPoll";
import type { OrielEcho } from "@/index";

const NOTIFICATION = ".Illuminate\\Notifications\\Events\\BroadcastNotificationCreated";
const SENT = ".database-notifications.sent";
const BELL = "orielDatabaseNotifications";

class FakeChannel {
    readonly listeners = new Map<string, Set<(payload: unknown) => void>>();

    listen(event: string, callback: (payload: unknown) => void): this {
        this.listeners.set(event, (this.listeners.get(event) ?? new Set()).add(callback));

        return this;
    }

    stopListening(event: string, callback?: (payload: unknown) => void): this {
        if (callback === undefined) {
            this.listeners.delete(event);
        } else {
            this.listeners.get(event)?.delete(callback);
        }

        return this;
    }

    fire(event: string, payload: unknown = {}): void {
        for (const callback of [...(this.listeners.get(event) ?? [])]) {
            callback(payload);
        }
    }

    count(event: string): number {
        return this.listeners.get(event)?.size ?? 0;
    }
}

function fakeEcho() {
    const channels = new Map<string, FakeChannel>();
    const privateCalls: string[] = [];
    const echo: OrielEcho = {
        private(name: string) {
            privateCalls.push(name);
            const channel = channels.get(name) ?? new FakeChannel();
            channels.set(name, channel);

            return channel;
        },
    };

    return { echo, channels, privateCalls, channel: (name: string) => channels.get(name) as FakeChannel };
}

const toast = (extra: Record<string, unknown> = {}) => ({ id: "greeting", title: "Order created", format: "oriel", type: "Oriel\\Oriel\\Notifications\\BroadcastNotification", ...extra });

function setPage(props: Record<string, unknown>): void {
    hoisted.page = reactive({ url: "/", props });
}

function mountBroadcast(options: Parameters<typeof useOrielBroadcast>[0] = {}) {
    return mount(
        defineComponent({
            setup() {
                useOrielBroadcast(options);

                return () => h("div");
            },
        }),
    );
}

beforeEach(() => {
    hoisted.reload.mockClear();
    resetInlineBag();
    setPage({ orielBroadcast: { channel: "App.Models.User.1" }, [BELL]: { unread: 0, notifications: [] } });
    delete (window as { Echo?: unknown }).Echo;
});

afterEach(() => {
    delete (window as { Echo?: unknown }).Echo;

    // The reload bookkeeping is module state: finish whatever a test left in flight, and what that sends in turn.
    for (let round = 0; round < 5; round++) {
        const calls = [...hoisted.reload.mock.calls];
        hoisted.reload.mockClear();

        for (const [options] of calls) {
            (options as { onFinish?: () => void }).onFinish?.();
        }
    }
});

describe("the structural type", () => {
    it("accepts the shape of Echo's private channel, whose methods take a CallableFunction and return the channel", () => {
        interface EchoLikeChannel {
            listen(event: string, callback: CallableFunction): this;
            stopListening(event: string, callback?: CallableFunction): this;
            notification(callback: CallableFunction): this;
        }
        interface EchoLike {
            private(channel: string): EchoLikeChannel;
            leave(channel: string): void;
        }

        expectTypeOf<EchoLike>().toExtend<OrielEcho>();
    });
});

describe("subscription", () => {
    it("subscribes on mount to the shared channel, once per event", () => {
        const fake = fakeEcho();

        mountBroadcast({ echo: fake.echo });

        expect(fake.privateCalls).toEqual(["App.Models.User.1"]);
        expect(fake.channel("App.Models.User.1").count(NOTIFICATION)).toBe(1);
        expect(fake.channel("App.Models.User.1").count(SENT)).toBe(1);
    });

    it("does nothing, and says nothing, with no Echo", () => {
        expect(() => mountBroadcast()).not.toThrow();
        expect(hoisted.reload).not.toHaveBeenCalled();
    });

    it("does nothing with no shared channel, a guest or an application without a broadcaster", () => {
        const fake = fakeEcho();
        setPage({ orielBroadcast: null });
        mountBroadcast({ echo: fake.echo });
        setPage({});
        mountBroadcast({ echo: fake.echo });

        expect(fake.privateCalls).toEqual([]);
    });

    it("ignores a window.Echo that is not an Echo", () => {
        (window as { Echo?: unknown }).Echo = { somethingElse: true };

        expect(() => mountBroadcast()).not.toThrow();
    });

    it("takes the echo option over window.Echo", () => {
        const own = fakeEcho();
        const ambient = fakeEcho();
        (window as { Echo?: unknown }).Echo = ambient.echo;

        mountBroadcast({ echo: own.echo });

        expect(own.privateCalls).toEqual(["App.Models.User.1"]);
        expect(ambient.privateCalls).toEqual([]);
    });

    it("falls back to window.Echo", () => {
        const ambient = fakeEcho();
        (window as { Echo?: unknown }).Echo = ambient.echo;

        mountBroadcast();

        expect(ambient.privateCalls).toEqual(["App.Models.User.1"]);
    });

    it("takes an echo given as a getter, read at subscription time", () => {
        const fake = fakeEcho();

        mountBroadcast({ echo: () => fake.echo });

        expect(fake.privateCalls).toEqual(["App.Models.User.1"]);
    });

    it("takes the channel option over the shared prop, so a host without the shell can name it", () => {
        const fake = fakeEcho();

        mountBroadcast({ echo: fake.echo, channel: "users.9" });

        expect(fake.privateCalls).toEqual(["users.9"]);
    });
});

describe("a broadcast toast", () => {
    it("lands in the inline store the toaster already draws, once, with its own id", () => {
        const fake = fakeEcho();
        mountBroadcast({ echo: fake.echo });

        fake.channel("App.Models.User.1").fire(NOTIFICATION, toast({ status: "success", actions: [{ type: "action", props: { label: "View", url: "/orders/1" } }] }));

        expect(inlineNotifications().value).toEqual([
            { id: "greeting", title: "Order created", status: "success", actions: [{ type: "action", props: { label: "View", url: "/orders/1" } }] },
        ]);
    });

    it("drops a payload of another format, with no id, or with a title that is not text", () => {
        const fake = fakeEcho();
        mountBroadcast({ echo: fake.echo });
        const channel = fake.channel("App.Models.User.1");

        channel.fire(NOTIFICATION, toast({ format: "other" }));
        channel.fire(NOTIFICATION, toast({ id: undefined }));
        channel.fire(NOTIFICATION, toast({ title: 5 }));
        channel.fire(NOTIFICATION, "text");
        channel.fire(NOTIFICATION, null);

        expect(inlineNotifications().value).toEqual([]);
    });

    it("does not reload the bell for a toast", () => {
        const fake = fakeEcho();
        mountBroadcast({ echo: fake.echo });

        fake.channel("App.Models.User.1").fire(NOTIFICATION, toast());

        expect(hoisted.reload).not.toHaveBeenCalled();
    });
});

describe("the database event", () => {
    it("reloads only the bell prop, as a background follow up that keeps the url and the errors", () => {
        const fake = fakeEcho();
        mountBroadcast({ echo: fake.echo });

        fake.channel("App.Models.User.1").fire(SENT);

        expect(hoisted.reload).toHaveBeenCalledTimes(1);
        expect(hoisted.reload.mock.calls[0]?.[0]).toMatchObject({ only: [BELL], preserveErrors: true, preserveUrl: true });
    });

    it("does nothing when the page has no bell to refresh", () => {
        const fake = fakeEcho();
        setPage({ orielBroadcast: { channel: "App.Models.User.1" } });
        mountBroadcast({ echo: fake.echo });

        fake.channel("App.Models.User.1").fire(SENT);

        expect(hoisted.reload).not.toHaveBeenCalled();
    });

    it("coalesces events that arrive during a reload into one more reload", () => {
        const fake = fakeEcho();
        mountBroadcast({ echo: fake.echo });
        const channel = fake.channel("App.Models.User.1");

        channel.fire(SENT);
        channel.fire(SENT);
        channel.fire(SENT);

        expect(hoisted.reload).toHaveBeenCalledTimes(1);

        (hoisted.reload.mock.calls[0]?.[0] as { onFinish: () => void }).onFinish();

        expect(hoisted.reload).toHaveBeenCalledTimes(2);

        (hoisted.reload.mock.calls[1]?.[0] as { onFinish: () => void }).onFinish();

        expect(hoisted.reload).toHaveBeenCalledTimes(2);

        channel.fire(SENT);

        expect(hoisted.reload).toHaveBeenCalledTimes(3);
    });

    it("reloads again at once when nothing arrived during the one before", () => {
        reloadOrielProp(BELL);
        (hoisted.reload.mock.calls[0]?.[0] as { onFinish: () => void }).onFinish();
        reloadOrielProp(BELL);

        expect(hoisted.reload).toHaveBeenCalledTimes(2);
    });
});

describe("cleanup", () => {
    it("removes only its own callbacks on unmount and leaves the channel and the app's listeners alone", () => {
        const fake = fakeEcho();
        const channel = fake.echo.private("App.Models.User.1") as FakeChannel;
        const own = vi.fn();
        channel.listen(NOTIFICATION, own);
        channel.listen(SENT, own);
        const leave = vi.fn();
        (fake.echo as unknown as { leave: () => void }).leave = leave;

        const wrapper = mountBroadcast({ echo: fake.echo });

        expect(channel.count(NOTIFICATION)).toBe(2);

        wrapper.unmount();

        expect([channel.count(NOTIFICATION), channel.count(SENT)]).toEqual([1, 1]);
        channel.fire(NOTIFICATION, toast());
        expect(own).toHaveBeenCalledTimes(1);
        expect(inlineNotifications().value).toEqual([]);
        expect(leave).not.toHaveBeenCalled();
    });

    it("moves to the new channel when the shared channel changes", async () => {
        const fake = fakeEcho();
        const channel = ref<string | null>("App.Models.User.1");
        mountBroadcast({ echo: fake.echo, channel });

        channel.value = "App.Models.User.2";
        await nextTick();

        expect(fake.channel("App.Models.User.1").count(NOTIFICATION)).toBe(0);
        expect(fake.channel("App.Models.User.1").count(SENT)).toBe(0);
        expect(fake.channel("App.Models.User.2").count(NOTIFICATION)).toBe(1);

        channel.value = null;
        await nextTick();

        expect(fake.channel("App.Models.User.2").count(SENT)).toBe(0);
    });

    it("follows the shared prop through a sign out", async () => {
        const fake = fakeEcho();
        const wrapper = mountBroadcast({ echo: fake.echo });

        hoisted.page.props.orielBroadcast = null;
        await nextTick();

        expect(fake.channel("App.Models.User.1").count(NOTIFICATION)).toBe(0);
        wrapper.unmount();
    });
});
