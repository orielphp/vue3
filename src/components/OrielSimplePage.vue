<script setup lang="ts">
import { provide } from "vue";
import OrielPage from "@/components/OrielPage";
import OrielShellUserMenu, { type OrielShellUser } from "@/components/shell/OrielShellUserMenu.vue";
import { orielFormActionsKey } from "@/composables/orielPage";
import { ownEntry } from "@/lib/ownEntry";
import type { OrielEnvelope, OrielNode } from "@/protocol";
import type { OrielRegistry } from "@/registry";

/**
 * v5's simple layout and page (`components/layout/simple.blade.php`, `header/simple.blade.php`):
 * no shell, one card centred on the screen, the brand above the heading. Core's `SimplePage`
 * renders this component, so a host's layout resolver can leave the shell out for it. The brand
 * is the host's: the `brand` slot, else `brandName`. `maxWidth` is v5's getMaxWidth() token, Large
 * by default, or a class string put on the card as v5 does; `fullWidthFormActions` and
 * `formActionsAlignment` reach the page's forms. A host passing its signed in reader as `user` gets
 * v5's top bar, a skip link and the user menu above the card, unless core sends `hasTopbar: false`.
 */
const props = withDefaults(defineProps<{
    envelope: OrielEnvelope;
    title?: string;
    heading?: string;
    subheading?: string;
    hasLogo?: boolean;
    maxWidth?: string;
    fullWidthFormActions?: boolean;
    formActionsAlignment?: string;
    brandName?: string;
    user?: OrielShellUser;
    hasTopbar?: boolean;
    labels?: { userMenu: string; signOut: string; skipToContent: string };
    regions?: Record<string, OrielNode[]>;
    registry?: OrielRegistry;
}>(), { hasLogo: true, hasTopbar: true, labels: () => ({ userMenu: "User menu", signOut: "Sign out", skipToContent: "Skip to content" }) });

// Literals, so Tailwind's scan sees them.
const WIDTHS: Record<string, string> = {
    xs: "max-w-xs",
    sm: "max-w-sm",
    md: "max-w-md",
    lg: "max-w-lg",
    xl: "max-w-xl",
    "2xl": "max-w-2xl",
    "3xl": "max-w-3xl",
    "4xl": "max-w-4xl",
    "5xl": "max-w-5xl",
    "6xl": "max-w-6xl",
    "7xl": "max-w-7xl",
    screen: "max-w-screen",
};

function skipToContent(event: MouseEvent): void {
    event.preventDefault();
    document.getElementById("main-content")?.focus();
}

provide(orielFormActionsKey, { fullWidth: props.fullWidthFormActions, alignment: props.formActionsAlignment });
</script>

<template>
    <div class="bg-background flex min-h-dvh flex-col items-center" data-slot="simple-layout">
        <template v-if="user !== undefined && hasTopbar">
            <a
                href="#main-content"
                class="sr-only z-50 rounded-md bg-background px-3 py-2 text-sm font-medium text-foreground shadow-sm focus:not-sr-only focus:fixed focus:start-2 focus:top-2"
                data-slot="simple-skip-link"
                @click="skipToContent"
            >
                {{ labels.skipToContent }}
            </a>
            <div class="absolute end-0 top-0 flex h-16 items-center gap-x-4 pe-4 md:pe-6 lg:pe-8" data-slot="simple-topbar">
                <OrielShellUserMenu :user="user" :labels="labels" />
            </div>
        </template>
        <div class="flex w-full grow items-center justify-center">
            <main id="main-content" tabindex="-1" class="bg-card text-card-foreground ring-foreground/10 my-16 w-full px-6 py-12 shadow-xs ring-1 sm:rounded-xl sm:px-12" :class="maxWidth === undefined ? 'max-w-lg' : (ownEntry(WIDTHS, maxWidth) ?? maxWidth)" data-slot="simple-main">
                <div class="grid auto-cols-fr gap-y-6">
                    <header v-if="heading || subheading || (hasLogo && ($slots.brand || brandName))" class="flex flex-col items-center" data-slot="simple-header">
                        <div v-if="hasLogo && ($slots.brand || brandName)" class="mb-4 text-xl font-bold" data-slot="simple-brand">
                            <slot name="brand">{{ brandName }}</slot>
                        </div>
                        <h1 v-if="heading" class="text-foreground text-center text-2xl font-bold tracking-tight">{{ heading }}</h1>
                        <p v-if="subheading" class="text-muted-foreground mt-2 text-center text-sm">{{ subheading }}</p>
                    </header>
                    <OrielPage :envelope="envelope" :title="title" :regions="regions" :registry="registry" />
                </div>
            </main>
        </div>
    </div>
</template>
