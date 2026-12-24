import * as THREE from 'three';
import { BOT_CONFIG } from './apriltagConfig';

export interface JetBotParts {
  root: THREE.Group;
  tiltGroup: THREE.Group; // Pitches/rolls on slopes & bumps
  leftWheel: THREE.Group;
  rightWheel: THREE.Group;
  lidarTurret: THREE.Group;
  fanBlades: THREE.Group;
  cameraNode: THREE.Object3D;
  lidarNode: THREE.Object3D;
  statusLedMat: THREE.MeshStandardMaterial;
  oledCanvas: HTMLCanvasElement;
  oledTexture: THREE.CanvasTexture;
}

// ---------- Procedural PBR Canvas Textures ----------

function createMatteGreenChassisTextures(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const size = 512;
  const col = document.createElement('canvas');
  col.width = size;
  col.height = size;
  const cCtx = col.getContext('2d')!;
  cCtx.fillStyle = '#3c8546'; // authentic matte powder-coated/FR4 green
  cCtx.fillRect(0, 0, size, size);

  const bmp = document.createElement('canvas');
  bmp.width = size;
  bmp.height = size;
  const bCtx = bmp.getContext('2d')!;
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  const rgh = document.createElement('canvas');
  rgh.width = size;
  rgh.height = size;
  const rCtx = rgh.getContext('2d')!;
  rCtx.fillStyle = '#e0e0e0'; // ~0.88 roughness base (matte)
  rCtx.fillRect(0, 0, size, size);

  // Subtle glass-bead blasted micro texture
  for (let i = 0; i < 14000; i++) {
    const x = Math.abs((Math.sin(i * 12.9898) * 43758.5453) % 1) * size;
    const y = Math.abs((Math.sin(i * 78.233) * 19341.1234) % 1) * size;
    const v = Math.abs(Math.sin(i * 37.13));
    cCtx.fillStyle =
      v > 0.55 ? 'rgba(255,255,255,0.03)' : 'rgba(8,30,10,0.045)';
    cCtx.fillRect(x, y, 2, 2);

    const g = Math.round(115 + v * 30);
    bCtx.fillStyle = `rgb(${g},${g},${g})`;
    bCtx.fillRect(x, y, 2, 2);

    const rg = Math.round(212 + (v - 0.5) * 32);
    rCtx.fillStyle = `rgb(${rg},${rg},${rg})`;
    rCtx.fillRect(x, y, 3, 3);
  }

  const map = new THREE.CanvasTexture(col);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;

  const bumpMap = new THREE.CanvasTexture(bmp);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;

  const roughnessMap = new THREE.CanvasTexture(rgh);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;

  return { map, bumpMap, roughnessMap };
}

function createRubberBumpTexture(): THREE.CanvasTexture {
  const size = 256;
  const cvs = document.createElement('canvas');
  cvs.width = size;
  cvs.height = size;
  const ctx = cvs.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 6500; i++) {
    const x = Math.abs((Math.sin(i * 41.3) * 29341.17) % 1) * size;
    const y = Math.abs((Math.sin(i * 19.7) * 51823.43) % 1) * size;
    const v = Math.round(92 + Math.abs(Math.sin(i * 11.1)) * 75);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(x, y, 2, 2);
  }
  const tex = new THREE.CanvasTexture(cvs);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 1);
  return tex;
}

function createPcbSilkscreenTexture(
  baseHex: string,
  traceHex: string,
  label: string,
  subLabel: string,
): THREE.CanvasTexture {
  const w = 512;
  const h = 384;
  const cvs = document.createElement('canvas');
  cvs.width = w;
  cvs.height = h;
  const ctx = cvs.getContext('2d')!;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, w, h);

  // Diagonal copper routing buses under solder mask
  ctx.strokeStyle = traceHex;
  ctx.lineWidth = 3;
  for (let i = 0; i < 24; i++) {
    const y = 18 + i * 15;
    ctx.beginPath();
    ctx.moveTo(16, y);
    ctx.lineTo(130 + (i % 5) * 32, y);
    ctx.lineTo(165 + (i % 4) * 36, y + 10);
    ctx.lineTo(w - 18, y + 10);
    ctx.stroke();
  }

  // Fine PCB via holes
  for (let i = 0; i < 65; i++) {
    const vx = 28 + Math.abs((Math.sin(i * 91.7) * 4375.3) % 1) * (w - 56);
    const vy = 28 + Math.abs((Math.sin(i * 27.3) * 8123.1) % 1) * (h - 56);
    ctx.fillStyle = '#d4a017';
    ctx.beginPath();
    ctx.arc(vx, vy, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(vx, vy, 1.4, 0, Math.PI * 2);
    ctx.fill();
  }

  // Gold solder edge pads along front/back
  ctx.fillStyle = '#eab308';
  for (let col = 0; col < 14; col++) {
    ctx.beginPath();
    ctx.arc(28 + col * 34, 18, 5, 0, Math.PI * 2);
    ctx.arc(28 + col * 34, h - 18, 5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Crisp silkscreen rectangle & typography
  ctx.strokeStyle = 'rgba(241,245,249,0.55)';
  ctx.lineWidth = 2;
  ctx.strokeRect(10, 10, w - 20, h - 20);
  ctx.fillStyle = 'rgba(248,250,252,0.88)';
  ctx.font = 'bold 26px ui-monospace, monospace';
  ctx.fillText(label, 28, h * 0.50);
  ctx.fillStyle = 'rgba(226,232,240,0.68)';
  ctx.font = '15px ui-monospace, monospace';
  ctx.fillText(subLabel, 28, h * 0.59);

  const tex = new THREE.CanvasTexture(cvs);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createFfcRibbonTexture(): THREE.CanvasTexture {
  const cvs = document.createElement('canvas');
  cvs.width = 256;
  cvs.height = 512;
  const ctx = cvs.getContext('2d')!;
  ctx.fillStyle = '#f4f6f8';
  ctx.fillRect(0, 0, 256, 512);
  // 15 parallel silver/copper conductor lines along ribbon length
  ctx.fillStyle = '#c2c8d1';
  for (let i = 0; i < 15; i++) {
    const x = 14 + i * 15.8;
    ctx.fillRect(x, 0, 6.5, 512);
  }
  ctx.fillStyle = 'rgba(15,23,42,0.45)';
  ctx.font = 'bold 16px monospace';
  ctx.save();
  ctx.translate(18, 300);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText('AWM 20624 80C 60V VW-1', 0, 0);
  ctx.restore();
  const tex = new THREE.CanvasTexture(cvs);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ---------- Precision Geometry Helpers ----------

/**
 * Round matte green JetBot chassis plate with symmetrical side wheel-well cutouts,
 * front camera slot, rear cable routing slots, and corner M3 mounting holes.
 * Note: Shape XY is rotated -PI/2 around X => Shape +Y maps to World -Z (robot front).
 */
function createRoundChassisPlate(radius: number, thickness: number, isUpper: boolean): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  const segs = 64;
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    let x = Math.cos(a) * radius;
    let y = Math.sin(a) * radius;
    // Wheel-well flat recesses on left & right sides (|y| < 0.041)
    if (Math.abs(y) < 0.041 && Math.abs(x) > 0.064) {
      x = Math.sign(x) * 0.064;
    }
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();

  // Pass-through wire routing slots
  if (isUpper) {
    const frontSlot = new THREE.Path();
    frontSlot.moveTo(-0.015, 0.045);
    frontSlot.lineTo(0.015, 0.045);
    frontSlot.lineTo(0.015, 0.052);
    frontSlot.lineTo(-0.015, 0.052);
    frontSlot.closePath();
    shape.holes.push(frontSlot);

    const rearSlot = new THREE.Path();
    rearSlot.moveTo(-0.022, -0.058);
    rearSlot.lineTo(0.022, -0.058);
    rearSlot.lineTo(0.022, -0.050);
    rearSlot.lineTo(-0.022, -0.050);
    rearSlot.closePath();
    shape.holes.push(rearSlot);
  } else {
    // Lower deck weight-reduction/cooling vents
    for (const sx of [-0.028, 0.028]) {
      const vent = new THREE.Path();
      vent.moveTo(sx - 0.014, 0.020);
      vent.lineTo(sx + 0.014, 0.020);
      vent.lineTo(sx + 0.014, 0.036);
      vent.lineTo(sx - 0.014, 0.036);
      vent.closePath();
      shape.holes.push(vent);
    }
  }

  // Real mounting screw holes
  const holePts: [number, number][] = [
    [-0.049, 0.049],
    [0.049, 0.049],
    [-0.056, -0.036],
    [0.056, -0.036],
    [-0.028, -0.068],
    [0.028, -0.068],
  ];
  for (const [hx, hy] of holePts) {
    const h = new THREE.Path();
    h.absarc(hx, hy, 0.0024, 0, Math.PI * 2, true);
    shape.holes.push(h);
  }

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: 0.0012,
    bevelSize: 0.0010,
    bevelSegments: 3,
    curveSegments: 24,
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, -thickness / 2, 0);
  return geo;
}

/**
 * Socket-head M3 cap screw with recessed dark hex socket hole for crisp close-up realism.
 */
function createSocketScrewTemplate(
  steelMat: THREE.Material,
  darkMat: THREE.Material,
): THREE.Group {
  const g = new THREE.Group();
  const washer = new THREE.Mesh(new THREE.CylinderGeometry(0.0036, 0.0036, 0.0006, 14), steelMat);
  washer.position.y = 0.0003;
  g.add(washer);
  const head = new THREE.Mesh(new THREE.CylinderGeometry(0.0025, 0.0025, 0.0026, 16), steelMat);
  head.position.y = 0.0019;
  g.add(head);
  const socket = new THREE.Mesh(new THREE.CylinderGeometry(0.0013, 0.0013, 0.0012, 6), darkMat);
  socket.position.y = 0.0029;
  g.add(socket);
  return g;
}

/**
 * Real hollow-barrel glossy anodized blue rim + sculpted 6 spokes + brass hub coupler
 * + deeply lugged black rubber tire with LatheGeometry rounded carcass profile.
 */
function createRealisticDriveWheel(
  tireMat: THREE.MeshStandardMaterial,
  blueRimMat: THREE.MeshPhysicalMaterial | THREE.MeshStandardMaterial,
  darkAluMat: THREE.MeshStandardMaterial,
  steelMat: THREE.MeshStandardMaterial,
  brassMat: THREE.MeshStandardMaterial,
): THREE.Group {
  const wheel = new THREE.Group();
  const outerR = 0.0335; // 67mm real JetBot rubber tire diameter
  const innerR = 0.0238;
  const width = 0.026;
  const hw = width / 2;

  // 1. Molded rubber tire carcass with rounded shoulders via LatheGeometry (axis Y -> rotated to X)
  const tireProfile: THREE.Vector2[] = [
    new THREE.Vector2(innerR, -hw + 0.001),
    new THREE.Vector2(outerR - 0.0045, -hw),
    new THREE.Vector2(outerR - 0.0020, -hw + 0.0028),
    new THREE.Vector2(outerR - 0.0018, 0),
    new THREE.Vector2(outerR - 0.0020, hw - 0.0028),
    new THREE.Vector2(outerR - 0.0045, hw),
    new THREE.Vector2(innerR, hw - 0.001),
    new THREE.Vector2(innerR, -hw + 0.001),
  ];
  const tireGeo = new THREE.LatheGeometry(tireProfile, 40);
  tireGeo.rotateZ(Math.PI / 2);
  const tireMesh = new THREE.Mesh(tireGeo, tireMat);
  tireMesh.castShadow = true;
  tireMesh.receiveShadow = true;
  wheel.add(tireMesh);

  // Subtle raised molded bead ring on tire sidewalls
  const beadGeo = new THREE.TorusGeometry(innerR + 0.0038, 0.0011, 8, 36);
  beadGeo.rotateY(Math.PI / 2);
  for (const s of [-1, 1]) {
    const bead = new THREE.Mesh(beadGeo, tireMat);
    bead.position.x = s * (hw - 0.0005);
    wheel.add(bead);
  }

  // 24 staggered deep chevron rubber tread lugs wrapping around outer carcass
  const lugCount = 24;
  const lugGeo = new THREE.BoxGeometry(width * 0.42, 0.0038, 0.0056);
  const centerBlockGeo = new THREE.BoxGeometry(0.0042, 0.0034, 0.0048);
  for (let i = 0; i < lugCount; i++) {
    const a = (i / lugCount) * Math.PI * 2;
    const lugR = outerR - 0.0006;
    for (const s of [-1, 1]) {
      const aOff = a + (s > 0 ? 0.055 : -0.055);
      const lug = new THREE.Mesh(lugGeo, tireMat);
      lug.position.set(s * (width * 0.25), Math.cos(aOff) * lugR, Math.sin(aOff) * lugR);
      lug.rotation.x = -aOff;
      lug.rotation.y = s * 0.34;
      lug.castShadow = true;
      wheel.add(lug);
    }
    const cb = new THREE.Mesh(centerBlockGeo, tireMat);
    cb.position.set(0, Math.cos(a) * (lugR - 0.0002), Math.sin(a) * (lugR - 0.0002));
    cb.rotation.x = -a;
    wheel.add(cb);
  }

  // 2. Real hollow-barrel glossy anodized blue metallic rim (you can see right through the spokes!)
  const rimProfile: THREE.Vector2[] = [
    new THREE.Vector2(innerR - 0.0028, -hw - 0.001),
    new THREE.Vector2(innerR + 0.0008, -hw - 0.0012),
    new THREE.Vector2(innerR + 0.0012, -hw + 0.0014),
    new THREE.Vector2(innerR - 0.0006, -hw + 0.0032),
    new THREE.Vector2(innerR - 0.0006, hw - 0.0032),
    new THREE.Vector2(innerR + 0.0012, hw - 0.0014),
    new THREE.Vector2(innerR + 0.0008, hw + 0.0012),
    new THREE.Vector2(innerR - 0.0028, hw + 0.001),
    new THREE.Vector2(innerR - 0.0034, hw - 0.0015),
    new THREE.Vector2(innerR - 0.0034, -hw + 0.0015),
    new THREE.Vector2(innerR - 0.0028, -hw - 0.001),
  ];
  const rimGeo = new THREE.LatheGeometry(rimProfile, 40);
  rimGeo.rotateZ(Math.PI / 2);
  const rimMesh = new THREE.Mesh(rimGeo, blueRimMat);
  rimMesh.castShadow = true;
  wheel.add(rimMesh);

  // Recessed inner brake/encoder ring for depth behind spokes
  const innerRingGeo = new THREE.CylinderGeometry(0.0155, 0.0155, width * 0.36, 24, 1, true);
  innerRingGeo.rotateZ(Math.PI / 2);
  wheel.add(new THREE.Mesh(innerRingGeo, darkAluMat));

  // 6 sculpted tapered metallic blue radial spokes inside the hollow barrel
  const spokeShape = new THREE.Shape();
  spokeShape.moveTo(-0.0028, 0.006);
  spokeShape.lineTo(0.0028, 0.006);
  spokeShape.lineTo(0.0019, innerR - 0.002);
  spokeShape.lineTo(-0.0019, innerR - 0.002);
  spokeShape.closePath();
  const spokeGeo = new THREE.ExtrudeGeometry(spokeShape, {
    depth: 0.0046,
    bevelEnabled: true,
    bevelThickness: 0.0007,
    bevelSize: 0.0006,
    bevelSegments: 2,
  });
  spokeGeo.translate(0, 0, -0.0023);
  spokeGeo.rotateY(Math.PI / 2);

  for (let s = 0; s < 6; s++) {
    const a = (s / 6) * Math.PI * 2;
    const sp = new THREE.Mesh(spokeGeo, blueRimMat);
    sp.position.x = 0.0062;
    sp.rotation.x = a;
    sp.castShadow = true;
    wheel.add(sp);
  }
  // Thin inner reinforcement spoke ring on back face for authentic 3D rim dish
  for (let s = 0; s < 6; s++) {
    const a = (s / 6) * Math.PI * 2;
    const spBack = new THREE.Mesh(spokeGeo, blueRimMat);
    spBack.position.x = -0.0048;
    spBack.rotation.x = a;
    wheel.add(spBack);
  }

  // Glossy blue center hub boss + 6 decorative lug bolts + brass shaft coupler + M3 axle nut
  const hubGeo = new THREE.CylinderGeometry(0.0085, 0.0092, width * 0.72, 20);
  hubGeo.rotateZ(Math.PI / 2);
  wheel.add(new THREE.Mesh(hubGeo, blueRimMat));

  const boltGeo = new THREE.CylinderGeometry(0.0012, 0.0012, 0.0024, 6);
  boltGeo.rotateZ(Math.PI / 2);
  for (const s of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
      const bolt = new THREE.Mesh(boltGeo, steelMat);
      bolt.position.set(s * 0.0095, Math.cos(a) * 0.0064, Math.sin(a) * 0.0064);
      wheel.add(bolt);
    }
  }

  const couplerGeo = new THREE.CylinderGeometry(0.0052, 0.0052, width * 0.92, 6);
  couplerGeo.rotateZ(Math.PI / 2);
  wheel.add(new THREE.Mesh(couplerGeo, brassMat));

  const nutGeo = new THREE.CylinderGeometry(0.0033, 0.0033, width + 0.002, 14);
  nutGeo.rotateZ(Math.PI / 2);
  wheel.add(new THREE.Mesh(nutGeo, steelMat));

  return wheel;
}

/**
 * Authentic silver-gray stamped steel ball caster assembly (flush on y = 0).
 */
function createDetailedBallCaster(
  grayBracketMat: THREE.MeshStandardMaterial,
  chromeBallMat: THREE.MeshStandardMaterial,
  darkMat: THREE.MeshStandardMaterial,
  screwTmpl: THREE.Group,
): THREE.Group {
  const caster = new THREE.Group();

  // Chamfered top flange plate bolted under lower chassis deck (y = 0.0235)
  const flange = new THREE.Mesh(
    new THREE.BoxGeometry(0.030, 0.0028, 0.026),
    grayBracketMat,
  );
  flange.position.y = 0.0226;
  caster.add(flange);

  for (const [sx, sz] of [
    [-0.011, -0.009],
    [0.011, -0.009],
    [-0.011, 0.009],
    [0.011, 0.009],
  ]) {
    const sc = screwTmpl.clone();
    sc.rotation.x = Math.PI; // screw head visible underneath
    sc.position.set(sx, 0.0212, sz);
    sc.scale.setScalar(0.75);
    caster.add(sc);
  }

  // Two small brass mounting spacers up to lower chassis plate
  const spGeo = new THREE.CylinderGeometry(0.0028, 0.0028, 0.004, 6);
  for (const sx of [-0.011, 0.011]) {
    const sp = new THREE.Mesh(spGeo, grayBracketMat);
    sp.position.set(sx, 0.025, 0);
    caster.add(sp);
  }

  // Stamped steel U-cup shroud cradling the steel ball
  const shroud = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0122, 0.0138, 0.0105, 22),
    grayBracketMat,
  );
  shroud.position.y = 0.016;
  shroud.castShadow = true;
  caster.add(shroud);

  // Inner dark bearing race collar
  const race = new THREE.Mesh(
    new THREE.TorusGeometry(0.0106, 0.0014, 8, 22),
    darkMat,
  );
  race.rotation.x = Math.PI / 2;
  race.position.y = 0.0108;
  caster.add(race);

  // Side retention fork tabs
  const tabGeo = new THREE.BoxGeometry(0.0026, 0.009, 0.0065);
  for (const s of [-1, 1]) {
    const t = new THREE.Mesh(tabGeo, grayBracketMat);
    t.position.set(s * 0.0112, 0.0115, 0);
    caster.add(t);
  }

  // Polished steel ball touching y = 0 cleanly
  const ball = new THREE.Mesh(
    new THREE.SphereGeometry(0.0092, 22, 16),
    chromeBallMat,
  );
  ball.position.y = 0.0092;
  ball.castShadow = true;
  caster.add(ball);

  return caster;
}

function createCoolingFanShroudGeometry(size: number, holeR: number, depth: number): THREE.ExtrudeGeometry {
  const hs = size / 2;
  const r = 0.004;
  const shape = new THREE.Shape();
  shape.moveTo(-hs + r, -hs);
  shape.lineTo(hs - r, -hs);
  shape.quadraticCurveTo(hs, -hs, hs, -hs + r);
  shape.lineTo(hs, hs - r);
  shape.quadraticCurveTo(hs, hs, hs - r, hs);
  shape.lineTo(-hs + r, hs);
  shape.quadraticCurveTo(-hs, hs, -hs, hs - r);
  shape.lineTo(-hs, -hs + r);
  shape.quadraticCurveTo(-hs, -hs, -hs + r, -hs);

  const hole = new THREE.Path();
  hole.absarc(0, 0, holeR, 0, Math.PI * 2, true);
  shape.holes.push(hole);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.0008,
    bevelSize: 0.0006,
    bevelSegments: 2,
    curveSegments: 28,
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, -depth / 2, 0);
  return geo;
}

function addCable(
  parent: THREE.Object3D,
  pts: [number, number, number][],
  color: number,
  radius = 0.0014,
) {
  const curve = new THREE.CatmullRomCurve3(
    pts.map(([x, y, z]) => new THREE.Vector3(x, y, z)),
  );
  const mesh = new THREE.Mesh(
    new THREE.TubeGeometry(curve, 16, radius, 7, false),
    new THREE.MeshStandardMaterial({ color, roughness: 0.56, metalness: 0.06 }),
  );
  mesh.castShadow = false;
  parent.add(mesh);
}

// ---------- Main Ultra-Detailed JetBot Builder ----------

export function createJetBotModel(
  shadowTex: THREE.CanvasTexture,
  isSoftwareGl: boolean,
): JetBotParts {
  const root = new THREE.Group();
  root.name = 'jetbot';

  // Soft ground contact shadow (always flat on terrain underneath wheels)
  const contactShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(0.30, 0.30),
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.54,
    }),
  );
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.002;
  root.add(contactShadow);

  const tiltGroup = new THREE.Group();
  root.add(tiltGroup);

  // ---------- Authentic Physical Materials ----------
  const chassisMaps = createMatteGreenChassisTextures();
  const matteGreenMat = new THREE.MeshStandardMaterial({
    map: chassisMaps.map,
    bumpMap: chassisMaps.bumpMap,
    bumpScale: 0.0008,
    roughnessMap: chassisMaps.roughnessMap,
    roughness: 0.92,
    metalness: 0.03,
  });
  const matteGreenEdgeMat = new THREE.MeshStandardMaterial({
    color: 0x2c6b36,
    roughness: 0.94,
    metalness: 0.02,
  });
  // Bright metallic anodized green CSI camera bracket
  const brightGreenBracketMat = new THREE.MeshStandardMaterial({
    color: 0x45bf4f,
    roughness: 0.28,
    metalness: 0.65,
  });
  // Glossy metallic blue wheel rims
  const blueRimMat = isSoftwareGl
    ? new THREE.MeshStandardMaterial({
        color: 0x0f5ee8,
        roughness: 0.16,
        metalness: 0.92,
      })
    : new THREE.MeshPhysicalMaterial({
        color: 0x0d5be8,
        roughness: 0.12,
        metalness: 0.92,
        clearcoat: 1.0,
        clearcoatRoughness: 0.06,
      });
  // Deeply textured black rubber tires
  const rubberBump = createRubberBumpTexture();
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x15171b,
    bumpMap: rubberBump,
    bumpScale: 0.0012,
    roughness: 0.93,
    metalness: 0.02,
  });
  // Metals
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0xd1d5db,
    roughness: 0.22,
    metalness: 0.92,
  });
  const brushedAluMat = new THREE.MeshStandardMaterial({
    color: 0x9aa4b2,
    roughness: 0.32,
    metalness: 0.84,
  });
  const darkAluMat = new THREE.MeshStandardMaterial({
    color: 0x272d38,
    roughness: 0.42,
    metalness: 0.72,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xd4a020,
    roughness: 0.25,
    metalness: 0.92,
  });
  const copperMat = new THREE.MeshStandardMaterial({
    color: 0xb87333,
    roughness: 0.28,
    metalness: 0.90,
  });
  const chromeBallMat = new THREE.MeshStandardMaterial({
    color: 0xbcc5d1,
    roughness: 0.14,
    metalness: 0.95,
  });
  // Plastics
  const matteBlackMat = new THREE.MeshStandardMaterial({
    color: 0x111318,
    roughness: 0.78,
    metalness: 0.08,
  });
  const satinBlackMat = new THREE.MeshStandardMaterial({
    color: 0x1a1d24,
    roughness: 0.48,
    metalness: 0.18,
  });
  const greenPhoenixMat = new THREE.MeshStandardMaterial({
    color: 0x15803d,
    roughness: 0.48,
    metalness: 0.05,
  });
  const redButtonMat = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    roughness: 0.28,
    metalness: 0.10,
  });
  const blueUsbMat = new THREE.MeshStandardMaterial({
    color: 0x2563eb,
    roughness: 0.38,
    metalness: 0.05,
  });
  const ffcRibbonTex = createFfcRibbonTexture();
  const whiteRibbonMat = new THREE.MeshStandardMaterial({
    map: ffcRibbonTex,
    roughness: 0.58,
    metalness: 0.05,
    side: THREE.DoubleSide,
  });
  const lensGlassMat = isSoftwareGl
    ? new THREE.MeshStandardMaterial({
        color: 0x1d4ed8,
        emissive: 0x0c4a6e,
        emissiveIntensity: 0.35,
        roughness: 0.08,
        metalness: 0.5,
      })
    : new THREE.MeshPhysicalMaterial({
        color: 0x0ea5e9,
        roughness: 0.03,
        metalness: 0.05,
        transmission: 0.85,
        ior: 1.56,
        thickness: 0.012,
        clearcoat: 1.0,
      });

  const screwTmpl = createSocketScrewTemplate(steelMat, matteBlackMat);

  // ---------- 1. Round Matte Green Two-Tier Chassis ----------
  const lowerGeo = createRoundChassisPlate(0.089, 0.0052, false);
  const lowerPlate = new THREE.Mesh(lowerGeo, matteGreenMat);
  lowerPlate.position.set(0, 0.028, 0);
  lowerPlate.castShadow = true;
  lowerPlate.receiveShadow = true;
  tiltGroup.add(lowerPlate);

  const upperGeo = createRoundChassisPlate(0.089, 0.0052, true);
  const upperPlate = new THREE.Mesh(upperGeo, matteGreenMat);
  upperPlate.position.set(0, 0.070, 0);
  upperPlate.castShadow = true;
  upperPlate.receiveShadow = true;
  tiltGroup.add(upperPlate);

  // Subtle rounded rim lip on lower deck front & rear for solid molded silhouette
  const bumperArcGeo = new THREE.TorusGeometry(0.0885, 0.0020, 8, 44, Math.PI * 0.56);
  bumperArcGeo.rotateX(Math.PI / 2);
  for (const ry of [Math.PI * 0.22, -Math.PI * 0.78]) {
    const lip = new THREE.Mesh(bumperArcGeo, matteGreenEdgeMat);
    lip.rotation.y = ry;
    lip.position.y = 0.028;
    tiltGroup.add(lip);
  }

  // 6 knurled brass hex standoffs + M3 socket-head cap screws between lower & upper decks
  const chPostGeo = new THREE.CylinderGeometry(0.0042, 0.0042, 0.038, 6);
  const chCoords: [number, number][] = [
    [-0.049, -0.049],
    [0.049, -0.049],
    [-0.056, 0.036],
    [0.056, 0.036],
    [-0.028, 0.068],
    [0.028, 0.068],
  ];
  for (const [sx, sz] of chCoords) {
    const post = new THREE.Mesh(chPostGeo, brassMat);
    post.position.set(sx, 0.049, sz);
    post.castShadow = true;
    tiltGroup.add(post);

    const sc = screwTmpl.clone();
    sc.position.set(sx, 0.0728, sz);
    tiltGroup.add(sc);
  }

  // ---------- 2. Lower Deck: Gearmotors, Metal Brackets & 3×18650 Battery Pack ----------
  for (const side of [-1, 1]) {
    // Anodized aluminum L-bracket clamping TT/N20 motor
    const brk = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.024, 0.042), brushedAluMat);
    brk.position.set(side * 0.060, 0.039, 0);
    tiltGroup.add(brk);

    // Black gearbox housing
    const gearbox = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.020, 0.036), satinBlackMat);
    gearbox.position.set(side * 0.044, 0.040, 0);
    tiltGroup.add(gearbox);

    // Brushed steel DC motor can inside gearbox
    const can = new THREE.Mesh(new THREE.CylinderGeometry(0.0095, 0.0095, 0.024, 16), steelMat);
    can.rotation.x = Math.PI / 2;
    can.position.set(side * 0.034, 0.040, 0.020);
    tiltGroup.add(can);

    // Copper motor tail end cap + white JST socket
    const endCap = new THREE.Mesh(new THREE.CylinderGeometry(0.0085, 0.0085, 0.004, 12), copperMat);
    endCap.rotation.x = Math.PI / 2;
    endCap.position.set(side * 0.034, 0.040, 0.033);
    tiltGroup.add(endCap);

    // Brass wheel axle protruding through bracket
    const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.028, 12), brassMat);
    axle.rotation.z = Math.PI / 2;
    axle.position.set(side * 0.068, 0.0335, 0);
    tiltGroup.add(axle);

    // Twisted red/black motor wires routed cleanly up to Waveshare screw terminals
    addCable(tiltGroup, [[side * 0.034, 0.042, 0.034], [side * 0.048, 0.058, 0.026], [side * 0.038, 0.078, 0.022]], 0xdc2626, 0.0012);
    addCable(tiltGroup, [[side * 0.036, 0.038, 0.034], [side * 0.050, 0.054, 0.024], [side * 0.040, 0.078, 0.017]], 0x18181b, 0.0012);
  }

  // Black spring-loaded 3×18650 lithium-ion battery tray tucked neatly between decks
  const battTray = new THREE.Mesh(new THREE.BoxGeometry(0.074, 0.018, 0.058), matteBlackMat);
  battTray.position.set(0, 0.040, 0.034);
  tiltGroup.add(battTray);
  const cellGeo = new THREE.CylinderGeometry(0.0092, 0.0092, 0.064, 16);
  cellGeo.rotateZ(Math.PI / 2);
  const cellMat = new THREE.MeshStandardMaterial({ color: 0x1e40af, roughness: 0.34, metalness: 0.14 });
  const cellRingGeo = new THREE.CylinderGeometry(0.006, 0.006, 0.066, 12);
  cellRingGeo.rotateZ(Math.PI / 2);
  for (const cz of [0.016, 0.035, 0.054]) {
    const cell = new THREE.Mesh(cellGeo, cellMat);
    cell.position.set(0, 0.046, cz);
    tiltGroup.add(cell);
    const caps = new THREE.Mesh(cellRingGeo, steelMat);
    caps.position.set(0, 0.046, cz);
    tiltGroup.add(caps);
  }

  // ---------- 3. Two Large Drive Wheels (Glossy Blue Spoked Rims + Deep Rubber Treads) ----------
  const leftWheel = createRealisticDriveWheel(tireMat, blueRimMat, darkAluMat, steelMat, brassMat);
  leftWheel.position.set(-0.082, 0.0335, 0);
  tiltGroup.add(leftWheel);

  const rightWheel = createRealisticDriveWheel(tireMat, blueRimMat, darkAluMat, steelMat, brassMat);
  rightWheel.position.set(0.082, 0.0335, 0);
  tiltGroup.add(rightWheel);

  // ---------- 4. Two Silver-Gray Ball Caster Wheels (Front & Rear) ----------
  const frontCaster = createDetailedBallCaster(brushedAluMat, chromeBallMat, matteBlackMat, screwTmpl);
  frontCaster.position.set(0, 0, -0.068);
  tiltGroup.add(frontCaster);

  const rearCaster = createDetailedBallCaster(brushedAluMat, chromeBallMat, matteBlackMat, screwTmpl);
  rearCaster.position.set(0, 0, 0.068);
  tiltGroup.add(rearCaster);

  // ---------- 5. Electronics Stack: Waveshare + Jetson Nano + Hollow Fan + Full I/O ----------
  const wsTex = createPcbSilkscreenTexture('#15337a', 'rgba(96,165,250,0.34)', 'WAVESHARE', 'JETBOT EXP BOARD v2.1');
  const waveshareBoard = new THREE.Mesh(
    new THREE.BoxGeometry(0.090, 0.0045, 0.070),
    new THREE.MeshStandardMaterial({ map: wsTex, roughness: 0.44, metalness: 0.22 }),
  );
  waveshareBoard.position.set(0, 0.076, 0.004);
  waveshareBoard.castShadow = true;
  tiltGroup.add(waveshareBoard);

  // 40-pin dual-row gold GPIO header strip along Waveshare left edge
  const gpioBase = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.0032, 0.051), matteBlackMat);
  gpioBase.position.set(-0.041, 0.080, 0.004);
  tiltGroup.add(gpioBase);
  const pinGeo = new THREE.CylinderGeometry(0.00045, 0.00045, 0.007, 6);
  for (let p = 0; p < 12; p++) {
    for (const px of [-0.0422, -0.0398]) {
      const pin = new THREE.Mesh(pinGeo, brassMat);
      pin.position.set(px, 0.084, -0.019 + p * 0.0042);
      tiltGroup.add(pin);
    }
  }

  // Green Phoenix screw terminal blocks for motor & battery power on Waveshare right side
  const termBlock = new THREE.Mesh(new THREE.BoxGeometry(0.011, 0.0085, 0.022), greenPhoenixMat);
  termBlock.position.set(0.038, 0.0815, 0.020);
  tiltGroup.add(termBlock);
  for (let i = 0; i < 4; i++) {
    const tScrew = new THREE.Mesh(new THREE.CylinderGeometry(0.0018, 0.0018, 0.002, 8), steelMat);
    tScrew.position.set(0.038, 0.0862, 0.012 + i * 0.0052);
    tiltGroup.add(tScrew);
  }

  // Cylindrical aluminum electrolytic capacitors on Waveshare power rail
  const capGeo = new THREE.CylinderGeometry(0.0034, 0.0034, 0.0072, 12);
  for (const [cx, cz] of [[0.034, -0.016], [0.024, -0.024], [-0.026, 0.030]]) {
    const cap = new THREE.Mesh(capGeo, steelMat);
    cap.position.set(cx, 0.0818, cz);
    tiltGroup.add(cap);
  }

  // Brass hex standoffs supporting Jetson Nano carrier board
  const nanoSpacerGeo = new THREE.CylinderGeometry(0.0028, 0.0028, 0.011, 6);
  for (const [bx, bz] of [[-0.033, -0.022], [0.033, -0.022], [-0.033, 0.028], [0.033, 0.028]]) {
    const sp = new THREE.Mesh(nanoSpacerGeo, brassMat);
    sp.position.set(bx, 0.0835, bz);
    tiltGroup.add(sp);
  }

  // Jetson Nano carrier board (emerald green PCB)
  const nanoTex = createPcbSilkscreenTexture('#0e4d2b', 'rgba(74,222,128,0.28)', 'JETSON NANO', 'NVIDIA B01 · 4GB');
  const jetsonCarrier = new THREE.Mesh(
    new THREE.BoxGeometry(0.076, 0.0046, 0.058),
    new THREE.MeshStandardMaterial({ map: nanoTex, roughness: 0.44, metalness: 0.22 }),
  );
  jetsonCarrier.position.set(0, 0.089, 0.004);
  jetsonCarrier.castShadow = true;
  tiltGroup.add(jetsonCarrier);

  // Rear I/O ports with hollow recessed black cavities & colored tongues!
  for (const ux of [-0.024, -0.007]) {
    const shell = new THREE.Mesh(new THREE.BoxGeometry(0.0145, 0.0155, 0.015), steelMat);
    shell.position.set(ux, 0.099, 0.027);
    tiltGroup.add(shell);
    for (const uy of [0.095, 0.1025]) {
      const hole = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.0052, 0.0022), matteBlackMat);
      hole.position.set(ux, uy, 0.0342);
      tiltGroup.add(hole);
      const tongue = new THREE.Mesh(new THREE.BoxGeometry(0.0108, 0.0018, 0.0026), blueUsbMat);
      tongue.position.set(ux, uy + 0.001, 0.0346);
      tiltGroup.add(tongue);
    }
  }
  // RJ45 Gigabit Ethernet jack
  const eth = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.0135, 0.017), steelMat);
  eth.position.set(0.011, 0.098, 0.027);
  tiltGroup.add(eth);
  const ethHole = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.009, 0.0022), matteBlackMat);
  ethHole.position.set(0.011, 0.0975, 0.0352);
  tiltGroup.add(ethHole);
  // HDMI + Barrel Jack + Micro-USB
  const hdmi = new THREE.Mesh(new THREE.BoxGeometry(0.013, 0.0055, 0.011), brushedAluMat);
  hdmi.position.set(0.028, 0.094, 0.028);
  tiltGroup.add(hdmi);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.0046, 0.0046, 0.012, 14), matteBlackMat);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0.032, 0.095, -0.014);
  tiltGroup.add(barrel);
  const barrelPin = new THREE.Mesh(new THREE.CylinderGeometry(0.0013, 0.0013, 0.013, 8), brassMat);
  barrelPin.rotation.x = Math.PI / 2;
  barrelPin.position.set(0.032, 0.095, -0.014);
  tiltGroup.add(barrelPin);

  // Dark anodized ribbed aluminum Jetson Nano heatsink (12 crisp thin cooling fins!)
  const hsBase = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.0035, 0.040), darkAluMat);
  hsBase.position.set(0, 0.093, -0.002);
  tiltGroup.add(hsBase);
  const finGeo = new THREE.BoxGeometry(0.046, 0.0135, 0.0014);
  for (let i = 0; i < 12; i++) {
    const fin = new THREE.Mesh(finGeo, i % 2 === 0 ? darkAluMat : brushedAluMat);
    fin.position.set(0, 0.101, -0.020 + i * 0.0036);
    tiltGroup.add(fin);
  }

  // Hollow 40mm black PWM cooling fan shroud (you can see fins & spinning blades right through it!)
  const fanShroudGeo = createCoolingFanShroudGeometry(0.042, 0.0185, 0.0095);
  const fanShroud = new THREE.Mesh(fanShroudGeo, matteBlackMat);
  fanShroud.position.set(0, 0.1125, -0.002);
  fanShroud.castShadow = true;
  tiltGroup.add(fanShroud);

  for (const [fx, fz] of [
    [-0.017, -0.019],
    [0.017, -0.019],
    [-0.017, 0.015],
    [0.017, 0.015],
  ]) {
    const fs = screwTmpl.clone();
    fs.scale.setScalar(0.68);
    fs.position.set(fx, 0.1172, fz);
    tiltGroup.add(fs);
  }

  // Spinning 7-blade airfoil fan rotor inside hollow shroud
  const fanBlades = new THREE.Group();
  fanBlades.position.set(0, 0.1125, -0.002);
  const rotorHub = new THREE.Mesh(new THREE.CylinderGeometry(0.0072, 0.0072, 0.006, 16), satinBlackMat);
  fanBlades.add(rotorHub);
  const rotorSticker = new THREE.Mesh(new THREE.CylinderGeometry(0.0046, 0.0046, 0.0064, 14), steelMat);
  fanBlades.add(rotorSticker);
  const bladeGeo = new THREE.BoxGeometry(0.0145, 0.0014, 0.0048);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const b = new THREE.Mesh(bladeGeo, darkAluMat);
    b.position.set(Math.cos(a) * 0.0108, 0, Math.sin(a) * 0.0108);
    b.rotation.y = -a + 0.42;
    b.rotation.x = 0.28;
    fanBlades.add(b);
  }
  tiltGroup.add(fanBlades);

  // ---------- 6. Front Deck: OLED Screen + Tactile Red Power Button ----------
  const oledCanvas = document.createElement('canvas');
  oledCanvas.width = 128;
  oledCanvas.height = 64;
  const octx = oledCanvas.getContext('2d')!;
  octx.fillStyle = '#020617';
  octx.fillRect(0, 0, 128, 64);
  octx.fillStyle = '#38bdf8';
  octx.font = 'bold 16px monospace';
  octx.fillText('JETBOT', 8, 22);
  octx.fillStyle = '#e2e8f0';
  octx.font = '13px monospace';
  octx.fillText('ID:0  READY', 8, 46);
  const oledTexture = new THREE.CanvasTexture(oledCanvas);
  oledTexture.colorSpace = THREE.SRGBColorSpace;

  const oledBezel = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.018, 0.0048), matteBlackMat);
  oledBezel.position.set(-0.012, 0.083, -0.056);
  oledBezel.rotation.x = -0.38;
  tiltGroup.add(oledBezel);
  const oledScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(0.031, 0.0135),
    new THREE.MeshBasicMaterial({ map: oledTexture }),
  );
  oledScreen.position.set(0, 0, 0.0026);
  oledBezel.add(oledScreen);

  // Clear red tactile power button + brushed bezel ring
  const btnCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.0074, 0.0080, 0.0052, 18), steelMat);
  btnCollar.position.set(0.025, 0.075, -0.056);
  tiltGroup.add(btnCollar);
  const powerBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.0048, 0.0048, 0.0082, 18), redButtonMat);
  powerBtn.position.set(0.025, 0.079, -0.056);
  tiltGroup.add(powerBtn);

  // ---------- 7. Front CSI Camera on Bright Metallic Green Bracket + White FFC Ribbon ----------
  const camFoot = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.0042, 0.019), brightGreenBracketMat);
  camFoot.position.set(0, 0.0748, -0.072);
  tiltGroup.add(camFoot);
  for (const fx of [-0.016, 0.016]) {
    const sc = screwTmpl.clone();
    sc.scale.setScalar(0.72);
    sc.position.set(fx, 0.0772, -0.072);
    tiltGroup.add(sc);
  }

  const camUpright = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.046, 0.004), brightGreenBracketMat);
  camUpright.position.set(0, 0.098, -0.0745);
  camUpright.rotation.x = 0.05;
  camUpright.castShadow = true;
  tiltGroup.add(camUpright);

  // Stiffening triangular gussets on bracket sides
  const gussetShape = new THREE.Shape();
  gussetShape.moveTo(0, 0);
  gussetShape.lineTo(0.014, 0);
  gussetShape.lineTo(0, 0.030);
  gussetShape.closePath();
  const gussetGeo = new THREE.ExtrudeGeometry(gussetShape, { depth: 0.003, bevelEnabled: false });
  gussetGeo.rotateY(-Math.PI / 2);
  for (const s of [-1, 1]) {
    const g = new THREE.Mesh(gussetGeo, brightGreenBracketMat);
    g.position.set(s * 0.018 + (s > 0 ? 0.0015 : -0.0015), 0.076, -0.0725);
    tiltGroup.add(g);
  }

  // IMX219 camera sensor PCB + 4 brass standoffs + tiny M2 screws
  const camPcb = new THREE.Mesh(
    new THREE.BoxGeometry(0.026, 0.025, 0.0038),
    new THREE.MeshStandardMaterial({ color: 0x166534, roughness: 0.48, metalness: 0.12 }),
  );
  camPcb.position.set(0, BOT_CONFIG.cameraHeightM, -BOT_CONFIG.cameraForwardOffsetM + 0.0028);
  tiltGroup.add(camPcb);

  for (const [cx, cy] of [[-0.010, 0.0095], [0.010, 0.0095], [-0.010, -0.0095], [0.010, -0.0095]]) {
    const cs = new THREE.Mesh(new THREE.CylinderGeometry(0.0015, 0.0015, 0.006, 6), steelMat);
    cs.rotation.x = Math.PI / 2;
    cs.position.set(cx, BOT_CONFIG.cameraHeightM + cy, -BOT_CONFIG.cameraForwardOffsetM + 0.0018);
    tiltGroup.add(cs);
  }

  // Stepped camera lens housing + knurled black focus ring + anti-reflective glass lens
  const camSquare = new THREE.Mesh(new THREE.BoxGeometry(0.017, 0.017, 0.006), matteBlackMat);
  camSquare.position.set(0, BOT_CONFIG.cameraHeightM, -BOT_CONFIG.cameraForwardOffsetM - 0.001);
  tiltGroup.add(camSquare);
  const camBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.0086, 0.0098, 0.011, 24), satinBlackMat);
  camBarrel.rotation.x = Math.PI / 2;
  camBarrel.position.set(0, BOT_CONFIG.cameraHeightM, -BOT_CONFIG.cameraForwardOffsetM - 0.007);
  tiltGroup.add(camBarrel);
  const focusRing = new THREE.Mesh(new THREE.TorusGeometry(0.0080, 0.0011, 10, 24), darkAluMat);
  focusRing.position.set(0, BOT_CONFIG.cameraHeightM, -BOT_CONFIG.cameraForwardOffsetM - 0.012);
  tiltGroup.add(focusRing);
  const glassLens = new THREE.Mesh(new THREE.SphereGeometry(0.0062, 18, 12), lensGlassMat);
  glassLens.scale.set(1, 1, 0.42);
  glassLens.position.set(0, BOT_CONFIG.cameraHeightM, -BOT_CONFIG.cameraForwardOffsetM - 0.0118);
  tiltGroup.add(glassLens);

  // Curved white 15-pin flat FFC CSI ribbon cable with copper conductor lines & blue stiffener tabs
  const ribCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, BOT_CONFIG.cameraHeightM - 0.012, -0.075),
    new THREE.Vector3(0, BOT_CONFIG.cameraHeightM - 0.022, -0.060),
    new THREE.Vector3(0, 0.094, -0.044),
    new THREE.Vector3(0, 0.092, -0.022),
  ]);
  const rSegs = 20;
  const rHW = 0.0082;
  const rVerts: number[] = [];
  const rUvs: number[] = [];
  const rIdx: number[] = [];
  for (let i = 0; i <= rSegs; i++) {
    const t = i / rSegs;
    const p = ribCurve.getPoint(t);
    rVerts.push(p.x - rHW, p.y, p.z, p.x + rHW, p.y, p.z);
    rUvs.push(0, t, 1, t);
    if (i < rSegs) {
      const a = i * 2;
      rIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const ffcGeo = new THREE.BufferGeometry();
  ffcGeo.setAttribute('position', new THREE.Float32BufferAttribute(rVerts, 3));
  ffcGeo.setAttribute('uv', new THREE.Float32BufferAttribute(rUvs, 2));
  ffcGeo.setIndex(rIdx);
  ffcGeo.computeVertexNormals();
  const ffcRibbon = new THREE.Mesh(ffcGeo, whiteRibbonMat);
  ffcRibbon.castShadow = true;
  tiltGroup.add(ffcRibbon);

  // Blue stiffener tabs & black ZIF latches
  const tabGeo = new THREE.BoxGeometry(0.0168, 0.0020, 0.0055);
  const camTab = new THREE.Mesh(tabGeo, blueUsbMat);
  camTab.position.set(0, BOT_CONFIG.cameraHeightM - 0.012, -0.074);
  tiltGroup.add(camTab);
  const nanoTab = new THREE.Mesh(tabGeo, blueUsbMat);
  nanoTab.position.set(0, 0.0925, -0.024);
  tiltGroup.add(nanoTab);

  // ---------- 8. Top Black Plate + Iconic Cylindrical RPLIDAR (with Side Motor & Dual Sensor Holes!) ----------
  const lpPostGeo = new THREE.CylinderGeometry(0.0038, 0.0038, 0.062, 6);
  const lpCoords: [number, number][] = [
    [-0.044, -0.032],
    [0.044, -0.032],
    [-0.044, 0.040],
    [0.044, 0.040],
  ];
  for (const [lx, lz] of lpCoords) {
    const post = new THREE.Mesh(lpPostGeo, brassMat);
    post.position.set(lx, 0.104, lz);
    post.castShadow = true;
    tiltGroup.add(post);

    const topSc = screwTmpl.clone();
    topSc.position.set(lx, 0.138, lz);
    tiltGroup.add(topSc);
  }

  // Rounded-rectangle matte black aluminum top mounting plate
  const tpShape = new THREE.Shape();
  const tpW = 0.054;
  const tpH = 0.049;
  const tr = 0.008;
  tpShape.moveTo(-tpW + tr, -tpH);
  tpShape.lineTo(tpW - tr, -tpH);
  tpShape.quadraticCurveTo(tpW, -tpH, tpW, -tpH + tr);
  tpShape.lineTo(tpW, tpH - tr);
  tpShape.quadraticCurveTo(tpW, tpH, tpW - tr, tpH);
  tpShape.lineTo(-tpW + tr, tpH);
  tpShape.quadraticCurveTo(-tpW, tpH, -tpW, tpH - tr);
  tpShape.lineTo(-tpW, -tpH + tr);
  tpShape.quadraticCurveTo(-tpW, -tpH, -tpW + tr, -tpH);
  const tpGeo = new THREE.ExtrudeGeometry(tpShape, {
    depth: 0.0046,
    bevelEnabled: true,
    bevelThickness: 0.0009,
    bevelSize: 0.0008,
    bevelSegments: 2,
  });
  tpGeo.rotateX(-Math.PI / 2);
  tpGeo.translate(0, -0.0023, 0);
  const lidarTopPlate = new THREE.Mesh(tpGeo, matteBlackMat);
  lidarTopPlate.position.set(0, 0.1355, 0.004);
  lidarTopPlate.castShadow = true;
  lidarTopPlate.receiveShadow = true;
  tiltGroup.add(lidarTopPlate);

  // Stationary RPLIDAR base drum
  const lidarBase = new THREE.Mesh(new THREE.CylinderGeometry(0.0345, 0.0365, 0.022, 36), satinBlackMat);
  lidarBase.position.set(0, 0.149, 0.004);
  lidarBase.castShadow = true;
  tiltGroup.add(lidarBase);

  // Iconic side-mounted RPLIDAR A1 spin motor + drive pulley + rubber O-ring belt (clear of base drum)
  const driveMotor = new THREE.Mesh(new THREE.CylinderGeometry(0.010, 0.010, 0.020, 20), brushedAluMat);
  driveMotor.position.set(0.044, 0.147, 0.025);
  driveMotor.castShadow = true;
  tiltGroup.add(driveMotor);
  const pulley = new THREE.Mesh(new THREE.CylinderGeometry(0.0056, 0.0056, 0.0055, 16), brassMat);
  pulley.position.set(0.044, 0.1595, 0.025);
  tiltGroup.add(pulley);
  const belt = new THREE.Mesh(new THREE.TorusGeometry(0.0265, 0.0012, 8, 36), matteBlackMat);
  belt.rotation.x = Math.PI / 2;
  belt.rotation.z = -0.45;
  belt.position.set(0.018, 0.1595, 0.013);
  belt.scale.set(1.26, 0.80, 1);
  tiltGroup.add(belt);

  // Rear cable strain-relief boot on RPLIDAR
  const lidarBoot = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.011, 0.014), matteBlackMat);
  lidarBoot.position.set(0, 0.144, 0.041);
  tiltGroup.add(lidarBoot);

  // Rotating RPLIDAR turret head with TWO deeply recessed optical sensor holes!
  const lidarTurret = new THREE.Group();
  lidarTurret.position.set(0, 0.168, 0.004);

  const turretDrum = new THREE.Mesh(new THREE.CylinderGeometry(0.0315, 0.0325, 0.0175, 36), matteBlackMat);
  turretDrum.castShadow = true;
  lidarTurret.add(turretDrum);

  // Machined brushed silver bezel ring on top of turret + 4 top micro-screws
  const capRing = new THREE.Mesh(new THREE.TorusGeometry(0.025, 0.0016, 10, 36), brushedAluMat);
  capRing.rotation.x = Math.PI / 2;
  capRing.position.y = 0.0088;
  lidarTurret.add(capRing);
  const capCenter = new THREE.Mesh(new THREE.CylinderGeometry(0.0235, 0.0235, 0.002, 28), satinBlackMat);
  capCenter.position.y = 0.0082;
  lidarTurret.add(capCenter);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const ms = screwTmpl.clone();
    ms.scale.setScalar(0.58);
    ms.position.set(Math.cos(a) * 0.017, 0.0089, Math.sin(a) * 0.017);
    lidarTurret.add(ms);
  }

  // Dual recessed cylindrical optical apertures (receiver = larger, laser emitter = smaller)
  const irOpticMat = new THREE.MeshStandardMaterial({
    color: 0x0ea5e9,
    emissive: 0x0369a1,
    emissiveIntensity: 0.72,
    roughness: 0.12,
    metalness: 0.45,
  });
  const laserRedMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0x991b1b,
    emissiveIntensity: 0.65,
    roughness: 0.15,
    metalness: 0.4,
  });

  const apertures: [number, number, THREE.Material][] = [
    [-0.0105, 0.0064, irOpticMat],
    [0.0105, 0.0046, laserRedMat],
  ];
  for (const [ax, ar, opticMat] of apertures) {
    const bezel = new THREE.Mesh(new THREE.CylinderGeometry(ar + 0.0018, ar + 0.0022, 0.0068, 20), darkAluMat);
    bezel.rotation.x = Math.PI / 2;
    bezel.position.set(ax, 0, -0.0288);
    lidarTurret.add(bezel);
    const cavity = new THREE.Mesh(new THREE.CylinderGeometry(ar, ar, 0.0074, 20), matteBlackMat);
    cavity.rotation.x = Math.PI / 2;
    cavity.position.set(ax, 0, -0.0294);
    lidarTurret.add(cavity);
    const optic = new THREE.Mesh(new THREE.CylinderGeometry(ar * 0.72, ar * 0.72, 0.003, 18), opticMat);
    optic.rotation.x = Math.PI / 2;
    optic.position.set(ax, 0, -0.0315);
    lidarTurret.add(optic);
  }
  tiltGroup.add(lidarTurret);

  // ---------- 9. Two Articulated Long Black WiFi Dipole Antennas (RP-SMA Brass Bulkheads) ----------
  for (const side of [-1, 1]) {
    const washer = new THREE.Mesh(new THREE.CylinderGeometry(0.0068, 0.0068, 0.0018, 16), steelMat);
    washer.position.set(side * 0.058, 0.0728, 0.054);
    tiltGroup.add(washer);

    const smaNut = new THREE.Mesh(new THREE.CylinderGeometry(0.0052, 0.0052, 0.009, 6), brassMat);
    smaNut.position.set(side * 0.058, 0.0775, 0.054);
    tiltGroup.add(smaNut);

    const antGroup = new THREE.Group();
    antGroup.position.set(side * 0.058, 0.082, 0.054);
    antGroup.rotation.z = -side * 0.08;
    antGroup.rotation.x = -0.05;

    const knuckle = new THREE.Mesh(new THREE.BoxGeometry(0.0086, 0.017, 0.0092), matteBlackMat);
    knuckle.position.y = 0.0085;
    antGroup.add(knuckle);

    const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.0020, 0.0020, 0.011, 10), steelMat);
    pin.rotation.z = Math.PI / 2;
    pin.position.y = 0.0125;
    antGroup.add(pin);

    // Tapered ribbed grip collar
    for (let k = 0; k < 3; k++) {
      const rib = new THREE.Mesh(new THREE.CylinderGeometry(0.0048, 0.0050, 0.004, 14), satinBlackMat);
      rib.position.y = 0.021 + k * 0.0055;
      antGroup.add(rib);
    }

    // Long slender matte rubber dipole mast (0.145 m)
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.0029, 0.0043, 0.145, 16), matteBlackMat);
    mast.position.y = 0.106;
    mast.castShadow = true;
    antGroup.add(mast);

    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.0029, 12, 8), matteBlackMat);
    tip.position.y = 0.1785;
    antGroup.add(tip);

    tiltGroup.add(antGroup);

    // Thin black coax pigtail wire routed from RP-SMA base under upper plate to Jetson WiFi card
    addCable(
      tiltGroup,
      [[side * 0.058, 0.070, 0.054], [side * 0.044, 0.068, 0.040], [side * 0.022, 0.088, 0.018]],
      0x18181b,
      0.00095,
    );
  }

  // ---------- 10. Visible Power, Serial & I2C Jumper Cables ----------
  // Battery -> Waveshare green screw terminal (thick red & black silicone)
  addCable(tiltGroup, [[0.026, 0.046, 0.054], [0.052, 0.058, 0.044], [0.042, 0.082, 0.024]], 0xdc2626, 0.0019);
  addCable(tiltGroup, [[0.020, 0.046, 0.056], [0.048, 0.056, 0.048], [0.040, 0.082, 0.018]], 0x111317, 0.0019);
  // RPLIDAR serial USB cable curving down cleanly into rear Jetson Nano USB 3.0 port
  addCable(tiltGroup, [[0, 0.144, 0.046], [-0.018, 0.128, 0.056], [-0.026, 0.106, 0.048], [-0.024, 0.102, 0.036]], 0x111317, 0.0022);
  addCable(tiltGroup, [[0.005, 0.144, 0.046], [-0.012, 0.126, 0.054], [-0.018, 0.104, 0.046], [-0.022, 0.101, 0.035]], 0xdc2626, 0.0011);
  // I2C OLED jumper wires (yellow, blue, red, black)
  addCable(tiltGroup, [[-0.041, 0.085, -0.015], [-0.036, 0.088, -0.036], [-0.024, 0.084, -0.052]], 0xeab308, 0.0010);
  addCable(tiltGroup, [[-0.041, 0.084, -0.010], [-0.034, 0.086, -0.034], [-0.021, 0.082, -0.052]], 0x3b82f6, 0.0010);
  addCable(tiltGroup, [[-0.041, 0.082, -0.005], [-0.032, 0.084, -0.032], [-0.018, 0.080, -0.052]], 0xdc2626, 0.0010);

  // Subtle status LED on deck front-left
  const statusLedMat = new THREE.MeshStandardMaterial({
    color: 0x22c55e,
    emissive: 0x16a34a,
    emissiveIntensity: 0.78,
    roughness: 0.3,
  });
  const statusLed = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.0038, 0.005), statusLedMat);
  statusLed.position.set(-0.042, 0.075, -0.052);
  tiltGroup.add(statusLed);

  // Accurate optical sensor nodes inside tiltGroup
  const cameraNode = new THREE.Object3D();
  cameraNode.position.set(
    0,
    BOT_CONFIG.cameraHeightM,
    -BOT_CONFIG.cameraForwardOffsetM - 0.013,
  );
  tiltGroup.add(cameraNode);

  const lidarNode = new THREE.Object3D();
  lidarNode.position.set(0, BOT_CONFIG.lidarHeightM, -BOT_CONFIG.lidarForwardOffsetM);
  tiltGroup.add(lidarNode);

  return {
    root,
    tiltGroup,
    leftWheel,
    rightWheel,
    lidarTurret,
    fanBlades,
    cameraNode,
    lidarNode,
    statusLedMat,
    oledCanvas,
    oledTexture,
  };
}
