<script setup lang="ts">
import OrielPage from "@/components/OrielPage";
import type { OrielEnvelope, OrielNode } from "@/protocol";
import type { OrielRegistry } from "@/registry";

/**
 * v5's simple layout and page (`components/layout/simple.blade.php`, `header/simple.blade.php`):
 * no shell, one card centred on the screen, the brand above the heading. Core's `SimplePage`
 * renders this component, so a host's layout resolver can leave the shell out for it. The brand
 * is the host's: the `brand` slot, else `brandName`.
 */
withDefaults(defineProps<{
    envelope: OrielEnvelope;
    title?: string;
    heading?: string;
    subheading?: string;
    hasLogo?: boolean;
    brandName?: string;
    regions?: Record<string, OrielNode[]>;
    registry?: OrielRegistry;
}>(), { hasLogo: true });
</script>

<template>
    <div class="bg-background flex min-h-dvh flex-col items-center" data-slot="simple-layout">
        <div class="flex w-full grow items-center justify-center">
            <main id="main-content" tabindex="-1" class="bg-card text-card-foreground ring-foreground/10 my-16 w-full max-w-lg px-6 py-12 shadow-xs ring-1 sm:rounded-xl sm:px-12" data-slot="simple-main">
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
