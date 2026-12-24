export type GestureAction =
  | 'STOP'
  | 'FORWARD'
  | 'FORWARD_LEFT'
  | 'FORWARD_RIGHT'
  | 'BACKWARD'
  | 'BACKWARD_LEFT'
  | 'BACKWARD_RIGHT'
  | 'TURN_LEFT'
  | 'TURN_RIGHT';

export interface GestureCommand {
  action: GestureAction;
  label: string;
  linear: number;
  angular: number;
}

export interface HandLandmarkPoint {
  x: number;
  y: number;
  z: number;
}

export const GESTURE_COMMANDS: Record<GestureAction, GestureCommand> = {
  FORWARD: {
    action: 'FORWARD',
    label: 'Tiến thẳng',
    linear: 0.24,
    angular: 0,
  },
  BACKWARD: {
    action: 'BACKWARD',
    label: 'Lùi thẳng',
    linear: -0.18,
    angular: 0,
  },
  TURN_RIGHT: {
    action: 'TURN_RIGHT',
    label: 'Quay phải',
    linear: 0,
    angular: -0.085,
  },
  TURN_LEFT: {
    action: 'TURN_LEFT',
    label: 'Quay trái',
    linear: 0,
    angular: 0.085,
  },
  FORWARD_RIGHT: {
    action: 'FORWARD_RIGHT',
    label: 'Tiến + Rẽ phải',
    linear: 0.21,
    angular: -0.082,
  },
  FORWARD_LEFT: {
    action: 'FORWARD_LEFT',
    label: 'Tiến + Rẽ trái',
    linear: 0.21,
    angular: 0.082,
  },
  BACKWARD_RIGHT: {
    action: 'BACKWARD_RIGHT',
    label: 'Lùi + Rẽ phải',
    linear: -0.16,
    angular: -0.075,
  },
  BACKWARD_LEFT: {
    action: 'BACKWARD_LEFT',
    label: 'Lùi + Rẽ trái',
    linear: -0.16,
    angular: 0.075,
  },
  STOP: {
    action: 'STOP',
    label: 'Dừng lại',
    linear: 0,
    angular: 0,
  },
};

// Standard MediaPipe 21-point hand skeleton bone connections
export const HAND_CONNECTIONS: readonly [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [0, 17], [17, 18], [18, 19], [19, 20],
];

function dist2D(a: HandLandmarkPoint, b: HandLandmarkPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export interface FingerStates {
  thumb: boolean;
  index: boolean;
  middle: boolean;
  ring: boolean;
  pinky: boolean;
}

export function detectFingerStates(lm: HandLandmarkPoint[]): FingerStates {
  const wrist = lm[0];
  const indexMcp = lm[5];
  const pinkyMcp = lm[17];
  const palmWidth = Math.max(0.05, dist2D(indexMcp, pinkyMcp));

  const isExtended = (mcp: number, pip: number, tip: number) => {
    const dTip = dist2D(wrist, lm[tip]);
    const dPip = dist2D(wrist, lm[pip]);
    const dMcp = dist2D(wrist, lm[mcp]);
    return dTip > dPip * 1.12 && dTip > dMcp * 1.25;
  };

  // Thumb check tuned strictly enough so a relaxed thumb beside the palm stays false,
  // preventing accidental "Tiến + Rẽ phải" when only Index is raised.
  const thumbDistPinkyTip = dist2D(pinkyMcp, lm[4]);
  const thumbDistPinkyIp = dist2D(pinkyMcp, lm[3]);
  const thumbSpreadFromIndex = dist2D(indexMcp, lm[4]);
  const thumb =
    thumbDistPinkyTip > thumbDistPinkyIp * 1.12 &&
    thumbSpreadFromIndex > palmWidth * 0.72;

  return {
    thumb,
    index: isExtended(5, 6, 8),
    middle: isExtended(9, 10, 12),
    ring: isExtended(13, 14, 16),
    pinky: isExtended(17, 18, 20),
  };
}

/**
 * Exact 1-hand finger-combination gesture mapping:
 *
 * Single gestures:
 * - Index only                         -> FORWARD        ("Tiến thẳng")
 * - Index + Middle                     -> BACKWARD       ("Lùi thẳng")
 * - Thumb only                         -> TURN_RIGHT     ("Quay phải")
 * - Pinky only                         -> TURN_LEFT      ("Quay trái")
 * - All 5 fingers open                 -> STOP           ("Dừng lại")
 *
 * Combined gestures:
 * - Index + Thumb                      -> FORWARD_RIGHT  ("Tiến + Rẽ phải")
 * - Index + Pinky                      -> FORWARD_LEFT   ("Tiến + Rẽ trái")
 * - Index + Middle + Thumb             -> BACKWARD_RIGHT ("Lùi + Rẽ phải")
 * - Index + Middle + Pinky             -> BACKWARD_LEFT  ("Lùi + Rẽ trái")
 */
export function classifyOneHandGesture(
  lm: HandLandmarkPoint[],
): { command: GestureCommand; fingers: FingerStates } {
  const empty: FingerStates = {
    thumb: false,
    index: false,
    middle: false,
    ring: false,
    pinky: false,
  };
  if (lm.length < 21) {
    return { command: GESTURE_COMMANDS.STOP, fingers: empty };
  }

  const f = detectFingerStates(lm);
  const { thumb: t, index: i, middle: m, ring: r, pinky: p } = f;

  // All 5 fingers open (or 4+ with ring raised) -> STOP
  if ((t && i && m && r && p) || (i && m && r && p)) {
    return { command: GESTURE_COMMANDS.STOP, fingers: f };
  }

  // Combined backward + turn
  if (i && m && t && !r && !p) {
    return { command: GESTURE_COMMANDS.BACKWARD_RIGHT, fingers: f };
  }
  if (i && m && p && !r && !t) {
    return { command: GESTURE_COMMANDS.BACKWARD_LEFT, fingers: f };
  }
  // Straight backward (index + middle)
  if (i && m && !r && !p && !t) {
    return { command: GESTURE_COMMANDS.BACKWARD, fingers: f };
  }

  // Combined forward + turn
  if (i && t && !m && !r && !p) {
    return { command: GESTURE_COMMANDS.FORWARD_RIGHT, fingers: f };
  }
  if (i && p && !m && !r && !t) {
    return { command: GESTURE_COMMANDS.FORWARD_LEFT, fingers: f };
  }
  // Straight forward (index only)
  if (i && !m && !r && !p && !t) {
    return { command: GESTURE_COMMANDS.FORWARD, fingers: f };
  }

  // Spin in place
  if (t && !i && !m && !r && !p) {
    return { command: GESTURE_COMMANDS.TURN_RIGHT, fingers: f };
  }
  if (p && !i && !m && !r && !t) {
    return { command: GESTURE_COMMANDS.TURN_LEFT, fingers: f };
  }

  return { command: GESTURE_COMMANDS.STOP, fingers: f };
}
