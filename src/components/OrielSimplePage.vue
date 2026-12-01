<script setup lang="ts">
import { provide } from "vue";
import OrielPage from "@/components/OrielPage";
import { orielFormActionsKey } from "@/composables/orielPage";
import type { OrielEnvelope, OrielNode } from "@/protocol";
import type { OrielRegistry } from "@/registry";

/**
 * v5's simple layout and page (`components/layout/simple.blade.php`, `header/simple.blade.php`):
 * no shell, one card centred on the screen, the brand above the heading. Core's `SimplePage`
 * renders this component, so a host's layout resolver can leave the shell out for it. The brand
 * is the host's: the `brand` slot, else `brandName`. `maxWidth` is v5's getMaxWidth() token, Large
 * by default; `fullWidthFormActions` and `formActionsAlignment` reach the page's forms.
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
    regions?: Record<string, OrielNode[]>;
    registry?: OrielRegistry;
}>(), { hasLogo: true });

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

provide(orielFormActionsKey, { fullWidth: props.fullWidthFormActions, alignment: props.formActionsAlignment });
</script>

<template>
    <div class="bg-background flex min-h-dvh flex-col items-center" data-slot="simple-layout">
        <div class="flex w-full grow items-center justify-center">
            <main id="main-content" tabindex="-1" class="bg-card text-card-foreground ring-foreground/10 my-16 w-full px-6 py-12 shadow-xs ring-1 sm:rounded-xl sm:px-12" :class="WIDTHS[maxWidth ?? 'lg'] ?? 'max-w-lg'" data-slot="simple-main">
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
