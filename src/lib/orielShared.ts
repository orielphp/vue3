import type { OrielNode } from "@/protocol";

type NotificationStatus = "success" | "warning" | "danger" | "info";

/** One toast as core's `Notification::toArray()` sends it. */
export interface SharedNotification {
    id: string;
    title?: string;
    body?: string;
    status?: NotificationStatus;
    /** Milliseconds or the 'persistent' sentinel, v5's encoding. */
    duration?: number | string;
    icon?: string;
    iconColor?: string;
    actions?: OrielNode[];
}

/** A flashed client transition as core's `Effect::toArray()` sends it. */
export interface SharedEffect {
    id: string;
    type: string;
    node?: OrielNode;
    target?: string;
    region?: string;
    /** The window event's name and optional payload; `payload` is absent rather than empty when there is no data. */
    name?: string;
    payload?: Record<string, unknown>;
    /** The fill-modal effect's values, by field name. */
    values?: Record<string, unknown>;
}

/**
 * The `oriel` page prop, which core's `OrielServiceProvider` shares on every response
 * (`Inertia::always`), as that closure builds it. Every member is optional: a unit test mounts with
 * no page, a host may not publish translations, and a partial reload keeps only what it asked for.
 * Read through `orielShared()`, never cast at the reader.
 */
interface OrielShared {
    notifications?: SharedNotification[];
    effects?: SharedEffect[];
    /** Present, as true, only after an action hook's halt(): the form modal that submitted stays open. */
    halted?: boolean;
    createdOptions?: unknown;
    updatedOptions?: unknown;
    modals?: { close?: string; loading?: string; fetchError?: string; fetchRetry?: string; cancel?: string };
    /** The application's locale as a BCP 47 tag. */
    locale?: string;
    toasts?: { container?: string };
    regions?: { loading?: string; failed?: string; retry?: string };
    forms?: { selectPlaceholder?: string; selectClear?: string };
    errors?: { expired?: string; throttled?: string; forbidden?: string; failed?: string };
}

/** The shared bag of a page, or undefined where there is no page or none shared (a component mounted outside an Inertia app). */
export function orielShared(page: { props?: Record<string, unknown> } | undefined): OrielShared | undefined {
    return page?.props?.oriel as OrielShared | undefined;
}
