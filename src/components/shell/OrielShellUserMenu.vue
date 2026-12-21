<script setup lang="ts">
import { Link, router } from "@inertiajs/vue3";
import { LogOut } from "@lucide/vue";
import { computed, ref } from "vue";
import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import OrielHookSlot from "@/components/OrielHookSlot";
import OrielShellProfileItems from "@/components/shell/OrielShellProfileItems.vue";
import { orielHookRegion, useOrielHooks } from "@/composables/orielHooks";
import { resolveIcon } from "@/lib/iconRegistry";
import { navigableUrl } from "@/lib/navigableUrl";

/** The signed in reader the shell's user menu names, v5's user menu and `userMenuItems()`. */
export interface OrielShellUser {
    name: string;
    avatarUrl?: string;
    /** The application's own items, drawn above sign out. */
    items?: { label: string; url: string; icon?: string }[];
    /** Posted to on Sign out; absent draws no sign out. */
    signOutUrl?: string;
}

const props = defineProps<{
    user: OrielShellUser;
    labels: { userMenu: string; signOut: string };
}>();

const open = ref(false);
const hooks = useOrielHooks();

const itemHref = (item: { label: string; url: string }) => navigableUrl(item.url, `user menu item "${item.label}"`);

// v5's default avatar draws the name's initials.
const initials = computed(() =>
    props.user.name
        .split(/\s+/)
        .filter((part) => part !== "")
        .slice(0, 2)
        .map((part) => part.charAt(0).toUpperCase())
        .join(""),
);

function signOut(): void {
    if (props.user.signOutUrl !== undefined) {
        router.post(props.user.signOutUrl);
    }
}
</script>

<template>
    <OrielHookSlot name="user-menu-before" />
    <!-- A menu holding only the name has no menu items, an empty role="menu": the avatar draws alone. -->
    <span v-if="(user.items ?? []).length === 0 && user.signOutUrl === undefined" role="img" :aria-label="user.name" class="flex size-9 items-center justify-center" data-slot="shell-user-avatar">
        <img v-if="user.avatarUrl !== undefined" :src="user.avatarUrl" alt="" class="size-8 rounded-full object-cover">
        <span v-else class="bg-muted text-foreground flex size-8 items-center justify-center rounded-full text-xs font-medium" aria-hidden="true" data-slot="shell-user-initials">{{ initials }}</span>
    </span>
    <DropdownMenu v-else v-model:open="open" :modal="false">
        <DropdownMenuTrigger as-child>
            <Button variant="ghost" size="icon" class="size-9 rounded-full" :aria-label="`${labels.userMenu}: ${user.name}`" data-slot="shell-user-menu-trigger">
                <img v-if="user.avatarUrl !== undefined" :src="user.avatarUrl" alt="" class="size-8 rounded-full object-cover">
                <span v-else class="bg-muted text-foreground flex size-8 items-center justify-center rounded-full text-xs font-medium" aria-hidden="true" data-slot="shell-user-initials">{{ initials }}</span>
            </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" class="w-56" data-slot="shell-user-menu">
            <OrielShellProfileItems :nodes="hooks.nodes('user-menu-profile-before')" :region="orielHookRegion('user-menu-profile-before')" @select="open = false" />
            <DropdownMenuLabel class="truncate">{{ user.name }}</DropdownMenuLabel>
            <OrielShellProfileItems :nodes="hooks.nodes('user-menu-profile-after')" :region="orielHookRegion('user-menu-profile-after')" @select="open = false" />
            <template v-if="(user.items ?? []).length > 0">
                <DropdownMenuSeparator />
                <DropdownMenuItem v-for="item in user.items" :key="item.url" as-child>
                    <component :is="itemHref(item) === undefined ? 'span' : Link" :href="itemHref(item)" data-slot="shell-user-menu-item">
                        <component :is="resolveIcon(item.icon)" v-if="item.icon !== undefined && resolveIcon(item.icon) !== null" aria-hidden="true" />
                        {{ item.label }}
                    </component>
                </DropdownMenuItem>
            </template>
            <template v-if="user.signOutUrl !== undefined">
                <DropdownMenuSeparator />
                <DropdownMenuItem data-slot="shell-sign-out" @select="signOut">
                    <LogOut aria-hidden="true" />
                    {{ labels.signOut }}
                </DropdownMenuItem>
            </template>
        </DropdownMenuContent>
    </DropdownMenu>
    <OrielHookSlot name="user-menu-after" />
</template>
