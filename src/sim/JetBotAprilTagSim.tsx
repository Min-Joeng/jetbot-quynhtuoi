import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Code2,
  Eye,
  EyeOff,
  Gamepad2,
  Hand,
  Link2,
  Map as MapIcon,
  Navigation,
  Pause,
  Play,
  RotateCcw,
} from 'lucide-react';
import {
  compileUserCode,
  DEFAULT_USER_CODE,
} from './codeRunner';
import CodeEditorPanel from './CodeEditorPanel';
import {
  GESTURE_COMMANDS,
  GestureAction,
  GestureCommand,
} from './handGestureClassifier';
import HandGesturePanel from './HandGesturePanel';
import { RunLogEntry } from './jetbotController';
import {
  CameraPreset,
  ControlMode,
  initMazeScene,
  MazeSceneHandle,
  SimTelemetry,
} from './mazeScene';
import {
  TERRAIN_MAP_LIST,
  TERRAIN_MAPS,
  TerrainMapId,
} from './terrainMaps';
import VirtualJoystick from './VirtualJoystick';

const INITIAL_TELEMETRY: SimTelemetry = {
  mode: 'auto',
  mapId: 'basic-maze',
  stalledBySlope: false,
  drifting: false,
  slopePct: 0,
  terrainHint: TERRAIN_MAPS['basic-maze'].hint,
  state: 'IDLE',
  targetTagId: 0,
  waypointIndex: 0,
  runTimeS: 0,
  statusNote: 'Sẵn sàng',
  zRealM: null,
  zEstM: null,
  zErrorM: null,
  xNorm: null,
  lidarMinM: 1.8,
  pathState: 'CLEAR',
  detectedIds: [],
  rescanCount: 0,
  obstacleStopCount: 0,
  crossedRedLine: false,
  reachedWaypoints: [],
  runtimeError: null,
};

const STATE_LABEL: Record<SimTelemetry['state'], string> = {
  IDLE: 'Chờ',
  SCAN_FOR_TAG: 'Quét tag',
  APPROACH_TAG: 'Tiếp cận',
  OBSTACLE_HOLD: 'Dừng vật cản',
  COMPLETED: 'Hoàn thành',
};

export default function JetBotAprilTagSim() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<MazeSceneHandle | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const keysRef = useRef<Set<string>>(new Set());

  const [uiVisible, setUiVisible] = useState(true);
  const [editorOpen, setEditorOpen] = useState(true);
  const [csiOpen, setCsiOpen] = useState(true);
  const [mode, setMode] = useState<ControlMode>('auto');
  const [mapId, setMapId] = useState<TerrainMapId>('basic-maze');
  const [running, setRunning] = useState(false);
  const [camPreset, setCamPreset] = useState<CameraPreset>('overview');
  const [telemetry, setTelemetry] = useState<SimTelemetry>(INITIAL_TELEMETRY);
  const [code, setCode] = useState(DEFAULT_USER_CODE);
  const [compileError, setCompileError] = useState<string | null>(null);
  const [runHistory, setRunHistory] = useState<RunLogEntry[]>([]);
  const [gestureCmd, setGestureCmd] = useState<GestureCommand>(
    GESTURE_COMMANDS.STOP,
  );
  const [copiedLink, setCopiedLink] = useState(false);
  const [contextLost, setContextLost] = useState(false);

  // Mount Three.js scene once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const initialCompiled = compileUserCode(DEFAULT_USER_CODE);
    setCompileError(initialCompiled.error);

    const handle = initMazeScene(container, initialCompiled.program, {
      onTelemetry: (t) => setTelemetry(t),
      onRunCompleted: (entry) => {
        setRunning(false);
        setRunHistory((prev) => [entry, ...prev].slice(0, 6));
      },
      onContextLost: (lost) => setContextLost(lost),
    });
    sceneRef.current = handle;

    return () => {
      handle.dispose();
      sceneRef.current = null;
    };
  }, []);

  // Attach/detach live 3D CSI preview canvas
  useEffect(() => {
    if (uiVisible && csiOpen && previewCanvasRef.current) {
      sceneRef.current?.setPreviewCanvas(previewCanvasRef.current);
    } else {
      sceneRef.current?.setPreviewCanvas(null);
    }
  }, [uiVisible, csiOpen]);

  // Keyboard shortcuts: H toggles UI; Arrow / WASD drive in Manual mode
  useEffect(() => {
    const pushKeyDrive = () => {
      const k = keysRef.current;
      let lin = 0;
      let ang = 0;
      if (k.has('ArrowUp') || k.has('KeyW')) lin += 0.24;
      if (k.has('ArrowDown') || k.has('KeyS')) lin -= 0.18;
      if (k.has('ArrowLeft') || k.has('KeyA')) ang += 0.082;
      if (k.has('ArrowRight') || k.has('KeyD')) ang -= 0.082;
      sceneRef.current?.setManualInput(lin, ang);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const inEditor =
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        (e.target instanceof HTMLElement && e.target.isContentEditable);
      if (inEditor) return;

      if (e.key.toLowerCase() === 'h') {
        setUiVisible((v) => !v);
        return;
      }

      if (
        mode === 'manual' &&
        [
          'ArrowUp',
          'ArrowDown',
          'ArrowLeft',
          'ArrowRight',
          'KeyW',
          'KeyA',
          'KeyS',
          'KeyD',
        ].includes(e.code)
      ) {
        e.preventDefault();
        keysRef.current.add(e.code);
        pushKeyDrive();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (keysRef.current.delete(e.code) && mode === 'manual') {
        pushKeyDrive();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      keysRef.current.clear();
    };
  }, [mode]);

  const handleModeChange = useCallback((nextMode: ControlMode) => {
    setMode(nextMode);
    keysRef.current.clear();
    sceneRef.current?.setMode(nextMode);
    if (nextMode !== 'auto') {
      setRunning(false);
    }
    if (nextMode !== 'gesture') {
      setGestureCmd(GESTURE_COMMANDS.STOP);
    }
  }, []);

  const handleMapChange = useCallback((nextMapId: TerrainMapId) => {
    setMapId(nextMapId);
    setRunning(false);
    keysRef.current.clear();
    sceneRef.current?.setMap(nextMapId);
  }, []);

  const handleGestureCommand = useCallback((cmd: GestureCommand) => {
    sceneRef.current?.setManualInput(cmd.linear, cmd.angular);
    setGestureCmd(cmd);
  }, []);

  const toggleRun = useCallback(() => {
    if (mode !== 'auto') {
      handleModeChange('auto');
      sceneRef.current?.setRunning(true);
      setRunning(true);
      return;
    }
    setRunning((prev) => {
      const next = !prev;
      if (next) {
        const compiled = compileUserCode(code);
        setCompileError(compiled.error);
        if (compiled.program) {
          sceneRef.current?.setUserProgram(compiled.program);
          sceneRef.current?.setRunning(true);
          return true;
        }
        return false;
      }
      sceneRef.current?.setRunning(false);
      return false;
    });
  }, [code, mode, handleModeChange]);

  const handleRunEditedCode = useCallback(() => {
    const compiled = compileUserCode(code);
    setCompileError(compiled.error);
    if (!compiled.program) return;
    setMode('auto');
    setRunning(true);
    sceneRef.current?.restartWithProgram(compiled.program);
  }, [code]);

  const handleResetCode = useCallback(() => {
    setCode(DEFAULT_USER_CODE);
    const compiled = compileUserCode(DEFAULT_USER_CODE);
    setCompileError(compiled.error);
    if (compiled.program) {
      sceneRef.current?.setUserProgram(compiled.program);
    }
  }, []);

  const handleResetBot = useCallback(() => {
    setRunning(false);
    sceneRef.current?.resetBotOnly();
  }, []);

  const handleResetAll = useCallback(() => {
    setRunning(false);
    sceneRef.current?.resetAll();
  }, []);

  const handlePreset = useCallback((preset: CameraPreset) => {
    setCamPreset(preset);
    sceneRef.current?.setCameraPreset(preset);
  }, []);

  const handleShareLink = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      setCopiedLink(false);
    }
  }, []);

  const handleJoystick = useCallback((lin: number, ang: number) => {
    sceneRef.current?.setManualInput(lin, ang);
  }, []);

  const gestureColor = (action: GestureAction) =>
    action === 'STOP'
      ? 'text-rose-300'
      : action === 'TURN_LEFT' || action === 'TURN_RIGHT'
        ? 'text-sky-300'
        : action.startsWith('BACKWARD')
          ? 'text-amber-300'
          : 'text-emerald-300';

  const activeMap = TERRAIN_MAPS[mapId];

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-slate-950 text-slate-100 select-none">
      {/* Full-viewport Three.js 3D canvas */}
      <div ref={mountRef} className="absolute inset-0 h-full w-full" />

      {contextLost && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-slate-950/85 text-sm text-slate-200">
          WebGL context bị gián đoạn — đang khôi phục...
        </div>
      )}

      {/* Always-accessible minimal top-right buttons */}
      <div className="pointer-events-auto absolute top-3 right-3 z-30 flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => setEditorOpen((v) => !v)}
          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
            editorOpen && uiVisible
              ? 'border-sky-400/60 bg-sky-500/20 text-sky-200'
              : 'border-white/15 bg-slate-950/60 text-slate-200 hover:bg-slate-900/80'
          } ${!uiVisible ? 'hidden' : ''}`}
        >
          <Code2 className="h-3.5 w-3.5" />
          <span>Code</span>
        </button>

        <button
          type="button"
          onClick={() => setCsiOpen((v) => !v)}
          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
            csiOpen && uiVisible
              ? 'border-sky-400/60 bg-sky-500/20 text-sky-200'
              : 'border-white/15 bg-slate-950/60 text-slate-200 hover:bg-slate-900/80'
          } ${!uiVisible ? 'hidden' : ''}`}
        >
          <Camera className="h-3.5 w-3.5" />
          <span>Camera</span>
        </button>

        <button
          type="button"
          onClick={() => setUiVisible((v) => !v)}
          className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-slate-950/60 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-900/80 whitespace-nowrap"
          title="Ẩn/hiện panel (H)"
        >
          {uiVisible ? (
            <>
              <EyeOff className="h-3.5 w-3.5" />
              <span>Ẩn UI</span>
            </>
          ) : (
            <>
              <Eye className="h-3.5 w-3.5" />
              <span>Hiện UI</span>
            </>
          )}
        </button>
      </div>

      {uiVisible && (
        <div className="pointer-events-none absolute top-3 left-3 z-20 flex max-w-[calc(100vw-240px)] flex-col gap-1.5">
          {/* Row 1: Title + Mode Switch + Map Địa Hình + Actions */}
          <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 rounded-xl border border-white/15 bg-slate-950/65 px-2.5 py-1.5">
            <span className="mr-0.5 text-xs font-semibold tracking-tight text-white whitespace-nowrap">
              JetBot 3D
            </span>

            {/* Mode switch: Tự hành | Phím | Cử chỉ tay */}
            <div className="flex items-center rounded-lg border border-white/10 bg-black/35 p-0.5">
              <button
                type="button"
                onClick={() => handleModeChange('auto')}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs transition-colors whitespace-nowrap ${
                  mode === 'auto'
                    ? 'bg-sky-500/85 font-medium text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Navigation className="h-3 w-3" />
                <span>Tự hành</span>
              </button>
              <button
                type="button"
                onClick={() => handleModeChange('manual')}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs transition-colors whitespace-nowrap ${
                  mode === 'manual'
                    ? 'bg-amber-500/85 font-medium text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Gamepad2 className="h-3 w-3" />
                <span>Phím</span>
              </button>
              <button
                type="button"
                onClick={() => handleModeChange('gesture')}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs transition-colors whitespace-nowrap ${
                  mode === 'gesture'
                    ? 'bg-emerald-500/85 font-medium text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Hand className="h-3 w-3" />
                <span>Cử chỉ tay</span>
              </button>
            </div>

            {/* Map Địa Hình dropdown */}
            <div className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-black/35 px-2 py-0.5">
              <MapIcon className="h-3 w-3 shrink-0 text-sky-300" />
              <label htmlFor="terrain-map-select" className="sr-only">
                Map Địa Hình
              </label>
              <select
                id="terrain-map-select"
                value={mapId}
                onChange={(e) => handleMapChange(e.target.value as TerrainMapId)}
                className="cursor-pointer bg-transparent text-xs font-medium text-slate-100 outline-none"
                title="Chọn Map Địa Hình"
              >
                {TERRAIN_MAP_LIST.map((m) => (
                  <option key={m.id} value={m.id} className="bg-slate-900 text-slate-100">
                    {m.name}
                  </option>
                ))}
              </select>
            </div>

            {mode === 'auto' && (
              <button
                type="button"
                onClick={toggleRun}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                  running
                    ? 'bg-amber-500/85 text-slate-950 hover:bg-amber-400'
                    : 'bg-emerald-500/85 text-slate-950 hover:bg-emerald-400'
                }`}
              >
                {running ? (
                  <>
                    <Pause className="h-3 w-3" />
                    <span>Dừng</span>
                  </>
                ) : (
                  <>
                    <Play className="h-3 w-3" />
                    <span>{telemetry.state === 'COMPLETED' ? 'Chạy lại' : 'Chạy'}</span>
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={handleResetBot}
              className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2 py-1 text-xs text-slate-200 hover:bg-white/15 whitespace-nowrap"
              title="Đặt lại vị trí JetBot"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Bot</span>
            </button>

            <button
              type="button"
              onClick={handleResetAll}
              className="rounded-lg border border-white/15 bg-white/5 px-2 py-1 text-xs text-slate-200 hover:bg-white/15 whitespace-nowrap"
              title="Đặt lại map, tag và vật cản"
            >
              Sàn
            </button>

            <button
              type="button"
              onClick={handleShareLink}
              className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2 py-1 text-xs text-slate-200 hover:bg-white/15 whitespace-nowrap"
              title="Sao chép link chia sẻ"
            >
              {copiedLink ? (
                <>
                  <Check className="h-3 w-3 text-emerald-400" />
                  <span>Đã chép</span>
                </>
              ) : (
                <>
                  <Link2 className="h-3 w-3" />
                  <span>Chia sẻ</span>
                </>
              )}
            </button>
          </div>

          {/* Row 2: Clean live status strip */}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 px-1 font-mono text-[11px] tabular-nums text-slate-200/95 drop-shadow">
            {mode === 'gesture' ? (
              <span className={`font-semibold ${gestureColor(gestureCmd.action)}`}>
                Cử chỉ: {gestureCmd.label}
              </span>
            ) : mode === 'manual' ? (
              <span className="font-semibold text-amber-300">Phím / Joystick</span>
            ) : (
              <span>{STATE_LABEL[telemetry.state]}</span>
            )}

            <span className="text-slate-500">·</span>
            <span>
              ID {telemetry.targetTagId} ({telemetry.reachedWaypoints.length}/4)
            </span>
            <span className="text-slate-500">·</span>
            <span>
              z: {telemetry.zEstM !== null ? `${telemetry.zEstM.toFixed(2)}m` : '—'}
            </span>
            <span className="text-slate-500">·</span>
            <span
              className={
                telemetry.lidarMinM <= 0.5 ? 'font-semibold text-red-400' : ''
              }
            >
              LIDAR {telemetry.lidarMinM.toFixed(2)}m
            </span>
            <span className="text-slate-500">·</span>
            <span>{telemetry.runTimeS.toFixed(1)}s</span>
            {runHistory.length > 0 && (
              <>
                <span className="text-slate-500">·</span>
                <span className="text-emerald-300">
                  {runHistory[0].status} ({runHistory[0].durationS}s, Δz{' '}
                  {runHistory[0].maxZErrorM}m)
                </span>
              </>
            )}
          </div>

          {/* Row 3: Camera presets + concise map hint */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="pointer-events-auto flex w-fit items-center gap-1 rounded-lg border border-white/10 bg-slate-950/55 p-0.5">
              {(
                [
                  ['overview', 'Toàn cảnh'],
                  ['closeup', 'Cận JetBot'],
                  ['top', 'Từ trên'],
                  ['chase', 'Theo bot'],
                ] as const
              ).map(([preset, label]) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => handlePreset(preset)}
                  className={`rounded-md px-2 py-0.5 text-[11px] transition-colors whitespace-nowrap ${
                    camPreset === preset
                      ? 'bg-white/20 font-medium text-white'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <span className="font-mono text-[10px] text-slate-300/80 drop-shadow">
              {activeMap.hint}
            </span>
          </div>
        </div>
      )}

      {/* Bottom-left live 3D CSI Camera preview + Single-Hand Webcam Panel + Manual Virtual Joystick */}
      <div className="pointer-events-none absolute bottom-3 left-3 z-20 flex flex-wrap items-end gap-2.5">
        {uiVisible && csiOpen && (
          <div className="pointer-events-auto overflow-hidden rounded-xl border border-white/15 bg-slate-950/75 shadow-lg">
            <div className="flex items-center justify-between border-b border-white/10 px-2.5 py-1 font-mono text-[10px] text-slate-300">
              <span>Camera CSI 640×480</span>
              <span>
                {telemetry.detectedIds.length > 0
                  ? `ID: ${telemetry.detectedIds.join(',')}`
                  : 'Không thấy tag'}
              </span>
            </div>
            <canvas
              ref={previewCanvasRef}
              width={220}
              height={165}
              className="block bg-slate-900"
            />
          </div>
        )}

        {mode === 'gesture' && (
          <HandGesturePanel
            visible={uiVisible}
            onCommand={handleGestureCommand}
          />
        )}

        {uiVisible && mode === 'manual' && (
          <VirtualJoystick onMove={handleJoystick} />
        )}
      </div>

      {uiVisible && editorOpen && (
        <div className="pointer-events-none absolute top-14 right-3 bottom-3 z-20 w-[min(430px,92vw)]">
          <CodeEditorPanel
            code={code}
            onChange={setCode}
            onRunCode={handleRunEditedCode}
            onResetCode={handleResetCode}
            onClose={() => setEditorOpen(false)}
            compileError={compileError ?? telemetry.runtimeError}
            statusNote={telemetry.statusNote}
          />
        </div>
      )}
    </div>
  );
}
