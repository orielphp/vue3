<script setup lang="ts">
/**
 * The vendored (non-native) time control shared by OrielTimePicker and
 * OrielDateTimePicker: an hour, a minute, and (when the field shows seconds) a
 * second input over one wire `H:i:s` value.
 *
 * Internal per ADR-0016: never registered, never exported, extracted only
 * because both temporal fields render exactly this region and both would
 * otherwise carry their own copy of the unit parsing.
 *
 * It holds no state of its own. Every input reads its unit out of the value it
 * was given and writes the whole recomposed value back, so there is nothing to
 * resync when the value changes underneath it (a form prefill, a reactive
 * patch, a reset).
 *
 * Each input carries its own accessible name composed from the FIELD's label
 * ("Appointment hour"), the ADR-0027 precedent the DatePicker's trigger set: a
 * bare "Hour" would leave a screen reader user with three unnamed numbers when a
 * form holds more than one temporal field, and the field label alone cannot name
 * three controls.
 */
import { computed } from "vue";
import { Input } from "@/components/ui/input";
import type { TimeParts } from "@/lib/temporalFields";
import { composeTime, splitTime } from "@/lib/temporalFields";

const props = defineProps<{
    /**
     * The stored time, `H:i:s` or `H:i`, or "" for no value. Optional because a field's
     * value is undefined until the enclosing form has seeded it, and a control
     * that warned about that would warn on every standalone mount.
     */
    modelValue?: string;
    /** Whether the seconds input renders. The wire's flag is already resolved by the parent field. */
    seconds: boolean;
    /**
     * Whether the composed value carries a seconds component (ADR-0066).
     * Deliberately separate from `seconds`: core permits a field to hide the unit
     * and still store it, which is what a MySQL `TIME` column wants from a
     * control that edits to the minute, so two boxes may still owe three
     * components.
     */
    storeSeconds: boolean;
    hoursStep?: number;
    minutesStep?: number;
    secondsStep?: number;
    disabled?: boolean;
    /** The enclosing field's label, composed into each input's accessible name. */
    fieldLabel?: string;
    invalid?: boolean;
}>();

const emit = defineEmits<{ "update:modelValue": [value: string] }>();

const parts = computed<TimeParts>(() => splitTime(props.modelValue));

function unitLabel(unit: string): string {
    return props.fieldLabel === undefined || props.fieldLabel === ""
        ? `${unit.charAt(0).toUpperCase()}${unit.slice(1)}`
        : `${props.fieldLabel} ${unit}`;
}

function toUnit(raw: string | number): number | undefined {
    const parsed = typeof raw === "number" ? raw : Number.parseInt(raw, 10);

    return Number.isFinite(parsed) ? parsed : undefined;
}

function write(next: TimeParts): void {
    emit("update:modelValue", composeTime(next, props.storeSeconds));
}

const hour = computed({
    get: () => parts.value.hour ?? "",
    set: (raw: string | number) => write({ ...parts.value, hour: toUnit(raw) }),
});

const minute = computed({
    get: () => parts.value.minute ?? "",
    set: (raw: string | number) => write({ ...parts.value, minute: toUnit(raw) }),
});

const second = computed({
    get: () => parts.value.second ?? "",
    set: (raw: string | number) => write({ ...parts.value, second: toUnit(raw) }),
});
</script>

<template>
    <div data-slot="time-fields" class="flex items-center gap-1">
        <Input
            v-model="hour"
            type="number"
            class="w-16"
            min="0"
            max="23"
            :step="hoursStep"
            placeholder="HH"
            :disabled="disabled"
            :aria-label="unitLabel('hour')"
            :aria-invalid="invalid ? true : undefined"
        />
        <span aria-hidden="true" class="text-muted-foreground">:</span>
        <Input
            v-model="minute"
            type="number"
            class="w-16"
            min="0"
            max="59"
            :step="minutesStep"
            placeholder="MM"
            :disabled="disabled"
            :aria-label="unitLabel('minute')"
            :aria-invalid="invalid ? true : undefined"
        />
        <template v-if="seconds">
            <span aria-hidden="true" class="text-muted-foreground">:</span>
            <Input
                v-model="second"
                type="number"
                class="w-16"
                min="0"
                max="59"
                :step="secondsStep"
                placeholder="SS"
                :disabled="disabled"
                :aria-label="unitLabel('second')"
                :aria-invalid="invalid ? true : undefined"
            />
        </template>
    </div>
</template>
