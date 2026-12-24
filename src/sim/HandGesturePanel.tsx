import { useEffect, useRef, useState } from 'react';
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import {
  classifyOneHandGesture,
  FingerStates,
  GESTURE_COMMANDS,
  GestureAction,
  GestureCommand,
  HAND_CONNECTIONS,
  HandLandmarkPoint,
} from './handGestureClassifier';

interface HandGesturePanelProps {
  visible: boolean;
  onCommand: (cmd: GestureCommand) => void;
}

const MEDIAPIPE_WASM_URL =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/wasm';
const HAND_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

const ACTION_COLOR: Record<GestureAction, string> = {
  FORWARD: 'text-emerald-300',
  FORWARD_LEFT: 'text-emerald-300',
  FORWARD_RIGHT: 'text-emerald-300',
  BACKWARD: 'text-amber-300',
  BACKWARD_LEFT: 'text-amber-300',
  BACKWARD_RIGHT: 'text-amber-300',
  TURN_LEFT: 'text-sky-300',
  TURN_RIGHT: 'text-sky-300',
  STOP: 'text-rose-300',
};

function strokeForAction(action: GestureAction): string {
  if (action === 'STOP') return '#fb7185';
  if (action === 'TURN_LEFT' || action === 'TURN_RIGHT') return '#38bdf8';
  if (action.startsWith('BACKWARD')) return '#fbbf24';
  return '#34d399';
}

function drawSkeleton(
  ctx: CanvasRenderingContext2D,
  lm: HandLandmarkPoint[],
  cw: number,
  ch: number,
  action: GestureAction,
  fingers: FingerStates,
) {
  ctx.strokeStyle = strokeForAction(action);
  ctx.lineWidth = 2.0;
  for (const [a, b] of HAND_CONNECTIONS) {
    ctx.beginPath();
    ctx.moveTo((1 - lm[a].x) * cw, lm[a].y * ch);
    ctx.lineTo((1 - lm[b].x) * cw, lm[b].y * ch);
    ctx.stroke();
  }

  // Highlight fingertips that are currently raised
  const tipStates: [number, boolean][] = [
    [4, fingers.thumb],
    [8, fingers.index],
    [12, fingers.middle],
    [16, fingers.ring],
    [20, fingers.pinky],
  ];
  const tipSet = new Map<number, boolean>(tipStates);

  lm.forEach((pt, idx) => {
    const isRaisedTip = tipSet.get(idx) === true;
    ctx.beginPath();
    ctx.arc(
      (1 - pt.x) * cw,
      pt.y * ch,
      isRaisedTip ? 4.2 : 2.0,
      0,
      Math.PI * 2,
    );
    ctx.fillStyle = isRaisedTip ? '#fde047' : '#f8fafc';
    ctx.fill();
  });
}

export default function HandGesturePanel({
  visible,
  onCommand,
}: HandGesturePanelProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const onCommandRef = useRef(onCommand);
  onCommandRef.current = onCommand;

  const [initState, setInitState] = useState<'loading' | 'ready' | 'error'>(
    'loading',
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [handDetected, setHandDetected] = useState(false);
  const [activeAction, setActiveAction] = useState<GestureAction>('STOP');
  const [fingerBadges, setFingerBadges] = useState<FingerStates>({
    thumb: false,
    index: false,
    middle: false,
    ring: false,
    pinky: false,
  });

  useEffect(() => {
    let cancelled = false;
    let rafId = 0;
    let stream: MediaStream | null = null;
    let landmarker: HandLandmarker | null = null;
    let lastVideoTime = -1;

    // Sliding majority-vote buffer (last 5 frames) for rock-solid, flicker-free gestures
    const history: GestureAction[] = [];
    let currentAction: GestureAction = 'STOP';
    let lastBadgeUpdateMs = 0;

    const pushStableAction = (next: GestureAction) => {
      if (next === currentAction) return;
      currentAction = next;
      setActiveAction(next);
      onCommandRef.current(GESTURE_COMMANDS[next]);
    };

    const voteStable = (raw: GestureAction) => {
      history.push(raw);
      if (history.length > 5) history.shift();

      // Fast safety stop on 2 consecutive STOP frames
      if (
        history.length >= 2 &&
        history[history.length - 1] === 'STOP' &&
        history[history.length - 2] === 'STOP'
      ) {
        pushStableAction('STOP');
        return;
      }

      // Require >= 3 of last 5 frames to agree before switching
      const counts = new Map<GestureAction, number>();
      let best: GestureAction = currentAction;
      let bestCount = 0;
      for (const act of history) {
        const c = (counts.get(act) ?? 0) + 1;
        counts.set(act, c);
        if (c > bestCount) {
          bestCount = c;
          best = act;
        }
      }
      if (bestCount >= 3) {
        pushStableAction(best);
      }
    };

    async function start() {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('Trình duyệt không hỗ trợ webcam (getUserMedia).');
        }

        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: 'user',
            width: { ideal: 320 },
            height: { ideal: 240 },
          },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();

        const vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL);
        try {
          landmarker = await HandLandmarker.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath: HAND_MODEL_URL,
              delegate: 'GPU',
            },
            runningMode: 'VIDEO',
            numHands: 1,
            minHandDetectionConfidence: 0.60,
            minHandPresenceConfidence: 0.60,
            minTrackingConfidence: 0.55,
          });
        } catch {
          landmarker = await HandLandmarker.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath: HAND_MODEL_URL,
              delegate: 'CPU',
            },
            runningMode: 'VIDEO',
            numHands: 1,
            minHandDetectionConfidence: 0.60,
            minHandPresenceConfidence: 0.60,
            minTrackingConfidence: 0.55,
          });
        }

        if (cancelled) {
          landmarker.close();
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        setInitState('ready');
        setErrorMsg(null);

        const detectLoop = () => {
          if (cancelled) return;
          const vid = videoRef.current;
          const cvs = canvasRef.current;

          if (vid && cvs && vid.readyState >= 2 && landmarker) {
            const ctx = cvs.getContext('2d');
            if (ctx) {
              const cw = cvs.width;
              const ch = cvs.height;

              ctx.save();
              ctx.scale(-1, 1);
              ctx.drawImage(vid, -cw, 0, cw, ch);
              ctx.restore();

              if (vid.currentTime !== lastVideoTime) {
                lastVideoTime = vid.currentTime;
                const result = landmarker.detectForVideo(vid, performance.now());
                const hands = result.landmarks ?? [];

                if (hands.length > 0) {
                  const lm = hands[0] as HandLandmarkPoint[];
                  const { command, fingers } = classifyOneHandGesture(lm);
                  setHandDetected(true);
                  voteStable(command.action);
                  drawSkeleton(ctx, lm, cw, ch, currentAction, fingers);

                  const now = performance.now();
                  if (now - lastBadgeUpdateMs > 100) {
                    lastBadgeUpdateMs = now;
                    setFingerBadges(fingers);
                  }
                } else {
                  setHandDetected(false);
                  voteStable('STOP');
                }
              }
            }
          }

          rafId = requestAnimationFrame(detectLoop);
        };

        rafId = requestAnimationFrame(detectLoop);
      } catch (err) {
        if (cancelled) return;
        const msg =
          err instanceof Error
            ? err.message
            : 'Không thể mở webcam hoặc tải MediaPipe Hands.';
        setErrorMsg(msg);
        setInitState('error');
        onCommandRef.current(GESTURE_COMMANDS.STOP);
      }
    }

    start();

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      onCommandRef.current(GESTURE_COMMANDS.STOP);
      if (landmarker) {
        try {
          landmarker.close();
        } catch {
          // ignore close error on unmount
        }
        landmarker = null;
      }
      if (stream) {
        stream.getTracks().forEach((track) => track.stop());
        stream = null;
      }
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
    };
  }, []);

  const cmd = GESTURE_COMMANDS[activeAction];

  return (
    <div
      className={`pointer-events-auto overflow-hidden rounded-xl border border-white/15 bg-slate-950/75 shadow-lg ${
        visible ? '' : 'hidden'
      }`}
    >
      <div className="flex items-center justify-between gap-2 border-b border-white/10 px-2.5 py-1 font-mono text-[10px]">
        <span className="text-slate-200">Cử chỉ 1 tay</span>
        <span className={`font-semibold ${ACTION_COLOR[activeAction]}`}>
          {cmd.label}
        </span>
      </div>

      <div className="relative h-[165px] w-[236px] bg-slate-900">
        <video
          ref={videoRef}
          playsInline
          muted
          autoPlay
          className="hidden"
        />
        <canvas
          ref={canvasRef}
          width={236}
          height={165}
          className="block h-full w-full"
        />

        {initState === 'loading' && (
          <div className="absolute inset-0 flex items-center justify-center bg-slate-950/80 px-3 text-center text-[11px] text-slate-300">
            Đang mở webcam &amp; MediaPipe...
          </div>
        )}

        {initState === 'error' && (
          <div className="absolute inset-0 flex items-center justify-center bg-slate-950/90 px-3 text-center text-[11px] text-rose-300">
            {errorMsg ?? 'Không truy cập được webcam'}
          </div>
        )}

        {initState === 'ready' && !handDetected && (
          <div className="pointer-events-none absolute inset-x-0 bottom-1.5 text-center font-mono text-[10px] text-slate-200/90 drop-shadow">
            Giơ 1 bàn tay trước webcam
          </div>
        )}

        {initState === 'ready' && handDetected && (
          <div className="pointer-events-none absolute bottom-1.5 left-1.5 flex gap-0.5 rounded bg-slate-950/70 px-1 py-0.5 font-mono text-[9px]">
            {(
              [
                ['C', fingerBadges.thumb],
                ['T', fingerBadges.index],
                ['G', fingerBadges.middle],
                ['A', fingerBadges.ring],
                ['Ú', fingerBadges.pinky],
              ] as const
            ).map(([lbl, on]) => (
              <span
                key={lbl}
                className={on ? 'font-bold text-yellow-300' : 'text-slate-500'}
              >
                {lbl}
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="space-y-0.5 border-t border-white/10 px-2.5 py-1.5 font-mono text-[9px] leading-snug text-slate-300">
        <div>
          <span className="text-emerald-300">Trỏ:</span> Tiến ·{' '}
          <span className="text-amber-300">Trỏ+Giữa:</span> Lùi
        </div>
        <div>
          <span className="text-sky-300">Cái:</span> Quay phải ·{' '}
          <span className="text-sky-300">Út:</span> Quay trái
        </div>
        <div>
          <span className="text-slate-200">+Cái:</span> Rẽ phải ·{' '}
          <span className="text-slate-200">+Út:</span> Rẽ trái ·{' '}
          <span className="text-rose-300">5 ngón:</span> Dừng
        </div>
      </div>
    </div>
  );
}
