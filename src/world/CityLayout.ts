export const ROAD_COORDS = [-160, -80, 0, 80, 160] as const;
export const ROAD_WIDTH = 16;
export const LANE_OFFSET = 4.0;
export const CITY_HALF_EXTENT = 200;

export type LightAxisState = 'green' | 'yellow' | 'red';

export interface TrafficLightState {
  ns: LightAxisState;
  ew: LightAxisState;
  timer: number;
}

export interface RoadSegment2D {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  width: number;
  isHighway?: boolean;
}

export interface BlockDefinition {
  cx: number;
  cz: number;
  size: number;
  zone: 'downtown' | 'suburbs' | 'park' | 'gas_station';
}

export function getCityBlocks(): BlockDefinition[] {
  const blocks: BlockDefinition[] = [];
  const centers = [-120, -40, 40, 120];

  for (const cx of centers) {
    for (const cz of centers) {
      let zone: BlockDefinition['zone'] = 'downtown';
      if (cx === 40 && cz === 40) {
        zone = 'gas_station';
      } else if (cx === -40 && cz === 40) {
        zone = 'suburbs';
      } else if (cx <= -120 || cz >= 120) {
        zone = 'suburbs';
      } else if (cx === -40 && cz === -40) {
        zone = 'park';
      } else {
        zone = 'downtown';
      }
      blocks.push({ cx, cz, size: 64, zone });
    }
  }

  // Additional scenic suburban blocks along the western edge so residential area feels expansive
  for (const cz of [-120, -40, 40, 120]) {
    blocks.push({ cx: -200, cz, size: 58, zone: 'suburbs' });
  }

  return blocks;
}

export function getRoadSegments2D(): RoadSegment2D[] {
  const segs: RoadSegment2D[] = [];
  for (const r of ROAD_COORDS) {
    segs.push({ x1: r, z1: -172, x2: r, z2: 172, width: ROAD_WIDTH });
    segs.push({ x1: -172, z1: r, x2: 172, z2: r, width: ROAD_WIDTH });
  }
  // Coastal Suspension Bridge spanning East over the Bay
  segs.push({ x1: 160, z1: 0, x2: 330, z2: 0, width: 16, isHighway: true });
  // Elevated Coastal Highway loop around North & East & South
  segs.push({ x1: -220, z1: -220, x2: 260, z2: -220, width: 14, isHighway: true });
  segs.push({ x1: 260, z1: -220, x2: 260, z2: 220, width: 14, isHighway: true });
  segs.push({ x1: -220, z1: 220, x2: 260, z2: 220, width: 14, isHighway: true });
  segs.push({ x1: -220, z1: -220, x2: -220, z2: 220, width: 14, isHighway: true });
  return segs;
}

export function getZoneName(x: number, z: number): string {
  if (x > 185 && Math.abs(z) < 42) return 'COASTAL BRIDGE';
  if (Math.abs(x) > 195 || Math.abs(z) > 195) return 'COASTAL HIGHWAY';
  if (x > 8 && x < 72 && z > 8 && z < 72) return 'APEX FUEL PLAZA';
  if (x < -10 && z > 8) return 'SUBURBAN HILLS';
  if (x < -80 || z > 80) return 'SUBURBAN HILLS';
  if (x > -72 && x < -8 && z > -72 && z < -8) return 'HORIZON PARK';
  return 'DOWNTOWN CORE';
}

export class TrafficLightController {
  public readonly state: TrafficLightState = {
    ns: 'green',
    ew: 'red',
    timer: 0
  };
  private readonly cycleDuration = 18; // seconds full cycle

  public update(dt: number): void {
    this.state.timer = (this.state.timer + dt) % this.cycleDuration;
    const t = this.state.timer;
    if (t < 7.0) {
      this.state.ns = 'green';
      this.state.ew = 'red';
    } else if (t < 9.0) {
      this.state.ns = 'yellow';
      this.state.ew = 'red';
    } else if (t < 16.0) {
      this.state.ns = 'red';
      this.state.ew = 'green';
    } else {
      this.state.ns = 'red';
      this.state.ew = 'yellow';
    }
  }
}
