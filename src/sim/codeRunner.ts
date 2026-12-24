import { TagId } from './apriltagConfig';
import { NavState } from './jetbotController';
import { DetectedTag } from './virtualSensors';

export const DEFAULT_USER_CODE = `// Code điều khiển JetBot AprilTag (sửa trực tiếp & bấm "Chạy lại")
const CONFIG = {
  sequence: [0, 1, 2, 3],
  lidar_stop_m: 0.50,
  rules: {
    0: { scan_dir: "left",  desired_z_m: 0.40, forward_speed: 0.20, turn_speed_scan: 0.06, approach_turn: 0.04, center_margin: 0.10, stop_tolerance: 0.05 },
    1: { scan_dir: "right", desired_z_m: 0.40, forward_speed: 0.20, turn_speed_scan: 0.06, approach_turn: 0.04, center_margin: 0.10, stop_tolerance: 0.05 },
    2: { scan_dir: "left",  desired_z_m: 0.40, forward_speed: 0.20, turn_speed_scan: 0.06, approach_turn: 0.04, center_margin: 0.10, stop_tolerance: 0.05 },
    3: { scan_dir: "left",  desired_z_m: 0.30, forward_speed: 0.15, turn_speed_scan: 0.06, approach_turn: 0.04, center_margin: 0.08, stop_tolerance: 0.04 },
  },
};

// 1. Xoay tại chỗ tìm đúng AprilTag ID
function scan_for_tag(bot, targetId, rule) {
  const dir = rule.scan_dir === "right" ? -1 : 1;
  bot.setMotor(0, dir * rule.turn_speed_scan);
  return "Quét " + (dir > 0 ? "trái" : "phải") + " tìm ID " + targetId;
}

// 2. Căn lệch ngang trước, rồi tiến/lùi về đúng desired_z_m
function approach_tag(bot, det, rule) {
  if (Math.abs(det.xNorm) > rule.center_margin) {
    const turn = det.xNorm > 0 ? -rule.approach_turn : rule.approach_turn;
    bot.setMotor(0, turn);
    return "Căn giữa ID " + det.id + " (x=" + det.xNorm.toFixed(2) + ")";
  }

  const zDiff = det.zEstM - rule.desired_z_m;
  if (Math.abs(zDiff) <= rule.stop_tolerance) {
    bot.setMotor(0, 0);
    return "REACHED";
  }

  const trim = -det.xNorm * rule.approach_turn * 0.6;
  const speed = zDiff > 0 ? rule.forward_speed : -rule.forward_speed * 0.6;
  bot.setMotor(speed, trim);
  return (zDiff > 0 ? "Tiến " : "Lùi ") + "ID " + det.id + " (" + det.zEstM.toFixed(2) + "→" + rule.desired_z_m.toFixed(2) + "m)";
}

// 3. Vòng lặp chính: 0 → 1 → 2 → 3
function run_maze(bot, ctx) {
  const targetId = CONFIG.sequence[ctx.waypointIndex];
  const rule = CONFIG.rules[targetId];
  const det = ctx.findTag(targetId);

  // Dừng an toàn khi RPLIDAR phát hiện vật cản <= lidar_stop_m
  if (ctx.lidarMinM <= CONFIG.lidar_stop_m && ctx.state !== "SCAN_FOR_TAG") {
    bot.setMotor(0, 0);
    ctx.setState("OBSTACLE_HOLD");
    return "Dừng LIDAR: " + ctx.lidarMinM.toFixed(2) + " m";
  }

  if (ctx.state === "OBSTACLE_HOLD") {
    if (ctx.lidarMinM > CONFIG.lidar_stop_m + 0.03) {
      ctx.setState(det ? "APPROACH_TAG" : "SCAN_FOR_TAG");
    } else {
      bot.setMotor(0, 0);
      return "Chờ thông thoáng (" + ctx.lidarMinM.toFixed(2) + " m)";
    }
  }

  if (ctx.state === "SCAN_FOR_TAG") {
    if (det && ctx.confirmTag()) {
      ctx.setState("APPROACH_TAG");
    }
    return scan_for_tag(bot, targetId, rule);
  }

  if (ctx.state === "APPROACH_TAG") {
    if (!det) {
      if (ctx.tagLostTooLong()) {
        ctx.countRescan();
        ctx.setState("SCAN_FOR_TAG");
      }
      bot.setMotor(0, 0);
      return "Mất dấu ID " + targetId + " → tìm lại";
    }
    ctx.resetLostTimer();
    const res = approach_tag(bot, det, rule);
    if (res === "REACHED") {
      ctx.markReached(targetId, rule.desired_z_m, det);
      if (ctx.waypointIndex < CONFIG.sequence.length - 1) {
        ctx.nextWaypoint();
        ctx.setState("SCAN_FOR_TAG");
        return "Đạt ID " + targetId + " → sang ID " + CONFIG.sequence[ctx.waypointIndex];
      }
      ctx.complete();
      return "Hoàn thành 4/4 AprilTag";
    }
    return res;
  }

  bot.setMotor(0, 0);
  return "Sẵn sàng";
}
`;

export interface UserBotApi {
  setMotor: (linear: number, angular: number) => void;
}

export interface UserRunContext {
  waypointIndex: number;
  state: NavState;
  lidarMinM: number;
  pathState: 'CLEAR' | 'BLOCKED';
  findTag: (id: number) => DetectedTag | null;
  detectedTags: DetectedTag[];
  setState: (s: NavState) => void;
  confirmTag: () => boolean;
  tagLostTooLong: () => boolean;
  resetLostTimer: () => void;
  countRescan: () => void;
  markReached: (id: TagId, desiredZ: number, det: DetectedTag) => void;
  nextWaypoint: () => void;
  complete: () => void;
}

export interface CompiledUserProgram {
  runMaze: (bot: UserBotApi, ctx: UserRunContext) => string | void;
  getCenterMargin: (tagId: TagId) => number;
  getLidarStopM: () => number;
  sequence: TagId[];
}

export function compileUserCode(
  source: string,
): { program: CompiledUserProgram | null; error: string | null } {
  try {
    // Wrap user source safely and return required entrypoints
    const factory = new Function(
      `"use strict";
      ${source}
      if (typeof run_maze !== 'function') {
        throw new Error('Thiếu hàm run_maze(bot, ctx)');
      }
      if (typeof scan_for_tag !== 'function') {
        throw new Error('Thiếu hàm scan_for_tag(bot, targetId, rule)');
      }
      if (typeof approach_tag !== 'function') {
        throw new Error('Thiếu hàm approach_tag(bot, det, rule)');
      }
      return {
        runMaze: run_maze,
        config: typeof CONFIG !== 'undefined' ? CONFIG : null,
      };`,
    );

    const exported = factory() as {
      runMaze: (bot: UserBotApi, ctx: UserRunContext) => string | void;
      config: {
        sequence?: number[];
        lidar_stop_m?: number;
        rules?: Record<number, { center_margin?: number }>;
      } | null;
    };

    const rawSeq = Array.isArray(exported.config?.sequence)
      ? exported.config!.sequence.filter(
          (id): id is TagId => id === 0 || id === 1 || id === 2 || id === 3,
        )
      : ([0, 1, 2, 3] as TagId[]);
    const sequence: TagId[] = rawSeq.length > 0 ? rawSeq : [0, 1, 2, 3];

    return {
      program: {
        runMaze: exported.runMaze,
        getCenterMargin: (tagId: TagId) => {
          const val = exported.config?.rules?.[tagId]?.center_margin;
          return typeof val === 'number' && Number.isFinite(val) ? val : 0.10;
        },
        getLidarStopM: () => {
          const val = exported.config?.lidar_stop_m;
          return typeof val === 'number' && Number.isFinite(val) ? val : 0.50;
        },
        sequence,
      },
      error: null,
    };
  } catch (err) {
    return {
      program: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
