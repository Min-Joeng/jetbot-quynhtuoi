import * as THREE from 'three';
import {
  INITIAL_OBSTACLES,
  INITIAL_TAG_LAYOUT,
  ObstacleInitialConfig,
  TagId,
  WALL_HEIGHT_M,
  WALL_THICKNESS_M,
} from './apriltagConfig';
import { createFloorGridTexture } from './tag36h11Textures';

export type TerrainMapId =
  | 'basic-maze'
  | 'open-track'
  | 'narrow-corridor'
  | 'moving-obstacles'
  | 'advanced-maze'
  | 'free-zone';

export interface WallSpec {
  x: number;
  z: number;
  w: number;
  d: number;
  h?: number;
}

export interface MovingObstacleSpec extends ObstacleInitialConfig {
  motion?: {
    axis: 'x' | 'z';
    amplitude: number;
    speed: number; // rad/s
    phase: number;
  };
}

export interface TerrainMapDef {
  id: TerrainMapId;
  name: string;
  hint: string;
  sizeX: number;
  sizeZ: number;
  redHalfX: number;
  redHalfZ: number;
  botStart: { x: number; z: number; yaw: number };
  tags: Record<TagId, { x: number; z: number; yaw: number }>;
  obstacles: MovingObstacleSpec[];
  walls: WallSpec[];
  heightAt: (x: number, z: number) => number;
  bumpinessAt: (x: number, z: number) => number;
  gripAt: (x: number, z: number) => number;
}

export function getSlopeGradient(
  map: TerrainMapDef,
  x: number,
  z: number,
): { dhdx: number; dhdz: number } {
  const e = 0.04;
  const dhdx = (map.heightAt(x + e, z) - map.heightAt(x - e, z)) / (2 * e);
  const dhdz = (map.heightAt(x, z + e) - map.heightAt(x, z - e)) / (2 * e);
  return { dhdx, dhdz };
}

function borderWalls(halfX: number, halfZ: number, h = WALL_HEIGHT_M): WallSpec[] {
  const wLen = halfX * 2 + WALL_THICKNESS_M * 2;
  return [
    { x: 0, z: -halfZ - WALL_THICKNESS_M / 2, w: wLen, d: WALL_THICKNESS_M, h },
    { x: 0, z: halfZ + WALL_THICKNESS_M / 2, w: wLen, d: WALL_THICKNESS_M, h },
    { x: -halfX - WALL_THICKNESS_M / 2, z: 0, w: WALL_THICKNESS_M, d: halfZ * 2, h },
    { x: halfX + WALL_THICKNESS_M / 2, z: 0, w: WALL_THICKNESS_M, d: halfZ * 2, h },
  ];
}

export const TERRAIN_MAPS: Record<TerrainMapId, TerrainMapDef> = {
  'basic-maze': {
    id: 'basic-maze',
    name: '1. Mê cung cơ bản',
    hint: 'Tường thấp · 4 AprilTag (0→1→2→3) · Tự hành & tập cử chỉ',
    sizeX: 2.4,
    sizeZ: 2.4,
    redHalfX: 1.06,
    redHalfZ: 1.06,
    botStart: { x: 0, z: 0, yaw: -0.75 },
    tags: INITIAL_TAG_LAYOUT,
    obstacles: INITIAL_OBSTACLES,
    walls: borderWalls(1.2, 1.2, 0.22),
    heightAt: () => 0,
    bumpinessAt: () => 0,
    gripAt: () => 1.0,
  },

  'open-track': {
    id: 'open-track',
    name: '2. Đường đua mở',
    hint: 'Sân rộng · Vật cản slalom · Luyện vừa tiến vừa rẽ',
    sizeX: 3.6,
    sizeZ: 2.8,
    redHalfX: 1.65,
    redHalfZ: 1.25,
    botStart: { x: -1.30, z: 0.78, yaw: 0 },
    tags: {
      0: { x: -1.25, z: -0.95, yaw: 0 },
      1: { x: 0.0, z: -0.95, yaw: 0 },
      2: { x: 1.25, z: -0.95, yaw: -Math.PI / 2 },
      3: { x: 1.25, z: 0.85, yaw: Math.PI },
    },
    obstacles: [
      { id: 'obs-1', x: -0.70, z: 0.25, width: 0.24, depth: 0.24, height: 0.22 },
      { id: 'obs-2', x: -0.25, z: -0.35, width: 0.24, depth: 0.24, height: 0.22 },
      { id: 'obs-3', x: 0.40, z: 0.30, width: 0.26, depth: 0.22, height: 0.22 },
      { id: 'obs-4', x: 0.80, z: -0.28, width: 0.22, depth: 0.26, height: 0.22 },
    ],
    walls: borderWalls(1.8, 1.4, 0.22),
    heightAt: () => 0,
    bumpinessAt: () => 0,
    gripAt: () => 0.88,
  },

  'narrow-corridor': {
    id: 'narrow-corridor',
    name: '3. Hành lang hẹp',
    hint: 'Đường hẹp · Nhiều góc vuông · Dùng cử chỉ kết hợp chính xác',
    sizeX: 3.0,
    sizeZ: 2.8,
    redHalfX: 1.38,
    redHalfZ: 1.28,
    botStart: { x: -1.02, z: 0.92, yaw: 0 },
    tags: {
      0: { x: -1.08, z: -1.02, yaw: 0 },
      1: { x: -0.35, z: -1.04, yaw: 0 },
      2: { x: 0.31, z: 1.04, yaw: Math.PI },
      3: { x: 1.08, z: -1.02, yaw: 0 },
    },
    obstacles: [
      { id: 'obs-1', x: -0.52, z: 0.0, width: 0.16, depth: 0.16, height: 0.20 },
    ],
    walls: [
      ...borderWalls(1.5, 1.4, 0.24),
      // Serpentine narrow right-angle corridor (~0.60 m clear lanes)
      { x: -0.68, z: 0.28, w: 0.06, d: 2.24, h: 0.24 },
      { x: -0.02, z: -0.28, w: 0.06, d: 2.24, h: 0.24 },
      { x: 0.64, z: 0.28, w: 0.06, d: 2.24, h: 0.24 },
      // Extra corner teeth for right-angle precision
      { x: -1.34, z: -0.15, w: 0.32, d: 0.06, h: 0.24 },
      { x: 1.34, z: 0.15, w: 0.32, d: 0.06, h: 0.24 },
    ],
    heightAt: () => 0,
    bumpinessAt: () => 0,
    gripAt: () => 1.0,
  },

  'moving-obstacles': {
    id: 'moving-obstacles',
    name: '4. Sân có vật cản động',
    hint: 'Vật cản di chuyển chậm · Rèn phản xạ tránh né & dừng LIDAR',
    sizeX: 3.2,
    sizeZ: 2.8,
    redHalfX: 1.46,
    redHalfZ: 1.26,
    botStart: { x: 0.0, z: 0.96, yaw: 0 },
    tags: {
      0: { x: 0.0, z: -1.06, yaw: 0 },
      1: { x: 1.24, z: -0.10, yaw: -Math.PI / 2 },
      2: { x: -1.24, z: -0.10, yaw: Math.PI / 2 },
      3: { x: 0.85, z: 1.06, yaw: Math.PI },
    },
    obstacles: [
      {
        id: 'dyn-1',
        x: 0,
        z: 0.42,
        width: 0.22,
        depth: 0.22,
        height: 0.24,
        motion: { axis: 'x', amplitude: 0.92, speed: 0.55, phase: 0 },
      },
      {
        id: 'dyn-2',
        x: 0,
        z: -0.16,
        width: 0.24,
        depth: 0.20,
        height: 0.24,
        motion: { axis: 'x', amplitude: 0.90, speed: 0.48, phase: Math.PI },
      },
      {
        id: 'dyn-3',
        x: -0.55,
        z: -0.66,
        width: 0.20,
        depth: 0.22,
        height: 0.24,
        motion: { axis: 'x', amplitude: 0.65, speed: 0.62, phase: Math.PI * 0.5 },
      },
    ],
    walls: borderWalls(1.6, 1.4, 0.22),
    heightAt: () => 0,
    bumpinessAt: () => 0,
    gripAt: () => 0.95,
  },

  'advanced-maze': {
    id: 'advanced-maze',
    name: '5. Mê cung nâng cao',
    hint: 'Tường cao · Nhiều ngõ cụt · Kết hợp tự hành & điều khiển tay',
    sizeX: 3.4,
    sizeZ: 3.2,
    redHalfX: 1.56,
    redHalfZ: 1.46,
    botStart: { x: -1.16, z: 1.08, yaw: 0 },
    tags: {
      0: { x: -0.35, z: -1.24, yaw: 0 },
      1: { x: 1.24, z: -0.45, yaw: -Math.PI / 2 },
      2: { x: 0.20, z: 1.22, yaw: Math.PI },
      3: { x: 1.22, z: 1.05, yaw: Math.PI },
    },
    obstacles: [
      { id: 'obs-1', x: -0.30, z: 0.35, width: 0.22, depth: 0.22, height: 0.28 },
      { id: 'obs-2', x: 0.62, z: -0.82, width: 0.22, depth: 0.22, height: 0.28 },
    ],
    walls: [
      ...borderWalls(1.7, 1.6, 0.34),
      // High interior walls with dead-end pockets obscuring direct AprilTag LOS
      { x: -0.85, z: 0.45, w: 0.06, d: 1.35, h: 0.34 },
      { x: -0.25, z: -0.62, w: 1.20, d: 0.06, h: 0.34 },
      { x: 0.25, z: 0.15, w: 0.06, d: 1.55, h: 0.34 },
      { x: 0.90, z: 0.45, w: 0.85, d: 0.06, h: 0.34 },
      // Dead-end stubs
      { x: -1.28, z: -0.35, w: 0.45, d: 0.06, h: 0.34 },
      { x: 0.82, z: -0.20, w: 0.06, d: 0.65, h: 0.34 },
      { x: -0.30, z: 1.12, w: 0.06, d: 0.60, h: 0.34 },
    ],
    heightAt: () => 0,
    bumpinessAt: () => 0,
    gripAt: () => 0.96,
  },

  'free-zone': {
    id: 'free-zone',
    name: '6. Khu vực tự do',
    hint: 'Sàn trống rộng + vật cản lớn · Test cử chỉ tự do',
    sizeX: 3.2,
    sizeZ: 3.2,
    redHalfX: 1.46,
    redHalfZ: 1.46,
    botStart: { x: 0, z: 0.35, yaw: 0 },
    tags: {
      0: { x: 0.0, z: -1.24, yaw: 0 },
      1: { x: 1.24, z: 0.0, yaw: -Math.PI / 2 },
      2: { x: 0.0, z: 1.24, yaw: Math.PI },
      3: { x: -1.24, z: 0.0, yaw: Math.PI / 2 },
    },
    obstacles: [
      { id: 'big-1', x: -0.78, z: -0.72, width: 0.38, depth: 0.38, height: 0.30 },
      { id: 'big-2', x: 0.82, z: 0.72, width: 0.42, depth: 0.34, height: 0.30 },
    ],
    walls: borderWalls(1.6, 1.6, 0.22),
    heightAt: () => 0,
    bumpinessAt: () => 0,
    gripAt: () => 1.0,
  },
};

export const TERRAIN_MAP_LIST: TerrainMapDef[] = Object.values(TERRAIN_MAPS);

export function buildTerrainGroup(
  map: TerrainMapDef,
  maxAnisotropy: number,
): { group: THREE.Group; wallMeshes: THREE.Mesh[]; disposables: Array<{ dispose: () => void }> } {
  const group = new THREE.Group();
  group.name = `terrain-${map.id}`;
  const disposables: Array<{ dispose: () => void }> = [];

  const floorTex = createFloorGridTexture(maxAnisotropy);
  floorTex.wrapS = THREE.RepeatWrapping;
  floorTex.wrapT = THREE.RepeatWrapping;
  floorTex.repeat.set(map.sizeX / 2.4, map.sizeZ / 2.4);
  disposables.push(floorTex);

  // Clean matte floor plane
  const geo = new THREE.PlaneGeometry(map.sizeX, map.sizeZ, 1, 1);
  geo.rotateX(-Math.PI / 2);
  disposables.push(geo);

  const terrainMat = new THREE.MeshStandardMaterial({
    map: floorTex,
    color: 0xd0d6de,
    roughness: 0.88,
    metalness: 0.02,
  });
  disposables.push(terrainMat);

  const terrainMesh = new THREE.Mesh(geo, terrainMat);
  terrainMesh.receiveShadow = true;
  group.add(terrainMesh);

  // Dark-slate platform skirt & lab table pedestal beneath arena
  const skirtGeo = new THREE.BoxGeometry(map.sizeX + 0.08, 0.055, map.sizeZ + 0.08);
  const skirtMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.65,
    metalness: 0.25,
  });
  const skirt = new THREE.Mesh(skirtGeo, skirtMat);
  skirt.position.set(0, -0.029, 0);
  skirt.receiveShadow = true;
  group.add(skirt);
  disposables.push(skirtGeo, skirtMat);

  const pedGeo = new THREE.BoxGeometry(map.sizeX - 0.18, 0.68, map.sizeZ - 0.18);
  const pedMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.78,
    metalness: 0.20,
  });
  const ped = new THREE.Mesh(pedGeo, pedMat);
  ped.position.set(0, -0.398, 0);
  ped.receiveShadow = true;
  group.add(ped);
  disposables.push(pedGeo, pedMat);

  // Subtle thin crimson boundary marker tape
  const redMat = new THREE.MeshStandardMaterial({
    color: 0xb91c1c,
    roughness: 0.75,
    metalness: 0.02,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  disposables.push(redMat);

  const tapeWidth = 0.013;
  const spanX = map.redHalfX * 2 + tapeWidth;
  const spanZ = map.redHalfZ * 2 + tapeWidth;
  const strips: [number, number, number, number][] = [
    [0, -map.redHalfZ, spanX, tapeWidth],
    [0, map.redHalfZ, spanX, tapeWidth],
    [-map.redHalfX, 0, tapeWidth, spanZ],
    [map.redHalfX, 0, tapeWidth, spanZ],
  ];
  for (const [sx, sz, w, d] of strips) {
    const g = new THREE.PlaneGeometry(w, d);
    disposables.push(g);
    const mesh = new THREE.Mesh(g, redMat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(sx, 0.0025, sz);
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  // Clean matte architectural slate maze walls flush on floor
  const wallMat = new THREE.MeshStandardMaterial({
    color: 0x475569,
    roughness: 0.76,
    metalness: 0.12,
  });
  const capMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.65,
    metalness: 0.18,
  });
  disposables.push(wallMat, capMat);

  const wallMeshes: THREE.Mesh[] = [];
  for (const w of map.walls) {
    const h = w.h ?? WALL_HEIGHT_M;
    const g = new THREE.BoxGeometry(w.w, h, w.d);
    disposables.push(g);
    const mesh = new THREE.Mesh(g, wallMat);
    mesh.position.set(w.x, h / 2, w.z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData = { wallSpec: w };
    group.add(mesh);
    wallMeshes.push(mesh);

    // Subtle dark trim cap on top of each wall for crisp depth readability
    const capG = new THREE.BoxGeometry(w.w + 0.004, 0.012, w.d + 0.004);
    disposables.push(capG);
    const cap = new THREE.Mesh(capG, capMat);
    cap.position.set(w.x, h + 0.002, w.z);
    group.add(cap);
  }

  return { group, wallMeshes, disposables };
}
