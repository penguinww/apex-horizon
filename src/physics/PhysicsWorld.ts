import RAPIER from '@dimforge/rapier3d-compat';

export class PhysicsWorld {
  public world!: RAPIER.World;
  public ready = false;

  async init(): Promise<void> {
    if (this.ready) return;
    await RAPIER.init();
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.ready = true;
  }

  public addStaticBox(
    cx: number,
    cy: number,
    cz: number,
    hx: number,
    hy: number,
    hz: number,
    rotY = 0,
    rotX = 0
  ): RAPIER.Collider {
    const desc = RAPIER.ColliderDesc.cuboid(hx, hy, hz)
      .setTranslation(cx, cy, cz)
      .setFriction(0.9)
      .setRestitution(0.08);

    if (rotY !== 0 || rotX !== 0) {
      // Euler YXZ -> quaternion
      const cy2 = Math.cos(rotY * 0.5);
      const sy2 = Math.sin(rotY * 0.5);
      const cx2 = Math.cos(rotX * 0.5);
      const sx2 = Math.sin(rotX * 0.5);
      desc.setRotation({
        x: cy2 * sx2,
        y: sy2 * cx2,
        z: -sy2 * sx2,
        w: cy2 * cx2
      });
    }

    return this.world.createCollider(desc);
  }

  public step(dt: number): void {
    if (!this.ready) return;
    this.world.timestep = dt;
    this.world.step();
  }

  public getRapier(): typeof RAPIER {
    return RAPIER;
  }
}
