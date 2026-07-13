<template>
    <div class="rounded-xl border border-gray-200 bg-white shadow-sm">
        <div
            v-if="$slots.header"
            data-oriel-region="header"
            class="border-b border-gray-200 px-6 py-4 font-medium"
        >
            <slot name="header" />
        </div>
        <div class="flex flex-col gap-2 px-6 py-4">
            <slot />
        </div>
    </div>
</template>
