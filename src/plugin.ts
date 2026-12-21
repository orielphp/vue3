import type { App, Component, Ref } from "vue";
import { shallowRef } from "vue";
import { teleportToKey } from "@/composables/orielDirection";
import { registerChartPlugins } from "@/lib/chart";
import { findIcon, registerIcons } from "@/lib/iconRegistry";
import { isDev } from "@/protocol";
import type { OrielRegistry, OrielRegistryEntry } from "@/registry";
import { createDefaultRegistry, registryKey } from "@/registry";

type Components = Record<string, Component | OrielRegistryEntry>;

/**
 * What a package ships to the renderer. `name` is the package's vendor name, used in warnings.
 * Component keys are `vendor:name` types, the same names the PHP side declares.
 */
export interface OrielPlugin {
    name: string;
    components?: Components;
    icons?: Record<string, Component>;
    /** Chart.js plugins, as registerChartPlugins() takes them. */
    chartPlugins?: unknown[];
}

export interface OrielInstance {
    registry: OrielRegistry;
    install(app: App): void;
}

export interface OrielOptions {
    plugins?: OrielPlugin[];
    /** The application's own components. They win over every plugin and over the core types, without a warning. */
    components?: Components;
    /**
     * Where dialogs, popovers, menus, selects and tooltips are drawn: a selector or an element
     * inside the app's themed wrapper, instead of the body, which sits outside it. The target must
     * exist when an overlay opens. Left unset, everything goes to the body as before.
     */
    teleportTo?: string | HTMLElement;
}

const NAMESPACED_TYPE = /^[a-z][a-z0-9]*(-[a-z0-9]+)*:[a-z][a-z0-9]*(-[a-z0-9]+)*$/;

function warn(message: string): void {
    if (isDev()) {
        console.warn(`[oriel] ${message}`);
    }
}

/**
 * One install for every plugin: `app.use(createOriel({ plugins: [acme] }))`. Layers, later wins:
 * the core types, each plugin in list order, then the application's own `components`. The registry
 * is provided to the whole app, so a node drawn outside an OrielRenderer (a modal) resolves
 * against it too; an explicit `registry` prop still wins over it.
 */
export function createOriel(options: OrielOptions = {}): OrielInstance {
    const plugins = [...new Set(options.plugins ?? [])];
    const core = createDefaultRegistry();
    const owners = new Map<string, string>();
    const merged: Components = {};

    for (const plugin of plugins) {
        for (const [type, entry] of Object.entries(plugin.components ?? {})) {
            const previous = owners.get(type);

            if (previous !== undefined) {
                warn(`Plugin "${plugin.name}" registers "${type}", which replaces the one from plugin "${previous}".`);
            } else if (core.resolve(type) !== undefined) {
                warn(`Plugin "${plugin.name}" registers "${type}", which replaces the core component. Use a vendor:name type unless that is intended.`);
            } else if (!NAMESPACED_TYPE.test(type)) {
                warn(`Plugin "${plugin.name}" registers "${type}", which is not a vendor:name type.`);
            }

            owners.set(type, plugin.name);
            merged[type] = entry;
        }
    }

    const registry = createDefaultRegistry({ ...merged, ...options.components });
    const provided: Ref<OrielRegistry> = shallowRef(registry);

    return {
        registry,
        install(app) {
            app.provide(registryKey, provided);

            if (options.teleportTo !== undefined) {
                app.provide(teleportToKey, options.teleportTo);
            }

            for (const plugin of plugins) {
                for (const [name, icon] of Object.entries(plugin.icons ?? {})) {
                    const existing = findIcon(name);

                    // The same component again is a second app installing one plugin, not a clash.
                    if (existing !== undefined && existing !== icon) {
                        warn(`Plugin "${plugin.name}" registers icon "${name}", which replaces one already registered.`);
                    }
                }

                registerIcons(plugin.icons ?? {});
                registerChartPlugins(...(plugin.chartPlugins ?? []));
            }
        },
    };
}
