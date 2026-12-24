import {
  BOT_CONFIG,
  LIDAR_CONFIG,
  RED_LINE_HALF_M,
  TAG_SEQUENCE,
  TagId,
  TagRule,
} from './apriltagConfig';
import { ObstacleItem } from './models';
import { getSlopeGradient, TerrainMapDef } from './terrainMaps';
import { CameraSenseResult, DetectedTag, LidarSenseResult } from './virtualSensors';

export type NavState =
  | 'IDLE'
  | 'SCAN_FOR_TAG'
  | 'APPROACH_TAG'
  | 'OBSTACLE_HOLD'
  | 'COMPLETED';

export interface BotPose {
  x: number;
  z: number;
  yaw: number;
}

export interface WaypointCheckResult {
  id: TagId;
  desiredZ: number;
  actualZ: number;
  estZ: number;
  errorZ: number;
  timeS: number;
}

export interface RunLogEntry {
  runNumber: number;
  durationS: number;
  maxZErrorM: number;
  obstacleStops: number;
  rescanCount: number;
  status: 'PASS' | 'WARN';
}

export interface ControllerStepOutput {
  linearCmd: number;
  angularCmd: number;
  state: NavState;
  targetTagId: TagId;
  waypointIndex: number;
  detectedTarget: DetectedTag | null;
  statusNote: string;
  completedJustNow: boolean;
  reachedWaypoints: WaypointCheckResult[];
  rescanCount: number;
  obstacleStopCount: number;
  crossedRedLine: boolean;
}

export class JetBotAprilTagController {
  public state: NavState = 'IDLE';
  public waypointIndex = 0;
  public runTimeS = 0;
  public reachedWaypoints: WaypointCheckResult[] = [];
  public rescanCount = 0;
  public obstacleStopCount = 0;
  public crossedRedLine = false;

  private lostTagTimerS = 0;
  private confirmTagFrames = 0;
  private resumeStateAfterObstacle: NavState = 'SCAN_FOR_TAG';
  private wasInObstacleHold = false;

  public reset(): void {
    this.state = 'IDLE';
    this.waypointIndex = 0;
    this.runTimeS = 0;
    this.lostTagTimerS = 0;
    this.confirmTagFrames = 0;
    this.reachedWaypoints = [];
    this.rescanCount = 0;
    this.obstacleStopCount = 0;
    this.crossedRedLine = false;
    this.resumeStateAfterObstacle = 'SCAN_FOR_TAG';
    this.wasInObstacleHold = false;
  }

  public start(): void {
    if (this.state === 'IDLE' || this.state === 'COMPLETED') {
      this.reset();
      this.state = 'SCAN_FOR_TAG';
    }
  }

  public getTargetTagId(): TagId {
    const idx = Math.min(this.waypointIndex, TAG_SEQUENCE.length - 1);
    return TAG_SEQUENCE[idx];
  }

  public step(
    dt: number,
    running: boolean,
    pose: BotPose,
    rules: Record<TagId, TagRule>,
    camera: CameraSenseResult,
    lidar: LidarSenseResult,
  ): ControllerStepOutput {
    const targetId = this.getTargetTagId();
    const rule = rules[targetId];
    const detectedTarget =
      camera.detectedTags.find((t) => t.id === targetId) ?? null;

    // Red-line boundary monitor
    if (
      Math.abs(pose.x) + BOT_CONFIG.radiusM > RED_LINE_HALF_M ||
      Math.abs(pose.z) + BOT_CONFIG.radiusM > RED_LINE_HALF_M
    ) {
      this.crossedRedLine = true;
    }

    if (!running || this.state === 'IDLE' || this.state === 'COMPLETED') {
      return {
        linearCmd: 0,
        angularCmd: 0,
        state: this.state,
        targetTagId: targetId,
        waypointIndex: this.waypointIndex,
        detectedTarget,
        statusNote:
          this.state === 'COMPLETED'
            ? 'Hoàn thành 4/4 AprilTag'
            : 'Sẵn sàng',
        completedJustNow: false,
        reachedWaypoints: this.reachedWaypoints,
        rescanCount: this.rescanCount,
        obstacleStopCount: this.obstacleStopCount,
        crossedRedLine: this.crossedRedLine,
      };
    }

    this.runTimeS += dt;

    // Virtual LIDAR safety stop (<= 0.50 m -> stop immediately before moving/approaching)
    if (
      lidar.obstacleStop &&
      (this.state === 'APPROACH_TAG' || this.state === 'OBSTACLE_HOLD')
    ) {
      if (!this.wasInObstacleHold) {
        this.wasInObstacleHold = true;
        this.obstacleStopCount++;
        if (this.state !== 'OBSTACLE_HOLD') {
          this.resumeStateAfterObstacle = this.state;
        }
      }
      this.state = 'OBSTACLE_HOLD';
      return {
        linearCmd: 0,
        angularCmd: 0,
        state: this.state,
        targetTagId: targetId,
        waypointIndex: this.waypointIndex,
        detectedTarget,
        statusNote: `Dừng LIDAR: vật cản ${lidar.minDistanceM.toFixed(2)} m`,
        completedJustNow: false,
        reachedWaypoints: this.reachedWaypoints,
        rescanCount: this.rescanCount,
        obstacleStopCount: this.obstacleStopCount,
        crossedRedLine: this.crossedRedLine,
      };
    }

    if (this.state === 'OBSTACLE_HOLD') {
      // Hysteresis before resuming
      if (lidar.minDistanceM > LIDAR_CONFIG.stopDistanceM + 0.03) {
        this.wasInObstacleHold = false;
        this.state = detectedTarget ? 'APPROACH_TAG' : this.resumeStateAfterObstacle;
      } else {
        return {
          linearCmd: 0,
          angularCmd: 0,
          state: this.state,
          targetTagId: targetId,
          waypointIndex: this.waypointIndex,
          detectedTarget,
          statusNote: `Chờ thông thoáng (${lidar.minDistanceM.toFixed(2)} m)`,
          completedJustNow: false,
          reachedWaypoints: this.reachedWaypoints,
          rescanCount: this.rescanCount,
          obstacleStopCount: this.obstacleStopCount,
          crossedRedLine: this.crossedRedLine,
        };
      }
    }

    // 1. SCAN_FOR_TAG: spin in place until target tag ID is seen
    if (this.state === 'SCAN_FOR_TAG') {
      if (detectedTarget) {
        this.confirmTagFrames++;
        if (this.confirmTagFrames >= 2) {
          this.confirmTagFrames = 0;
          this.lostTagTimerS = 0;
          this.state = 'APPROACH_TAG';
        }
      } else {
        this.confirmTagFrames = 0;
      }

      const spinSign = rule.scanDir === 'left' ? 1 : -1;
      return {
        linearCmd: 0,
        angularCmd: spinSign * rule.turn_speed_scan,
        state: this.state,
        targetTagId: targetId,
        waypointIndex: this.waypointIndex,
        detectedTarget,
        statusNote: `Quét ${rule.scanDir === 'left' ? 'trái' : 'phải'} tìm ID ${targetId}`,
        completedJustNow: false,
        reachedWaypoints: this.reachedWaypoints,
        rescanCount: this.rescanCount,
        obstacleStopCount: this.obstacleStopCount,
        crossedRedLine: this.crossedRedLine,
      };
    }

    // 2. APPROACH_TAG: align horizontal center first, then drive to desired_z_m
    if (this.state === 'APPROACH_TAG') {
      if (!detectedTarget) {
        this.lostTagTimerS += dt;
        if (this.lostTagTimerS >= 0.25) {
          // Tag moved/occluded -> re-scan automatically
          this.lostTagTimerS = 0;
          this.rescanCount++;
          this.state = 'SCAN_FOR_TAG';
        }
        return {
          linearCmd: 0,
          angularCmd: 0,
          state: this.state,
          targetTagId: targetId,
          waypointIndex: this.waypointIndex,
          detectedTarget: null,
          statusNote: `Mất dấu ID ${targetId} → tìm lại`,
          completedJustNow: false,
          reachedWaypoints: this.reachedWaypoints,
          rescanCount: this.rescanCount,
          obstacleStopCount: this.obstacleStopCount,
          crossedRedLine: this.crossedRedLine,
        };
      }

      this.lostTagTimerS = 0;

      // Step 2a: Align horizontal offset first (|x_norm| <= center_margin)
      if (Math.abs(detectedTarget.xNorm) > rule.center_margin) {
        // xNorm > 0 means tag is to the right -> turn right (negative yaw)
        const turnSign = detectedTarget.xNorm > 0 ? -1 : 1;
        return {
          linearCmd: 0,
          angularCmd: turnSign * rule.approach_turn,
          state: this.state,
          targetTagId: targetId,
          waypointIndex: this.waypointIndex,
          detectedTarget,
          statusNote: `Căn giữa ID ${targetId} (x=${detectedTarget.xNorm.toFixed(2)})`,
          completedJustNow: false,
          reachedWaypoints: this.reachedWaypoints,
          rescanCount: this.rescanCount,
          obstacleStopCount: this.obstacleStopCount,
          crossedRedLine: this.crossedRedLine,
        };
      }

      // Step 2b: Move forward/backward to desired_z_m +/- stop_tolerance
      const zDiff = detectedTarget.zEstM - rule.desired_z_m;
      if (Math.abs(zDiff) <= rule.stop_tolerance) {
        this.reachedWaypoints.push({
          id: targetId,
          desiredZ: rule.desired_z_m,
          actualZ: detectedTarget.zRealM,
          estZ: detectedTarget.zEstM,
          errorZ: detectedTarget.zErrorM,
          timeS: this.runTimeS,
        });

        // 3. Advance to next waypoint (0 -> 1 -> 2 -> 3)
        if (this.waypointIndex < TAG_SEQUENCE.length - 1) {
          this.waypointIndex++;
          this.state = 'SCAN_FOR_TAG';
          return {
            linearCmd: 0,
            angularCmd: 0,
            state: this.state,
            targetTagId: this.getTargetTagId(),
            waypointIndex: this.waypointIndex,
            detectedTarget: null,
            statusNote: `Đạt ID ${targetId} → chuyển ID ${this.getTargetTagId()}`,
            completedJustNow: false,
            reachedWaypoints: this.reachedWaypoints,
            rescanCount: this.rescanCount,
            obstacleStopCount: this.obstacleStopCount,
            crossedRedLine: this.crossedRedLine,
          };
        }

        this.state = 'COMPLETED';
        return {
          linearCmd: 0,
          angularCmd: 0,
          state: this.state,
          targetTagId: targetId,
          waypointIndex: this.waypointIndex,
          detectedTarget,
          statusNote: 'Đạt đích ID 3 (Hoàn thành)',
          completedJustNow: true,
          reachedWaypoints: this.reachedWaypoints,
          rescanCount: this.rescanCount,
          obstacleStopCount: this.obstacleStopCount,
          crossedRedLine: this.crossedRedLine,
        };
      }

      // Gentle proportional yaw trim while moving forward/backward
      const trimTurn = -detectedTarget.xNorm * rule.approach_turn * 0.6;
      if (zDiff > rule.stop_tolerance) {
        return {
          linearCmd: rule.forward_speed,
          angularCmd: trimTurn,
          state: this.state,
          targetTagId: targetId,
          waypointIndex: this.waypointIndex,
          detectedTarget,
          statusNote: `Tiến tới ID ${targetId} (${detectedTarget.zEstM.toFixed(2)} m → ${rule.desired_z_m.toFixed(2)} m)`,
          completedJustNow: false,
          reachedWaypoints: this.reachedWaypoints,
          rescanCount: this.rescanCount,
          obstacleStopCount: this.obstacleStopCount,
          crossedRedLine: this.crossedRedLine,
        };
      }

      // Too close -> back up gently
      return {
        linearCmd: -rule.forward_speed * 0.6,
        angularCmd: trimTurn,
        state: this.state,
        targetTagId: targetId,
        waypointIndex: this.waypointIndex,
        detectedTarget,
        statusNote: `Lùi giữ khoảng cách ID ${targetId}`,
        completedJustNow: false,
        reachedWaypoints: this.reachedWaypoints,
        rescanCount: this.rescanCount,
        obstacleStopCount: this.obstacleStopCount,
        crossedRedLine: this.crossedRedLine,
      };
    }

    return {
      linearCmd: 0,
      angularCmd: 0,
      state: this.state,
      targetTagId: targetId,
      waypointIndex: this.waypointIndex,
      detectedTarget,
      statusNote: 'Chờ',
      completedJustNow: false,
      reachedWaypoints: this.reachedWaypoints,
      rescanCount: this.rescanCount,
      obstacleStopCount: this.obstacleStopCount,
      crossedRedLine: this.crossedRedLine,
    };
  }
}

export function advanceBotPose(
  pose: BotPose,
  linearCmd: number,
  angularCmd: number,
  dt: number,
  obstacles: ObstacleItem[],
): void {
  const vMps = linearCmd * BOT_CONFIG.wheelScaleMps;
  const omegaRad =
    (angularCmd * BOT_CONFIG.wheelScaleMps) / BOT_CONFIG.halfTrackM;

  pose.yaw += omegaRad * dt;
  // Local forward is -Z -> world forward = (-sin(yaw), -cos(yaw))
  const nextX = pose.x - Math.sin(pose.yaw) * vMps * dt;
  const nextZ = pose.z - Math.cos(pose.yaw) * vMps * dt;

  // Keep inside red boundary line and avoid obstacle penetration
  const maxCoord = RED_LINE_HALF_M - BOT_CONFIG.radiusM - 0.01;
  let clampedX = Math.max(-maxCoord, Math.min(maxCoord, nextX));
  let clampedZ = Math.max(-maxCoord, Math.min(maxCoord, nextZ));

  for (const obs of obstacles) {
    const ox = obs.group.position.x;
    const oz = obs.group.position.z;
    const minX = ox - obs.halfW - BOT_CONFIG.radiusM;
    const maxX = ox + obs.halfW + BOT_CONFIG.radiusM;
    const minZ = oz - obs.halfD - BOT_CONFIG.radiusM;
    const maxZ = oz + obs.halfD + BOT_CONFIG.radiusM;

    if (clampedX > minX && clampedX < maxX && clampedZ > minZ && clampedZ < maxZ) {
      const dxLeft = Math.abs(clampedX - minX);
      const dxRight = Math.abs(maxX - clampedX);
      const dzTop = Math.abs(clampedZ - minZ);
      const dzBottom = Math.abs(maxZ - clampedZ);
      const m = Math.min(dxLeft, dxRight, dzTop, dzBottom);
      if (m === dxLeft) clampedX = minX;
      else if (m === dxRight) clampedX = maxX;
      else if (m === dzTop) clampedZ = minZ;
      else clampedZ = maxZ;
    }
  }

  pose.x = clampedX;
  pose.z = clampedZ;
}

export interface TerrainStepResult {
  stalledBySlope: boolean;
  drifting: boolean;
  slope: number;
  height: number;
  pitchRad: number;
  rollRad: number;
}

function pushOutFromAabb(
  x: number,
  z: number,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
): [number, number] {
  if (x > minX && x < maxX && z > minZ && z < maxZ) {
    const dxL = Math.abs(x - minX);
    const dxR = Math.abs(maxX - x);
    const dzT = Math.abs(z - minZ);
    const dzB = Math.abs(maxZ - z);
    const m = Math.min(dxL, dxR, dzT, dzB);
    if (m === dxL) return [minX, z];
    if (m === dxR) return [maxX, z];
    if (m === dzT) return [x, minZ];
    return [x, maxZ];
  }
  return [x, z];
}

/**
 * Advances JetBot pose across a TerrainMapDef with realistic slope tilt,
 * gentle uphill/bump resistance, cornering slip on low-grip surfaces,
 * perimeter clamping, obstacle AABBs, AND interior wall AABBs.
 */
export function advanceBotOnTerrain(
  pose: BotPose,
  linearCmd: number,
  angularCmd: number,
  dt: number,
  obstacles: ObstacleItem[],
  map: TerrainMapDef,
  isAutoMode = false,
): TerrainStepResult {
  const { dhdx, dhdz } = getSlopeGradient(map, pose.x, pose.z);

  const fwdX = -Math.sin(pose.yaw);
  const fwdZ = -Math.cos(pose.yaw);
  const rightX = Math.cos(pose.yaw);
  const rightZ = -Math.sin(pose.yaw);

  const fwdSlope = dhdx * fwdX + dhdz * fwdZ;
  const rightSlope = dhdx * rightX + dhdz * rightZ;
  const bump = map.bumpinessAt(pose.x, pose.z);
  const grip = map.gripAt(pose.x, pose.z);

  const movingUphill =
    (linearCmd > 0.01 && fwdSlope > 0.04) ||
    (linearCmd < -0.01 && fwdSlope < -0.04);
  const slopeSlow = movingUphill ? Math.min(0.28, Math.abs(fwdSlope) * 0.6) : 0;
  const bumpSlow = Math.min(0.18, bump * 0.35);
  const effectiveSpeedMult = 1.0 - Math.max(slopeSlow, bumpSlow);

  const vMps = linearCmd * BOT_CONFIG.wheelScaleMps * effectiveSpeedMult;
  const omegaRad =
    (angularCmd * BOT_CONFIG.wheelScaleMps) / BOT_CONFIG.halfTrackM;

  // Mild cornering drift on low-grip track when turning fast
  const turnIntensity = Math.abs(angularCmd);
  const speedAbs = Math.abs(linearCmd);
  const lowGripFactor = Math.max(0, 1.0 - grip);
  const driftStrength =
    !isAutoMode && speedAbs > 0.14 && turnIntensity > 0.03 && lowGripFactor > 0.08
      ? lowGripFactor * 0.25 * (speedAbs / 0.25) * (turnIntensity / 0.08)
      : 0;
  const drifting = driftStrength > 0.06;

  const effectiveOmega = drifting
    ? omegaRad * (1.0 - Math.min(0.22, driftStrength * 0.4))
    : omegaRad;
  pose.yaw += effectiveOmega * dt;

  const newFwdX = -Math.sin(pose.yaw);
  const newFwdZ = -Math.cos(pose.yaw);
  const newRightX = Math.cos(pose.yaw);
  const newRightZ = -Math.sin(pose.yaw);

  const lateralSlipMps = drifting
    ? Math.sign(angularCmd) * Math.min(0.16, driftStrength * 0.22)
    : 0;

  let nextX = pose.x + (newFwdX * vMps + newRightX * lateralSlipMps) * dt;
  let nextZ = pose.z + (newFwdZ * vMps + newRightZ * lateralSlipMps) * dt;

  // Keep inside red boundary line
  const maxX = map.redHalfX - BOT_CONFIG.radiusM - 0.01;
  const maxZ = map.redHalfZ - BOT_CONFIG.radiusM - 0.01;
  let clampedX = Math.max(-maxX, Math.min(maxX, nextX));
  let clampedZ = Math.max(-maxZ, Math.min(maxZ, nextZ));

  // Avoid obstacle penetration
  for (const obs of obstacles) {
    const ox = obs.group.position.x;
    const oz = obs.group.position.z;
    [clampedX, clampedZ] = pushOutFromAabb(
      clampedX,
      clampedZ,
      ox - obs.halfW - BOT_CONFIG.radiusM,
      ox + obs.halfW + BOT_CONFIG.radiusM,
      oz - obs.halfD - BOT_CONFIG.radiusM,
      oz + obs.halfD + BOT_CONFIG.radiusM,
    );
  }

  // Avoid wall & chicane divider penetration
  for (const w of map.walls) {
    [clampedX, clampedZ] = pushOutFromAabb(
      clampedX,
      clampedZ,
      w.x - w.w / 2 - BOT_CONFIG.radiusM,
      w.x + w.w / 2 + BOT_CONFIG.radiusM,
      w.z - w.d / 2 - BOT_CONFIG.radiusM,
      w.z + w.d / 2 + BOT_CONFIG.radiusM,
    );
  }

  pose.x = clampedX;
  pose.z = clampedZ;

  const height = map.heightAt(clampedX, clampedZ);
  // In Three.js local space (-Z forward, +X right):
  // Climbing uphill (+fwdSlope) tilts nose UP => positive rotation.x
  // Ground rising to right (+rightSlope) tilts right side UP => positive rotation.z
  const pitchRad = Math.atan(fwdSlope);
  const rollRad = Math.atan(rightSlope);

  return {
    stalledBySlope: false,
    drifting,
    slope: fwdSlope,
    height,
    pitchRad,
    rollRad,
  };
}

