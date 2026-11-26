/**
 * The layers of data the user added to the map: map services and files LuciadRIA reads itself, from what
 * stac-finder describes (see map/adapters.ts). One small store, read with useLayers().
 */
import {useSyncExternalStore} from "react";
import type {StacMap} from "../map/StacMap.js";
import type {LayerCommand} from "../map/adapters.js";

export interface AddedLayer {
    id: string;
    command: LayerCommand;
    /** Where it comes from, for the list: an item or collection id. */
    from: string;
    status: "loading" | "shown" | "failed";
    error?: string;
    visible: boolean;
}

class Layers {
    private list: AddedLayer[] = [];
    private map: StacMap | null = null;
    private readonly listeners = new Set<() => void>();
    private n = 0;

    get = () => this.list;
    subscribe = (l: () => void) => { this.listeners.add(l); return () => { this.listeners.delete(l); }; };
    private set(list: AddedLayer[]) { this.list = list; this.listeners.forEach((l) => l()); }
    private patch(id: string, update: Partial<AddedLayer>) { this.set(this.list.map((l) => (l.id === id ? {...l, ...update} : l))); }

    attach(map: StacMap) { this.map = map; }

    /** The layer already added for a URL, if any (so that a source is added once). */
    find(command: LayerCommand) { return this.list.find((l) => l.command.type === command.type && JSON.stringify(l.command.model) === JSON.stringify(command.model)); }

    async add(command: LayerCommand, from: string) {
        if (!this.map || this.find(command)) return;
        const id = `layer-${++this.n}`;
        this.set([...this.list, {id, command, from, status: "loading", visible: true}]);
        try {
            await this.map.addLayer(id, command);
            // Removed while it was loading: take it off the map again.
            if (!this.list.some((l) => l.id === id)) { this.map.removeLayer(id); return; }
            this.patch(id, {status: "shown"});
        } catch (e) {
            this.patch(id, {status: "failed", error: (e instanceof Error ? e.message : String(e)).slice(0, 300)});
        }
    }

    remove(id: string) {
        this.map?.removeLayer(id);
        this.set(this.list.filter((l) => l.id !== id));
    }

    toggle(id: string) {
        const layer = this.list.find((l) => l.id === id);
        if (!layer) return;
        this.map?.setLayerVisible(id, !layer.visible);
        this.patch(id, {visible: !layer.visible});
    }

    fit(id: string) { this.map?.fitLayer(id); }
}

export const layers = new Layers();
export const useLayers = () => useSyncExternalStore(layers.subscribe, layers.get);
