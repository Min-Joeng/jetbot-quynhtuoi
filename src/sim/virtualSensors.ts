import * as THREE from 'three';
import {
  CAMERA_CONFIG,
  LIDAR_CONFIG,
  TAG_SIZE_M,
  TagId,
} from './apriltagConfig';
import { ObstacleItem, TagStation } from './models';

export interface DetectedTag {
  id: TagId;
  zRealM: number;
  zEstM: number;
  zErrorM: number;
  xNorm: number; // -1 (left) to +1 (right)
  uCenter: number; // 0..640
  vCenter: number; // 0..480
  pixelWidth: number;
  cornersPx: [number, number][]; // 4 corners in 640x480
}

export interface CameraSenseResult {
  detectedTags: DetectedTag[];
  pathState: 'CLEAR' | 'BLOCKED';
  centerObstacleDistM: number | null;
  camPos: THREE.Vector3;
  camForward: THREE.Vector3;
}

export interface LidarRayHit {
  angleDeg: number;
  distanceM: number;
  hit: boolean;
  startX: number;
  startZ: number;
  endX: number;
  endZ: number;
}

export interface LidarSenseResult {
  minDistanceM: number;
  detectedNearObstacle: boolean; // True when obstacle <= 0.50 m (nominal ~0.40 m)
  obstacleStop: boolean; // True when minDistanceM <= stopDistanceM (0.50 m)
  rays: LidarRayHit[];
}

// Reusable module-scope math helpers (zero per-frame GC)
const _camPos = new THREE.Vector3();
const _camQuat = new THREE.Quaternion();
const _camForward = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _camUp = new THREE.Vector3();

const _tagPos = new THREE.Vector3();
const _tagQuat = new THREE.Quaternion();
const _tagNormal = new THREE.Vector3();
const _toCam = new THREE.Vector3();
const _cornerLocal = new THREE.Vector3();
const _cornerWorld = new THREE.Vector3();
const _rel = new THREE.Vector3();
const _rayDir = new THREE.Vector3();
const _lidarOrigin = new THREE.Vector3();
const _lidarQuat = new THREE.Quaternion();
const _lidarFwd = new THREE.Vector3();
const _yAxis = new THREE.Vector3(0, 1, 0);

const _raycaster = new THREE.Raycaster();
const _hits: THREE.Intersection[] = [];

const HALF_TAG = TAG_SIZE_M / 2;
const TAG_CORNERS: readonly [number, number][] = [
  [-HALF_TAG, HALF_TAG],
  [HALF_TAG, HALF_TAG],
  [HALF_TAG, -HALF_TAG],
  [-HALF_TAG, -HALF_TAG],
];

function deterministicNoise(seed: number, amplitude: number): number {
  const s = Math.sin(seed * 12.9898) * 43758.5453;
  return ((s - Math.floor(s)) * 2 - 1) * amplitude;
}

export function senseVirtualCamera(
  cameraNode: THREE.Object3D,
  stations: TagStation[],
  occluders: THREE.Object3D[],
  elapsedS: number,
): CameraSenseResult {
  cameraNode.getWorldPosition(_camPos);
  cameraNode.getWorldQuaternion(_camQuat);

  // Local camera axes: forward = -Z, right = +X, up = +Y
  _camForward.set(0, 0, -1).applyQuaternion(_camQuat).normalize();
  _camRight.set(1, 0, 0).applyQuaternion(_camQuat).normalize();
  _camUp.set(0, 1, 0).applyQuaternion(_camQuat).normalize();

  const detectedTags: DetectedTag[] = [];

  for (const station of stations) {
    station.tagPlane.getWorldPosition(_tagPos);
    station.tagPlane.getWorldQuaternion(_tagQuat);
    _tagNormal.set(0, 0, 1).applyQuaternion(_tagQuat).normalize();

    _toCam.subVectors(_camPos, _tagPos);
    const distToTag = _toCam.length();
    if (
      distToTag < CAMERA_CONFIG.minDetectDistM ||
      distToTag > CAMERA_CONFIG.maxDetectDistM
    ) {
      continue;
    }

    _toCam.divideScalar(distToTag);
    // Tag front must face toward the CSI camera
    if (_tagNormal.dot(_toCam) < 0.22) {
      continue;
    }

    // Project tag center into camera frame
    _rel.subVectors(_tagPos, _camPos);
    const cz = _rel.dot(_camForward);
    if (cz <= CAMERA_CONFIG.minDetectDistM) continue;
    const cx = _rel.dot(_camRight);
    const cy = _rel.dot(_camUp);

    const uCenter = CAMERA_CONFIG.cx + (CAMERA_CONFIG.fx * cx) / cz;
    const vCenter = CAMERA_CONFIG.cy - (CAMERA_CONFIG.fy * cy) / cz;

    // Project 4 fiducial corners (0.15 m x 0.15 m) and check FOV + occlusion
    const cornersPx: [number, number][] = [];
    let insideFov = true;
    let occludedCorners = 0;

    for (let i = 0; i < 4; i++) {
      const [lx, ly] = TAG_CORNERS[i];
      _cornerLocal.set(lx, ly, 0).applyQuaternion(_tagQuat);
      _cornerWorld.addVectors(_tagPos, _cornerLocal);

      _rel.subVectors(_cornerWorld, _camPos);
      const zc = _rel.dot(_camForward);
      if (zc <= 0.05) {
        insideFov = false;
        break;
      }
      const xc = _rel.dot(_camRight);
      const yc = _rel.dot(_camUp);
      const u = CAMERA_CONFIG.cx + (CAMERA_CONFIG.fx * xc) / zc;
      const v = CAMERA_CONFIG.cy - (CAMERA_CONFIG.fy * yc) / zc;

      if (u < 0 || u > CAMERA_CONFIG.width || v < 0 || v > CAMERA_CONFIG.height) {
        insideFov = false;
        break;
      }
      cornersPx.push([u, v]);

      // Raycast occlusion check from camera to corner
      const cornerDist = _rel.length();
      _rayDir.copy(_rel).divideScalar(cornerDist);
      _raycaster.set(_camPos, _rayDir);
      _raycaster.near = 0.02;
      _raycaster.far = cornerDist - 0.015;
      _hits.length = 0;
      _raycaster.intersectObjects(occluders, false, _hits);
      if (_hits.length > 0) {
        occludedCorners++;
      }
    }

    if (!insideFov) continue;

    // Check center ray occlusion as well
    _rel.subVectors(_tagPos, _camPos);
    const centerDist = _rel.length();
    _rayDir.copy(_rel).divideScalar(centerDist);
    _raycaster.set(_camPos, _rayDir);
    _raycaster.near = 0.02;
    _raycaster.far = centerDist - 0.015;
    _hits.length = 0;
    _raycaster.intersectObjects(occluders, false, _hits);
    const centerOccluded = _hits.length > 0;

    if (centerOccluded || occludedCorners >= 2) {
      continue;
    }

    // Perceived vertical height in pixels (invariant to tag yaw angle)
    const leftHeight = Math.hypot(
      cornersPx[3][0] - cornersPx[0][0],
      cornersPx[3][1] - cornersPx[0][1],
    );
    const rightHeight = Math.hypot(
      cornersPx[2][0] - cornersPx[1][0],
      cornersPx[2][1] - cornersPx[1][1],
    );
    const topWidth = Math.hypot(
      cornersPx[1][0] - cornersPx[0][0],
      cornersPx[1][1] - cornersPx[0][1],
    );
    const bottomWidth = Math.hypot(
      cornersPx[2][0] - cornersPx[3][0],
      cornersPx[2][1] - cornersPx[3][1],
    );
    const pixelWidth = Math.max(4, (topWidth + bottomWidth) * 0.5);
    const pixelHeight = Math.max(4, (leftHeight + rightHeight) * 0.5);

    // Pinhole depth estimation + small realistic calibration noise (<= 0.012 m, well within <= 0.10 m)
    const rawZEst = (CAMERA_CONFIG.fy * TAG_SIZE_M) / pixelHeight;
    const noise = deterministicNoise(elapsedS * 3 + station.id * 17, 0.008);
    const zEstM = Math.max(0.05, rawZEst + noise);
    const xNorm = (uCenter - CAMERA_CONFIG.cx) / CAMERA_CONFIG.cx;

    detectedTags.push({
      id: station.id,
      zRealM: cz,
      zEstM,
      zErrorM: Math.abs(zEstM - cz),
      xNorm,
      uCenter,
      vCenter,
      pixelWidth,
      cornersPx,
    });
  }

  // Camera path clearance check (distinguish CLEAR path vs BLOCKED by obstacle in front ROI)
  let centerObstacleDistM: number | null = null;
  const roiAngles = [-0.14, 0, 0.14]; // ~ +/- 8 deg central corridor
  for (const ang of roiAngles) {
    _rayDir.copy(_camForward).applyAxisAngle(_yAxis, ang).normalize();
    _raycaster.set(_camPos, _rayDir);
    _raycaster.near = 0.02;
    _raycaster.far = 0.65;
    _hits.length = 0;
    _raycaster.intersectObjects(occluders, false, _hits);
    if (_hits.length > 0) {
      const d = _hits[0].distance;
      if (centerObstacleDistM === null || d < centerObstacleDistM) {
        centerObstacleDistM = d;
      }
    }
  }

  const pathState =
    centerObstacleDistM !== null && centerObstacleDistM <= 0.55
      ? 'BLOCKED'
      : 'CLEAR';

  return {
    detectedTags,
    pathState,
    centerObstacleDistM,
    camPos: _camPos.clone(),
    camForward: _camForward.clone(),
  };
}

export function senseVirtualLidar(
  lidarNode: THREE.Object3D,
  obstacles: ObstacleItem[],
  wallMeshes: THREE.Mesh[],
  elapsedS: number,
): LidarSenseResult {
  lidarNode.getWorldPosition(_lidarOrigin);
  lidarNode.getWorldQuaternion(_lidarQuat);
  _lidarFwd.set(0, 0, -1).applyQuaternion(_lidarQuat).normalize();

  const obstacleSet = new Set<THREE.Object3D>(
    obstacles.map((o) => o.solidMesh),
  );
  const targets: THREE.Object3D[] = [
    ...obstacles.map((o) => o.solidMesh),
    ...wallMeshes,
  ];

  const rays: LidarRayHit[] = [];
  let minDistanceM = LIDAR_CONFIG.maxRangeM;
  let minObstacleM = LIDAR_CONFIG.maxRangeM;

  for (let i = 0; i < LIDAR_CONFIG.fanAnglesDeg.length; i++) {
    const angleDeg = LIDAR_CONFIG.fanAnglesDeg[i];
    const rad = (angleDeg * Math.PI) / 180;
    _rayDir.copy(_lidarFwd).applyAxisAngle(_yAxis, rad).normalize();

    _raycaster.set(_lidarOrigin, _rayDir);
    _raycaster.near = 0.02;
    _raycaster.far = LIDAR_CONFIG.maxRangeM;
    _hits.length = 0;
    _raycaster.intersectObjects(targets, false, _hits);

    const hit = _hits.length > 0;
    const rawDist = hit ? _hits[0].distance : LIDAR_CONFIG.maxRangeM;
    const measuredDist = hit
      ? Math.max(0.03, rawDist + deterministicNoise(elapsedS * 5 + i * 7, 0.012))
      : LIDAR_CONFIG.maxRangeM;

    if (measuredDist < minDistanceM) {
      minDistanceM = measuredDist;
    }
    if (hit && obstacleSet.has(_hits[0].object) && measuredDist < minObstacleM) {
      minObstacleM = measuredDist;
    }

    const drawDist = hit ? rawDist : Math.min(0.65, LIDAR_CONFIG.maxRangeM);
    rays.push({
      angleDeg,
      distanceM: measuredDist,
      hit,
      startX: _lidarOrigin.x,
      startZ: _lidarOrigin.z,
      endX: _lidarOrigin.x + _rayDir.x * drawDist,
      endZ: _lidarOrigin.z + _rayDir.z * drawDist,
    });
  }

  return {
    minDistanceM,
    detectedNearObstacle: minObstacleM <= LIDAR_CONFIG.stopDistanceM,
    obstacleStop: minDistanceM <= LIDAR_CONFIG.stopDistanceM,
    rays,
  };
}
