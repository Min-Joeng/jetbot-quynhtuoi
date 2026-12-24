export type TagId = 0 | 1 | 2 | 3;
export type ScanDir = 'left' | 'right';

export interface TagRule {
  id: TagId;
  label: string;
  scanDir: ScanDir;
  desired_z_m: number;
  forward_speed: number;
  turn_speed_scan: number;
  approach_turn: number;
  center_margin: number;
  stop_tolerance: number;
}

export interface InitialPose {
  x: number;
  z: number;
  yaw: number;
}

export const WORLD_SCALE = 1.0; // 1 unit = 1 meter
export const MAZE_SIZE_M = 2.40;
export const MAZE_HALF_M = MAZE_SIZE_M / 2;
export const RED_LINE_HALF_M = 1.06;
export const WALL_HEIGHT_M = 0.24;
export const WALL_THICKNESS_M = 0.05;

export const TAG_SIZE_M = 0.15; // Exact AprilTag outer black square edge = 0.15 m
export const TAG_CARD_SIZE_M = TAG_SIZE_M * (10 / 8); // 0.1875 m including 1-cell white quiet border
export const TAG_CENTER_Y_M = 0.112; // Matches elevated JetBot CSI camera optical axis height

export const BOT_CONFIG = {
  radiusM: 0.105,
  cameraHeightM: 0.112,
  cameraForwardOffsetM: 0.080,
  lidarHeightM: 0.158,
  lidarForwardOffsetM: 0.004,
  // Maps normalized JetBot motor commands (e.g. 0.20 forward, 0.06 scan turn) to physical motion
  wheelScaleMps: 0.85,
  halfTrackM: 0.072,
};

export const CAMERA_CONFIG = {
  width: 640,
  height: 480,
  hfovDeg: 62,
  vfovDeg: 48,
  fx: (640 * 0.5) / Math.tan((62 * Math.PI) / 360),
  fy: (480 * 0.5) / Math.tan((48 * Math.PI) / 360),
  cx: 320,
  cy: 240,
  minDetectDistM: 0.12,
  maxDetectDistM: 2.20,
};

export const LIDAR_CONFIG = {
  nominalDetectM: 0.40,
  stopDistanceM: 0.50,
  maxRangeM: 1.80,
  fanAnglesDeg: [-24, -16, -8, 0, 8, 16, 24] as const,
};

export const TAG_SEQUENCE: readonly TagId[] = [0, 1, 2, 3];

export const DEFAULT_TAG_RULES: Record<TagId, TagRule> = {
  0: {
    id: 0,
    label: 'Waypoint 1 (Trên giữa)',
    scanDir: 'left',
    desired_z_m: 0.40,
    forward_speed: 0.20,
    turn_speed_scan: 0.06,
    approach_turn: 0.04,
    center_margin: 0.10,
    stop_tolerance: 0.05,
  },
  1: {
    id: 1,
    label: 'Waypoint 2 (Phải)',
    scanDir: 'right',
    desired_z_m: 0.40,
    forward_speed: 0.20,
    turn_speed_scan: 0.06,
    approach_turn: 0.04,
    center_margin: 0.10,
    stop_tolerance: 0.05,
  },
  2: {
    id: 2,
    label: 'Waypoint 3 (Dưới giữa)',
    scanDir: 'left',
    desired_z_m: 0.40,
    forward_speed: 0.20,
    turn_speed_scan: 0.06,
    approach_turn: 0.04,
    center_margin: 0.10,
    stop_tolerance: 0.05,
  },
  3: {
    id: 3,
    label: 'Waypoint 4 – Đích (Trái)',
    scanDir: 'left',
    desired_z_m: 0.30,
    forward_speed: 0.15,
    turn_speed_scan: 0.06,
    approach_turn: 0.04,
    center_margin: 0.08,
    stop_tolerance: 0.04,
  },
};

export const INITIAL_TAG_LAYOUT: Record<TagId, InitialPose> = {
  0: { x: 0.0, z: -0.80, yaw: 0 }, // Facing +Z (toward center)
  1: { x: 0.80, z: 0.0, yaw: -Math.PI / 2 }, // Facing -X (toward center)
  2: { x: 0.0, z: 0.80, yaw: Math.PI }, // Facing -Z (toward center)
  3: { x: -0.80, z: 0.0, yaw: Math.PI / 2 }, // Facing +X (toward center)
};

export interface ObstacleInitialConfig {
  id: string;
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
}

export const INITIAL_OBSTACLES: ObstacleInitialConfig[] = [
  { id: 'obs-1', x: -0.48, z: -0.48, width: 0.20, depth: 0.20, height: 0.24 },
  { id: 'obs-2', x: 0.50, z: 0.48, width: 0.24, depth: 0.18, height: 0.24 },
];
