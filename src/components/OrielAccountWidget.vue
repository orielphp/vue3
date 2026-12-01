<script setup lang="ts">
import { router } from "@inertiajs/vue3";
import { LogOut } from "@lucide/vue";
import { computed } from "vue";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

/**
 * v5's account widget (`widgets/account-widget.blade.php`): the reader's avatar or initials, "Welcome", the
 * name, and Sign out posting to the application's url. The post is an Inertia visit, which sends
 * the XSRF token as the shell's sign out does; the label hides below `sm` as v5's `labeled-from`.
 */
const props = defineProps<{
    name: string;
    logoutUrl: string;
    /** Decorative beside the name, as the shell's user avatar. */
    avatarUrl?: string;
    translations?: { welcome?: string; logout?: string };
}>();

// v5's default avatar draws the name's initials, as the shell's user menu does.
const initials = computed(() =>
    props.name
        .split(/\s+/)
        .filter((part) => part !== "")
        .slice(0, 2)
        .map((part) => part.charAt(0).toUpperCase())
        .join(""),
);

const logoutLabel = computed(() => props.translations?.logout ?? "Sign out");
</script>

<template>
    <Card data-slot="account-widget">
        <CardContent class="flex items-center gap-x-3">
            <img v-if="avatarUrl !== undefined" :src="avatarUrl" alt="" loading="lazy" class="size-10 shrink-0 rounded-full object-cover" data-slot="account-widget-avatar">
            <span v-else class="bg-muted text-foreground flex size-10 shrink-0 items-center justify-center rounded-full text-sm font-medium" aria-hidden="true" data-slot="account-widget-initials">{{ initials }}</span>
            <div class="flex-1">
                <h2 class="text-foreground text-base leading-6 font-semibold">{{ translations?.welcome ?? "Welcome" }}</h2>
                <p class="text-muted-foreground text-sm" data-slot="account-widget-name">{{ name }}</p>
            </div>
            <Button type="button" variant="outline" class="my-auto" data-slot="account-widget-logout" @click="router.post(logoutUrl)">
                <LogOut aria-hidden="true" />
                <span class="max-sm:sr-only">{{ logoutLabel }}</span>
            </Button>
        </CardContent>
    </Card>
</template>
