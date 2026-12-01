/**
 * Entity-Component-System (ECS) inspired by classic C++ 3D game engines
 * (e.g., PardCode CPP-3D-Game-Tutorial-Series) adapted cleanly for TypeScript & WebGL2.
 */

export type EntityId = number;

export interface ComponentType<T> {
  readonly name: string;
}

export function defineComponent<T>(name: string): ComponentType<T> {
  return { name };
}

export interface System {
  readonly name: string;
  fixedUpdate?(dt: number, world: ECSWorld): void;
  update?(dt: number, alpha: number, world: ECSWorld): void;
  dispose?(): void;
}

export class ECSWorld {
  private nextEntityId: EntityId = 1;
  private readonly entities = new Set<EntityId>();
  private readonly stores = new Map<string, Map<EntityId, unknown>>();
  private readonly systems: System[] = [];

  createEntity(): EntityId {
    const id = this.nextEntityId++;
    this.entities.add(id);
    return id;
  }

  destroyEntity(id: EntityId): void {
    this.entities.delete(id);
    for (const store of this.stores.values()) {
      store.delete(id);
    }
  }

  hasEntity(id: EntityId): boolean {
    return this.entities.has(id);
  }

  addComponent<T>(entity: EntityId, type: ComponentType<T>, data: T): T {
    let store = this.stores.get(type.name);
    if (!store) {
      store = new Map<EntityId, unknown>();
      this.stores.set(type.name, store);
    }
    store.set(entity, data);
    return data;
  }

  getComponent<T>(entity: EntityId, type: ComponentType<T>): T | undefined {
    const store = this.stores.get(type.name);
    return store ? (store.get(entity) as T | undefined) : undefined;
  }

  removeComponent<T>(entity: EntityId, type: ComponentType<T>): void {
    this.stores.get(type.name)?.delete(entity);
  }

  query<T>(type: ComponentType<T>): Array<[EntityId, T]> {
    const store = this.stores.get(type.name);
    if (!store) return [];
    const results: Array<[EntityId, T]> = [];
    for (const [id, comp] of store.entries()) {
      results.push([id, comp as T]);
    }
    return results;
  }

  addSystem(system: System): void {
    this.systems.push(system);
  }

  fixedUpdate(dt: number): void {
    for (let i = 0; i < this.systems.length; i++) {
      this.systems[i].fixedUpdate?.(dt, this);
    }
  }

  update(dt: number, alpha: number): void {
    for (let i = 0; i < this.systems.length; i++) {
      this.systems[i].update?.(dt, alpha, this);
    }
  }

  dispose(): void {
    for (const sys of this.systems) {
      sys.dispose?.();
    }
    this.systems.length = 0;
    this.stores.clear();
    this.entities.clear();
  }
}
