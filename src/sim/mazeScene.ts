import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  BOT_CONFIG,
  CAMERA_CONFIG,
  LIDAR_CONFIG,
  TagId,
} from './apriltagConfig';
import { CompiledUserProgram, UserBotApi, UserRunContext } from './codeRunner';
import {
  advanceBotOnTerrain,
  BotPose,
  NavState,
  RunLogEntry,
  WaypointCheckResult,
} from './jetbotController';
import {
  createAprilTagStation,
  createJetBotModel,
  createLabRoom,
  createObstacleModel,
  JetBotParts,
  ObstacleItem,
  TagStation,
} from './models';
import {
  buildTerrainGroup,
  getSlopeGradient,
  TERRAIN_MAPS,
  TerrainMapDef,
  TerrainMapId,
} from './terrainMaps';
import {
  CameraSenseResult,
  DetectedTag,
  LidarSenseResult,
  senseVirtualCamera,
  senseVirtualLidar,
} from './virtualSensors';

export type ControlMode = 'auto' | 'manual' | 'gesture';
export type CameraPreset = 'overview' | 'closeup' | 'top' | 'chase';

export interface SimTelemetry {
  mode: ControlMode;
  mapId: TerrainMapId;
  stalledBySlope: boolean;
  drifting: boolean;
  slopePct: number;
  terrainHint: string;
  state: NavState;
  targetTagId: TagId;
  waypointIndex: number;
  runTimeS: number;
  statusNote: string;
  zRealM: number | null;
  zEstM: number | null;
  zErrorM: number | null;
  xNorm: number | null;
  lidarMinM: number;
  pathState: 'CLEAR' | 'BLOCKED';
  detectedIds: TagId[];
  rescanCount: number;
  obstacleStopCount: number;
  crossedRedLine: boolean;
  reachedWaypoints: WaypointCheckResult[];
  runtimeError: string | null;
}

export interface MazeSceneCallbacks {
  onTelemetry: (t: SimTelemetry) => void;
  onRunCompleted: (entry: RunLogEntry) => void;
  onContextLost: (lost: boolean) => void;
}

export interface MazeSceneHandle {
  setRunning: (running: boolean) => void;
  setMode: (mode: ControlMode) => void;
  setMap: (mapId: TerrainMapId) => void;
  setManualInput: (linear: number, angular: number) => void;
  setUserProgram: (program: CompiledUserProgram | null) => void;
  restartWithProgram: (program: CompiledUserProgram) => void;
  resetAll: () => void;
  resetBotOnly: () => void;
  setCameraPreset: (preset: CameraPreset) => void;
  setPreviewCanvas: (canvas: HTMLCanvasElement | null) => void;
  dispose: () => void;
}

function detectSoftwareWebGL(): boolean {
  const probeCanvas = document.createElement('canvas');
  const gl = probeCanvas.getContext('webgl2');
  if (!gl) return true;
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
  const gpu = String(gl.getParameter(param));
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
}

// Module-scope reusable scratch objects (zero GC in loop)
const _pointerNdc = new THREE.Vector2();
const _raycaster = new THREE.Raycaster();
const _dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const _planeHit = new THREE.Vector3();
const _dragOffset = new THREE.Vector3();
const _camGoalPos = new THREE.Vector3();
const _camGoalTarget = new THREE.Vector3();
const _tmpVec = new THREE.Vector3();
const _csiQuat = new THREE.Quaternion();
const _yAxis = new THREE.Vector3(0, 1, 0);

function disposeObjectSubtree(obj: THREE.Object3D) {
  obj.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      const m = child as THREE.Mesh;
      m.geometry.dispose();
      if (Array.isArray(m.material)) {
        m.material.forEach((mat) => mat.dispose());
      } else {
        m.material.dispose();
      }
    }
  });
}

export function initMazeScene(
  container: HTMLElement,
  initialProgram: CompiledUserProgram | null,
  callbacks: MazeSceneCallbacks,
): MazeSceneHandle {
  const isSoftwareGl = detectSoftwareWebGL();

  const renderer = new THREE.WebGLRenderer({
    antialias: !isSoftwareGl,
    powerPreference: 'high-performance',
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  renderer.setPixelRatio(
    isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2),
  );
  renderer.shadowMap.enabled = !isSoftwareGl;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setSize(container.clientWidth, container.clientHeight);
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0b1120);
  scene.fog = new THREE.Fog(0x0b1120, 5.2, 14.5);

  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  scene.environment = pmremGenerator.fromScene(
    new RoomEnvironment(),
    0.04,
  ).texture;
  pmremGenerator.dispose();

  const camera = new THREE.PerspectiveCamera(
    45,
    Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
    0.05,
    40,
  );
  camera.position.set(1.45, 1.55, 1.55);

  // Real onboard 640x480 CSI perspective camera matching virtualSensors intrinsics
  const csiCam = new THREE.PerspectiveCamera(
    CAMERA_CONFIG.vfovDeg,
    CAMERA_CONFIG.width / CAMERA_CONFIG.height,
    0.03,
    6.5,
  );

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = !isSoftwareGl;
  controls.dampingFactor = 0.08;
  controls.maxPolarAngle = Math.PI * 0.48;
  controls.minDistance = 0.22;
  controls.maxDistance = 6.5;
  controls.target.set(0, 0.08, 0);
  controls.update();

  // Balanced 3-point studio lighting (warm key + cool fill + rim) for crisp close-up PBR materials
  const hemiLight = new THREE.HemisphereLight(0xe2e8f0, 0x1e293b, 0.85);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(0xfff7ed, 2.08);
  keyLight.position.set(2.6, 3.8, 2.4);
  keyLight.castShadow = !isSoftwareGl;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.near = 0.5;
  keyLight.shadow.camera.far = 12;
  const d = 2.1;
  keyLight.shadow.camera.left = -d;
  keyLight.shadow.camera.right = d;
  keyLight.shadow.camera.top = d;
  keyLight.shadow.camera.bottom = -d;
  keyLight.shadow.bias = -0.0005;
  keyLight.shadow.normalBias = 0.02;
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.88);
  rimLight.position.set(-2.5, 2.2, -2.6);
  scene.add(rimLight);

  const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();
  const { shadowTex } = createLabRoom(scene);

  // Ultra-detailed PBR 3D JetBot
  const botParts: JetBotParts = createJetBotModel(shadowTex, isSoftwareGl);
  scene.add(botParts.root);

  // 4 AprilTag stations (tag36h11, 0.15 m)
  const stations: TagStation[] = ([0, 1, 2, 3] as TagId[]).map((id) => {
    const st = createAprilTagStation(id, maxAnisotropy, shadowTex);
    scene.add(st.group);
    return st;
  });

  // Dynamic terrain state
  let currentMap: TerrainMapDef = TERRAIN_MAPS['basic-maze'];
  let mapMotionTimeS = 0;
  let activeTerrainGroup: THREE.Group | null = null;
  let activeTerrainDisposables: Array<{ dispose: () => void }> = [];
  let wallMeshes: THREE.Mesh[] = [];
  let obstacles: ObstacleItem[] = [];
  let occluders: THREE.Object3D[] = [];
  let dragTargets: THREE.Object3D[] = [];

  // Thin clean LIDAR visualization rays
  const lidarLineCount = LIDAR_CONFIG.fanAnglesDeg.length;
  const lidarPositions = new Float32Array(lidarLineCount * 2 * 3);
  const lidarLineGeo = new THREE.BufferGeometry();
  lidarLineGeo.setAttribute(
    'position',
    new THREE.BufferAttribute(lidarPositions, 3),
  );
  const lidarLineMat = new THREE.LineBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.45,
  });
  const lidarLines = new THREE.LineSegments(lidarLineGeo, lidarLineMat);
  lidarLines.frustumCulled = false;
  scene.add(lidarLines);

  // Simulation mutable state
  let userProgram: CompiledUserProgram | null = initialProgram;
  let mode: ControlMode = 'auto';
  let isRunning = false;
  let runCounter = 0;
  let previewCanvas: HTMLCanvasElement | null = null;
  let camTransitionActive = false;

  let manualLinear = 0;
  let manualAngular = 0;
  let lastStalled = false;
  let lastDrifting = false;
  let lastSlopePct = 0;
  let targetPitchRad = 0;
  let targetRollRad = 0;

  const botPose: BotPose = { ...currentMap.botStart };

  // State machine tracking variables exposed to editable user code via UserRunContext
  let navState: NavState = 'IDLE';
  let waypointIndex = 0;
  let runTimeS = 0;
  let reachedWaypoints: WaypointCheckResult[] = [];
  let rescanCount = 0;
  let obstacleStopCount = 0;
  let crossedRedLine = false;
  let confirmTagFrames = 0;
  let lostTagTimerS = 0;
  let statusNote = 'Sẵn sàng';
  let runtimeError: string | null = null;
  let completedJustNow = false;
  let prevNavState: NavState = 'IDLE';
  let lastOledUpdateMs = 0;

  const syncBotTransform = (instantTilt = false) => {
    const y = currentMap.heightAt(botPose.x, botPose.z);
    botParts.root.position.set(botPose.x, y, botPose.z);
    botParts.root.rotation.y = botPose.yaw;

    const { dhdx, dhdz } = getSlopeGradient(currentMap, botPose.x, botPose.z);
    const fwdX = -Math.sin(botPose.yaw);
    const fwdZ = -Math.cos(botPose.yaw);
    const rightX = Math.cos(botPose.yaw);
    const rightZ = -Math.sin(botPose.yaw);
    targetPitchRad = Math.atan(dhdx * fwdX + dhdz * fwdZ);
    targetRollRad = Math.atan(dhdx * rightX + dhdz * rightZ);
    lastSlopePct = Math.round(Math.abs(dhdx * fwdX + dhdz * fwdZ) * 100);

    if (instantTilt) {
      botParts.tiltGroup.rotation.x = targetPitchRad;
      botParts.tiltGroup.rotation.z = targetRollRad;
    }
  };

  const resetEntitiesToCurrentMap = () => {
    mapMotionTimeS = 0;
    Object.assign(botPose, currentMap.botStart);
    syncBotTransform(true);

    for (const st of stations) {
      const p = currentMap.tags[st.id];
      const ty = currentMap.heightAt(p.x, p.z);
      st.group.position.set(p.x, ty, p.z);
      st.group.rotation.y = p.yaw;
    }

    currentMap.obstacles.forEach((cfg, idx) => {
      const obs = obstacles[idx];
      if (!obs) return;
      const oy = currentMap.heightAt(cfg.x, cfg.z);
      obs.group.position.set(cfg.x, oy, cfg.z);
    });
  };

  const loadMap = (mapId: TerrainMapId, snapCamera = true) => {
    currentMap = TERRAIN_MAPS[mapId];

    // Dispose old terrain group cleanly
    if (activeTerrainGroup) {
      scene.remove(activeTerrainGroup);
      activeTerrainGroup = null;
    }
    for (const dItem of activeTerrainDisposables) {
      dItem.dispose();
    }
    activeTerrainDisposables = [];

    // Dispose old obstacles
    for (const obs of obstacles) {
      scene.remove(obs.group);
      disposeObjectSubtree(obs.group);
    }
    obstacles = [];

    // Build new terrain
    const built = buildTerrainGroup(currentMap, maxAnisotropy);
    activeTerrainGroup = built.group;
    activeTerrainDisposables = built.disposables;
    wallMeshes = built.wallMeshes;
    scene.add(activeTerrainGroup);

    // Build map obstacles flush at terrain elevation
    obstacles = currentMap.obstacles.map((cfg) => {
      const obs = createObstacleModel(cfg, shadowTex);
      const oy = currentMap.heightAt(cfg.x, cfg.z);
      obs.group.position.set(cfg.x, oy, cfg.z);
      scene.add(obs.group);
      return obs;
    });

    occluders = [...obstacles.map((o) => o.solidMesh), ...wallMeshes];
    dragTargets = [
      ...stations.map((s) => s.hitProxy),
      ...obstacles.map((o) => o.hitProxy),
    ];

    resetEntitiesToCurrentMap();
    lastStalled = false;
    lastDrifting = false;

    if (snapCamera) {
      const dist = Math.max(currentMap.sizeX, currentMap.sizeZ) * 0.72;
      _camGoalPos.set(dist * 0.85, dist * 0.82, dist * 1.05);
      _camGoalTarget.set(0, 0.08, 0);
      camTransitionActive = true;
    }
  };

  loadMap('basic-maze', false);

  if (!isSoftwareGl) {
    renderer.compile(scene, camera);
  }

  const resetControllerVars = () => {
    navState = 'IDLE';
    waypointIndex = 0;
    runTimeS = 0;
    reachedWaypoints = [];
    rescanCount = 0;
    obstacleStopCount = 0;
    crossedRedLine = false;
    confirmTagFrames = 0;
    lostTagTimerS = 0;
    runtimeError = null;
    completedJustNow = false;
    prevNavState = 'IDLE';
    lastStalled = false;
    lastDrifting = false;
    statusNote =
      mode === 'manual'
        ? 'Phím / Joystick'
        : mode === 'gesture'
          ? 'Cử chỉ tay: Dừng lại'
          : 'Sẵn sàng';
  };

  const updateOled = (line2: string) => {
    const ctx = botParts.oledCanvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#020617';
    ctx.fillRect(0, 0, 128, 64);
    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 15px monospace';
    ctx.fillText(
      mode === 'auto' ? 'JETBOT AUTO' : mode === 'gesture' ? 'HAND CTRL' : 'MANUAL',
      6,
      20,
    );
    ctx.fillStyle = lastDrifting ? '#fbbf24' : '#f1f5f9';
    ctx.font = '13px monospace';
    ctx.fillText(line2.slice(0, 14), 6, 48);
    botParts.oledTexture.needsUpdate = true;
  };

  // Drag & drop state
  let activeDrag: {
    kind: 'tag' | 'obstacle';
    group: THREE.Group;
  } | null = null;

  const updatePointerNdc = (ev: PointerEvent) => {
    const rect = renderer.domElement.getBoundingClientRect();
    _pointerNdc.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
    _pointerNdc.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
  };

  let lastHoverCheck = 0;
  const onPointerDown = (ev: PointerEvent) => {
    if (ev.button !== 0) return;
    updatePointerNdc(ev);
    _raycaster.setFromCamera(_pointerNdc, camera);
    const hits = _raycaster.intersectObjects(dragTargets, false);
    if (hits.length === 0) return;

    const { dragKind, tagId, obstacleId } = hits[0].object.userData as {
      dragKind: 'tag' | 'obstacle';
      tagId?: TagId;
      obstacleId?: string;
    };

    let targetGroup: THREE.Group | undefined;
    if (dragKind === 'tag' && tagId !== undefined) {
      targetGroup = stations.find((s) => s.id === tagId)?.group;
    } else if (dragKind === 'obstacle' && obstacleId) {
      targetGroup = obstacles.find((o) => o.id === obstacleId)?.group;
    }

    if (!targetGroup) return;
    _dragPlane.constant = -targetGroup.position.y;
    if (_raycaster.ray.intersectPlane(_dragPlane, _planeHit)) {
      _dragOffset.copy(targetGroup.position).sub(_planeHit);
      activeDrag = { kind: dragKind, group: targetGroup };
      controls.enabled = false;
      camTransitionActive = false;
      renderer.domElement.style.cursor = 'grabbing';
      renderer.domElement.setPointerCapture(ev.pointerId);
    }
  };

  const onPointerMove = (ev: PointerEvent) => {
    if (activeDrag) {
      updatePointerNdc(ev);
      _raycaster.setFromCamera(_pointerNdc, camera);
      if (_raycaster.ray.intersectPlane(_dragPlane, _planeHit)) {
        const limitX = currentMap.redHalfX - 0.11;
        const limitZ = currentMap.redHalfZ - 0.11;
        let nx = Math.max(-limitX, Math.min(limitX, _planeHit.x + _dragOffset.x));
        let nz = Math.max(-limitZ, Math.min(limitZ, _planeHit.z + _dragOffset.z));

        const dx = nx - botPose.x;
        const dz = nz - botPose.z;
        const distBot = Math.hypot(dx, dz);
        const minClear = BOT_CONFIG.radiusM + 0.14;
        if (distBot < minClear && distBot > 1e-4) {
          nx = Math.max(-limitX, Math.min(limitX, botPose.x + (dx / distBot) * minClear));
          nz = Math.max(-limitZ, Math.min(limitZ, botPose.z + (dz / distBot) * minClear));
        }

        const ny = currentMap.heightAt(nx, nz);
        activeDrag.group.position.set(nx, ny, nz);

        if (activeDrag.kind === 'tag' && Math.hypot(nx, nz) > 0.18) {
          activeDrag.group.rotation.y = Math.atan2(-nx, -nz);
        }
      }
      return;
    }

    const now = performance.now();
    if (now - lastHoverCheck < 45) return;
    lastHoverCheck = now;

    updatePointerNdc(ev);
    _raycaster.setFromCamera(_pointerNdc, camera);
    const hits = _raycaster.intersectObjects(dragTargets, false);
    renderer.domElement.style.cursor = hits.length > 0 ? 'grab' : 'default';
  };

  const onPointerUp = (ev: PointerEvent) => {
    if (!activeDrag) return;
    activeDrag = null;
    controls.enabled = true;
    renderer.domElement.style.cursor = 'grab';
    if (renderer.domElement.hasPointerCapture(ev.pointerId)) {
      renderer.domElement.releasePointerCapture(ev.pointerId);
    }
  };

  renderer.domElement.addEventListener('pointerdown', onPointerDown);
  renderer.domElement.addEventListener('pointermove', onPointerMove);
  renderer.domElement.addEventListener('pointerup', onPointerUp);
  renderer.domElement.addEventListener('pointercancel', onPointerUp);

  const onControlsStart = () => {
    camTransitionActive = false;
  };
  controls.addEventListener('start', onControlsStart);

  const onContextLost = (ev: Event) => {
    ev.preventDefault();
    callbacks.onContextLost(true);
  };
  const onContextRestored = () => {
    callbacks.onContextLost(false);
  };
  renderer.domElement.addEventListener('webglcontextlost', onContextLost);
  renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

  const onResize = () => {
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  };
  const resizeObserver = new ResizeObserver(onResize);
  resizeObserver.observe(container);

  // Render live 3D CSI camera feed into previewCanvas + draw AprilTag AR overlay
  const renderLiveCsiPreview = (
    camSense: CameraSenseResult,
    targetTagId: TagId,
  ) => {
    if (!previewCanvas) return;
    const ctx = previewCanvas.getContext('2d');
    if (!ctx) return;

    const dpr = renderer.getPixelRatio();
    const pvCssW = Math.min(240, Math.max(64, container.clientWidth));
    const pvCssH = Math.min(180, Math.max(48, container.clientHeight));
    const pvBufW = Math.round(pvCssW * dpr);
    const pvBufH = Math.round(pvCssH * dpr);

    // 1. Render real 3D robot POV in bottom-left scissor viewport
    botParts.root.visible = false;
    lidarLines.visible = false;
    botParts.cameraNode.getWorldQuaternion(_csiQuat);
    csiCam.position.copy(camSense.camPos);
    csiCam.quaternion.copy(_csiQuat);

    renderer.setScissorTest(true);
    renderer.setScissor(0, 0, pvCssW, pvCssH);
    renderer.setViewport(0, 0, pvCssW, pvCssH);
    renderer.clear();
    renderer.render(scene, csiCam);
    renderer.setScissorTest(false);
    botParts.root.visible = true;
    lidarLines.visible = true;

    const cw = previewCanvas.width;
    const ch = previewCanvas.height;
    ctx.drawImage(
      renderer.domElement,
      0,
      renderer.domElement.height - pvBufH,
      pvBufW,
      pvBufH,
      0,
      0,
      cw,
      ch,
    );

    // 2. Overlay center_margin guides & detected AprilTag boxes
    const sx = cw / CAMERA_CONFIG.width;
    const sy = ch / CAMERA_CONFIG.height;
    const margin = userProgram ? userProgram.getCenterMargin(targetTagId) : 0.10;
    const marginPx = margin * (cw * 0.5);

    ctx.strokeStyle = 'rgba(248, 250, 252, 0.35)';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(cw / 2 - marginPx, 0);
    ctx.lineTo(cw / 2 - marginPx, ch);
    ctx.moveTo(cw / 2 + marginPx, 0);
    ctx.lineTo(cw / 2 + marginPx, ch);
    ctx.stroke();
    ctx.setLineDash([]);

    for (const det of camSense.detectedTags) {
      const isTarget = det.id === targetTagId;
      ctx.strokeStyle = isTarget ? '#22c55e' : '#38bdf8';
      ctx.lineWidth = isTarget ? 2.2 : 1.3;
      ctx.beginPath();
      det.cornersPx.forEach(([u, v], idx) => {
        const px = u * sx;
        const py = v * sy;
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.closePath();
      ctx.stroke();

      ctx.fillStyle = isTarget ? 'rgba(21, 128, 61, 0.85)' : 'rgba(3, 105, 161, 0.82)';
      const lx = Math.max(2, Math.min(cw - 74, det.uCenter * sx - 36));
      const ly = Math.max(16, det.vCenter * sy - 18);
      ctx.fillRect(lx, ly, 72, 14);
      ctx.fillStyle = '#ffffff';
      ctx.font = '600 9px ui-monospace, monospace';
      ctx.fillText(`ID${det.id} ${det.zEstM.toFixed(2)}m`, lx + 4, ly + 10);
    }

    ctx.fillStyle =
      camSense.pathState === 'BLOCKED'
        ? 'rgba(220, 38, 38, 0.86)'
        : 'rgba(15, 23, 42, 0.72)';
    ctx.fillRect(6, 6, 76, 16);
    ctx.fillStyle = '#f8fafc';
    ctx.font = '600 9px ui-monospace, monospace';
    ctx.fillText(
      camSense.pathState === 'BLOCKED' ? 'VẬT CẢN' : 'ĐƯỜNG TRỐNG',
      11,
      17,
    );
  };

  // Animation loop
  const clock = new THREE.Clock();
  let frameId = 0;
  let lastTelemetryPush = 0;
  let disposed = false;

  function afterDraw(cb: () => void) {
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        frameId = window.setTimeout(cb, 80);
      }
    };
    frameId = window.setTimeout(poll, 5);
  }

  function tick() {
    if (disposed) return;
    const rawDelta = clock.getDelta();
    const dt = Math.min(rawDelta, 0.05);
    const elapsedS = clock.elapsedTime;

    // Spin RPLIDAR turret & cooling fan blades smoothly
    botParts.lidarTurret.rotation.y += 11.5 * dt;
    botParts.fanBlades.rotation.y += 22.0 * dt;

    // Animate moving obstacles smoothly (if any exist on active map)
    mapMotionTimeS += dt;
    for (let i = 0; i < currentMap.obstacles.length; i++) {
      const cfg = currentMap.obstacles[i];
      const obs = obstacles[i];
      if (!cfg.motion || !obs || activeDrag?.group === obs.group) continue;
      const offset =
        Math.sin(mapMotionTimeS * cfg.motion.speed + cfg.motion.phase) *
        cfg.motion.amplitude;
      if (cfg.motion.axis === 'x') {
        obs.group.position.x = cfg.x + offset;
      } else {
        obs.group.position.z = cfg.z + offset;
      }
      obs.group.updateMatrixWorld(true);
    }

    // 1. Sense real 3D camera FOV/occlusion + RPLIDAR rays
    const camSense: CameraSenseResult = senseVirtualCamera(
      botParts.cameraNode,
      stations,
      occluders,
      elapsedS,
    );
    const lidarSense: LidarSenseResult = senseVirtualLidar(
      botParts.lidarNode,
      obstacles,
      wallMeshes,
      elapsedS,
    );

    const sequence = userProgram?.sequence ?? ([0, 1, 2, 3] as TagId[]);
    const activeTargetId =
      sequence[Math.min(waypointIndex, sequence.length - 1)] ?? 0;
    const detectedTarget: DetectedTag | null =
      camSense.detectedTags.find((t) => t.id === activeTargetId) ?? null;

    let linearCmd = 0;
    let angularCmd = 0;
    completedJustNow = false;

    if (mode === 'manual' || mode === 'gesture') {
      // Manual & gesture modes always prioritize user commands; obstacles only collide physically.
      linearCmd = manualLinear;
      angularCmd = manualAngular;
      if (linearCmd !== 0 || angularCmd !== 0) {
        const res = advanceBotOnTerrain(
          botPose,
          linearCmd,
          angularCmd,
          dt,
          obstacles,
          currentMap,
          false,
        );
        lastStalled = res.stalledBySlope;
        lastDrifting = res.drifting;
        syncBotTransform(false);

        const vL = (linearCmd - angularCmd) * BOT_CONFIG.wheelScaleMps;
        const vR = (linearCmd + angularCmd) * BOT_CONFIG.wheelScaleMps;
        botParts.leftWheel.rotation.x -= (vL / 0.0335) * dt;
        botParts.rightWheel.rotation.x -= (vR / 0.0335) * dt;
      } else {
        lastStalled = false;
        lastDrifting = false;
      }

      const lidarLimit = userProgram ? userProgram.getLidarStopM() : 0.50;
      const nearObsSuffix =
        lidarSense.minDistanceM <= lidarLimit
          ? ` · gần vật ${lidarSense.minDistanceM.toFixed(2)}m`
          : '';
      if (lastDrifting) {
        statusNote = `Đang trượt nhẹ khi vào cua${nearObsSuffix}`;
      } else if (mode === 'gesture') {
        statusNote =
          Math.abs(manualLinear) > 0.005 || Math.abs(manualAngular) > 0.005
            ? `Cử chỉ tay: v=${manualLinear.toFixed(2)} ω=${manualAngular.toFixed(2)}${nearObsSuffix}`
            : `Cử chỉ tay: Dừng lại${nearObsSuffix}`;
      } else {
        statusNote =
          Math.abs(manualLinear) > 0.005 || Math.abs(manualAngular) > 0.005
            ? `Phím: v=${manualLinear.toFixed(2)} ω=${manualAngular.toFixed(2)}${nearObsSuffix}`
            : `Phím / Joystick${nearObsSuffix}`;
      }
    } else if (isRunning && navState !== 'COMPLETED' && navState !== 'IDLE') {
      runTimeS += dt;
      if (userProgram) {
        const botApi: UserBotApi = {
          setMotor: (lin: number, ang: number) => {
            linearCmd = Math.max(-0.6, Math.min(0.6, Number(lin) || 0));
            angularCmd = Math.max(-0.4, Math.min(0.4, Number(ang) || 0));
          },
        };
        const ctx: UserRunContext = {
          waypointIndex,
          state: navState,
          lidarMinM: lidarSense.minDistanceM,
          pathState: camSense.pathState,
          detectedTags: camSense.detectedTags,
          findTag: (id: number) =>
            camSense.detectedTags.find((t) => t.id === id) ?? null,
          setState: (s: NavState) => {
            navState = s;
          },
          confirmTag: () => {
            confirmTagFrames++;
            if (confirmTagFrames >= 2) {
              confirmTagFrames = 0;
              lostTagTimerS = 0;
              return true;
            }
            return false;
          },
          tagLostTooLong: () => {
            lostTagTimerS += dt;
            if (lostTagTimerS >= 0.25) {
              lostTagTimerS = 0;
              return true;
            }
            return false;
          },
          resetLostTimer: () => {
            lostTagTimerS = 0;
          },
          countRescan: () => {
            rescanCount++;
          },
          markReached: (id: TagId, desiredZ: number, det: DetectedTag) => {
            reachedWaypoints.push({
              id,
              desiredZ,
              actualZ: det.zRealM,
              estZ: det.zEstM,
              errorZ: det.zErrorM,
              timeS: runTimeS,
            });
          },
          nextWaypoint: () => {
            waypointIndex = Math.min(sequence.length - 1, waypointIndex + 1);
            confirmTagFrames = 0;
            lostTagTimerS = 0;
          },
          complete: () => {
            navState = 'COMPLETED';
            completedJustNow = true;
          },
        };

        try {
          const msg = userProgram.runMaze(botApi, ctx);
          runtimeError = null;
          if (typeof msg === 'string' && msg.length > 0) {
            statusNote = msg;
          }
          if (navState === 'OBSTACLE_HOLD' && prevNavState !== 'OBSTACLE_HOLD') {
            obstacleStopCount++;
          }
          prevNavState = navState;
        } catch (err) {
          linearCmd = 0;
          angularCmd = 0;
          isRunning = false;
          runtimeError = err instanceof Error ? err.message : String(err);
          statusNote = 'Lỗi chạy code người dùng';
        }
      } else {
        isRunning = false;
        statusNote = 'Code có lỗi cú pháp';
      }

      if (linearCmd !== 0 || angularCmd !== 0) {
        const res = advanceBotOnTerrain(
          botPose,
          linearCmd,
          angularCmd,
          dt,
          obstacles,
          currentMap,
          true,
        );
        lastStalled = res.stalledBySlope;
        lastDrifting = res.drifting;
        syncBotTransform(false);

        const vL = (linearCmd - angularCmd) * BOT_CONFIG.wheelScaleMps;
        const vR = (linearCmd + angularCmd) * BOT_CONFIG.wheelScaleMps;
        botParts.leftWheel.rotation.x -= (vL / 0.0335) * dt;
        botParts.rightWheel.rotation.x -= (vR / 0.0335) * dt;
      }

      if (
        Math.abs(botPose.x) + BOT_CONFIG.radiusM > currentMap.redHalfX ||
        Math.abs(botPose.z) + BOT_CONFIG.radiusM > currentMap.redHalfZ
      ) {
        crossedRedLine = true;
      }

      if (completedJustNow) {
        isRunning = false;
        runCounter++;
        const maxZErr = reachedWaypoints.reduce(
          (acc, w) => Math.max(acc, w.errorZ),
          0,
        );
        callbacks.onRunCompleted({
          runNumber: runCounter,
          durationS: Number(runTimeS.toFixed(1)),
          maxZErrorM: Number(maxZErr.toFixed(3)),
          obstacleStops: obstacleStopCount,
          rescanCount,
          status:
            maxZErr <= 0.10 && !crossedRedLine && reachedWaypoints.length >= sequence.length
              ? 'PASS'
              : 'WARN',
        });
      }
    }

    // Smoothly damp chassis pitch & roll to follow terrain surface normal
    botParts.tiltGroup.rotation.x = THREE.MathUtils.damp(
      botParts.tiltGroup.rotation.x,
      targetPitchRad,
      10,
      dt,
    );
    botParts.tiltGroup.rotation.z = THREE.MathUtils.damp(
      botParts.tiltGroup.rotation.z,
      targetRollRad,
      10,
      dt,
    );

    // Target highlight ring & static LED
    const currentTargetId =
      sequence[Math.min(waypointIndex, sequence.length - 1)] ?? 0;
    for (const st of stations) {
      st.highlightRing.visible =
        mode === 'auto' && st.id === currentTargetId && navState !== 'COMPLETED';
    }
    if (navState === 'OBSTACLE_HOLD' || lastStalled) {
      botParts.statusLedMat.color.setHex(0xef4444);
      botParts.statusLedMat.emissive.setHex(0xdc2626);
    } else if (
      lastDrifting ||
      ((mode === 'manual' || mode === 'gesture') && lidarSense.obstacleStop)
    ) {
      botParts.statusLedMat.color.setHex(0xf59e0b);
      botParts.statusLedMat.emissive.setHex(0xd97706);
    } else if (navState === 'COMPLETED') {
      botParts.statusLedMat.color.setHex(0x38bdf8);
      botParts.statusLedMat.emissive.setHex(0x0284c7);
    } else {
      botParts.statusLedMat.color.setHex(0x22c55e);
      botParts.statusLedMat.emissive.setHex(0x16a34a);
    }

    // Update thin LIDAR rays aligned with current terrain elevation
    const lidarY = botParts.root.position.y + 0.155;
    const stopLimit = userProgram ? userProgram.getLidarStopM() : 0.50;
    lidarLineMat.color.setHex(lidarSense.minDistanceM <= stopLimit ? 0xef4444 : 0x38bdf8);
    const posAttr = lidarLineGeo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < lidarSense.rays.length; i++) {
      const r = lidarSense.rays[i];
      posAttr.setXYZ(i * 2, r.startX, lidarY, r.startZ);
      posAttr.setXYZ(i * 2 + 1, r.endX, lidarY, r.endZ);
    }
    posAttr.needsUpdate = true;

    // Smooth camera preset damping
    if (camTransitionActive) {
      camera.position.x = THREE.MathUtils.damp(camera.position.x, _camGoalPos.x, 6, dt);
      camera.position.y = THREE.MathUtils.damp(camera.position.y, _camGoalPos.y, 6, dt);
      camera.position.z = THREE.MathUtils.damp(camera.position.z, _camGoalPos.z, 6, dt);
      controls.target.x = THREE.MathUtils.damp(controls.target.x, _camGoalTarget.x, 6, dt);
      controls.target.y = THREE.MathUtils.damp(controls.target.y, _camGoalTarget.y, 6, dt);
      controls.target.z = THREE.MathUtils.damp(controls.target.z, _camGoalTarget.z, 6, dt);
      if (
        camera.position.distanceTo(_camGoalPos) < 0.01 &&
        controls.target.distanceTo(_camGoalTarget) < 0.01
      ) {
        camTransitionActive = false;
      }
    }

    controls.update();

    // Render live CSI preview FIRST (bottom-left scissor), then main full viewport
    renderLiveCsiPreview(camSense, currentTargetId);
    renderer.setViewport(0, 0, container.clientWidth, container.clientHeight);
    renderer.render(scene, camera);

    const nowMs = performance.now();
    if (nowMs - lastOledUpdateMs >= 250) {
      lastOledUpdateMs = nowMs;
      const zTxt = lastStalled
        ? 'STALL! +S'
        : lastDrifting
          ? 'DRIFT!'
          : detectedTarget
            ? `z:${detectedTarget.zEstM.toFixed(2)}m`
            : `L:${lidarSense.minDistanceM.toFixed(2)}m`;
      updateOled(`ID:${currentTargetId} ${zTxt}`);
    }

    if (nowMs - lastTelemetryPush >= 80 || completedJustNow) {
      lastTelemetryPush = nowMs;
      callbacks.onTelemetry({
        mode,
        mapId: currentMap.id,
        stalledBySlope: lastStalled,
        drifting: lastDrifting,
        slopePct: lastSlopePct,
        terrainHint: currentMap.hint,
        state: navState,
        targetTagId: currentTargetId,
        waypointIndex,
        runTimeS,
        statusNote,
        zRealM: detectedTarget ? detectedTarget.zRealM : null,
        zEstM: detectedTarget ? detectedTarget.zEstM : null,
        zErrorM: detectedTarget ? detectedTarget.zErrorM : null,
        xNorm: detectedTarget ? detectedTarget.xNorm : null,
        lidarMinM: lidarSense.minDistanceM,
        pathState: camSense.pathState,
        detectedIds: camSense.detectedTags.map((d) => d.id),
        rescanCount,
        obstacleStopCount,
        crossedRedLine,
        reachedWaypoints: [...reachedWaypoints],
        runtimeError,
      });
    }

    if (isSoftwareGl) {
      afterDraw(tick);
    } else {
      frameId = requestAnimationFrame(tick);
    }
  }

  tick();

  return {
    setRunning(nextRunning: boolean) {
      isRunning = nextRunning;
      if (nextRunning && mode === 'auto' && (navState === 'IDLE' || navState === 'COMPLETED')) {
        resetControllerVars();
        navState = 'SCAN_FOR_TAG';
      }
    },
    setMode(nextMode: ControlMode) {
      mode = nextMode;
      manualLinear = 0;
      manualAngular = 0;
      lastStalled = false;
      lastDrifting = false;
      if (nextMode === 'manual') {
        isRunning = false;
        statusNote = 'Phím / Joystick';
      } else if (nextMode === 'gesture') {
        isRunning = false;
        statusNote = 'Cử chỉ tay: Dừng lại';
      } else {
        statusNote = navState === 'COMPLETED' ? 'Hoàn thành 4/4 AprilTag' : 'Sẵn sàng';
      }
    },
    setMap(mapId: TerrainMapId) {
      isRunning = false;
      manualLinear = 0;
      manualAngular = 0;
      resetControllerVars();
      loadMap(mapId, true);
    },
    setManualInput(linear: number, angular: number) {
      manualLinear = linear;
      manualAngular = angular;
    },
    setUserProgram(program: CompiledUserProgram | null) {
      userProgram = program;
    },
    restartWithProgram(program: CompiledUserProgram) {
      userProgram = program;
      mode = 'auto';
      resetControllerVars();
      Object.assign(botPose, currentMap.botStart);
      syncBotTransform(true);
      navState = 'SCAN_FOR_TAG';
      isRunning = true;
    },
    resetBotOnly() {
      isRunning = false;
      resetControllerVars();
      Object.assign(botPose, currentMap.botStart);
      syncBotTransform(true);
    },
    resetAll() {
      isRunning = false;
      resetControllerVars();
      resetEntitiesToCurrentMap();
    },
    setCameraPreset(preset: CameraPreset) {
      const botY = botParts.root.position.y;
      if (preset === 'overview') {
        const dist = Math.max(currentMap.sizeX, currentMap.sizeZ) * 0.72;
        _camGoalPos.set(dist * 0.85, dist * 0.82, dist * 1.05);
        _camGoalTarget.set(0, 0.08, 0);
      } else if (preset === 'closeup') {
        // Crisp macro front-3/4 view showcasing spoked blue wheels, CSI bracket, ribbon, hollow fan, RPLIDAR motor & apertures
        _tmpVec.set(0.22, 0.16, -0.25).applyAxisAngle(_yAxis, botPose.yaw);
        _camGoalPos.set(botPose.x + _tmpVec.x, botY + _tmpVec.y, botPose.z + _tmpVec.z);
        _camGoalTarget.set(botPose.x, botY + 0.088, botPose.z);
      } else if (preset === 'top') {
        const h = Math.max(currentMap.sizeX, currentMap.sizeZ) * 1.32;
        _camGoalPos.set(0, h, 0.25);
        _camGoalTarget.set(0, 0, 0);
      } else {
        _tmpVec.set(0, 0.42, 0.72).applyAxisAngle(_yAxis, botPose.yaw);
        _camGoalPos.set(botPose.x + _tmpVec.x, botY + _tmpVec.y, botPose.z + _tmpVec.z);
        _camGoalTarget.set(botPose.x, botY + 0.10, botPose.z);
      }
      camTransitionActive = true;
    },
    setPreviewCanvas(canvas: HTMLCanvasElement | null) {
      previewCanvas = canvas;
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.removeEventListener('start', onControlsStart);
      controls.dispose();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointercancel', onPointerUp);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);

      if (activeTerrainGroup) {
        scene.remove(activeTerrainGroup);
      }
      for (const dItem of activeTerrainDisposables) {
        dItem.dispose();
      }
      scene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.geometry.dispose();
          if (Array.isArray(m.material)) {
            m.material.forEach((mat) => mat.dispose());
          } else {
            m.material.dispose();
          }
        }
      });
      lidarLineGeo.dispose();
      lidarLineMat.dispose();
      botParts.oledTexture.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    },
  };
}
