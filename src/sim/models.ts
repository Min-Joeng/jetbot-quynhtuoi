import * as THREE from 'three';
import {
  ObstacleInitialConfig,
  TAG_CARD_SIZE_M,
  TAG_CENTER_Y_M,
  TagId,
} from './apriltagConfig';
import {
  createContactShadowTexture,
  createTag36h11Texture,
  createTagBaseLabelTexture,
} from './tag36h11Textures';

export { createJetBotModel, type JetBotParts } from './jetbotModel';

export interface TagStation {
  id: TagId;
  group: THREE.Group;
  tagPlane: THREE.Mesh;
  hitProxy: THREE.Mesh;
  highlightRing: THREE.Mesh;
}

export interface ObstacleItem {
  id: string;
  group: THREE.Group;
  solidMesh: THREE.Mesh;
  hitProxy: THREE.Mesh;
  halfW: number;
  halfD: number;
}

export function createAprilTagStation(
  id: TagId,
  maxAnisotropy: number,
  shadowTex: THREE.CanvasTexture,
): TagStation {
  const group = new THREE.Group();
  group.name = `apriltag-${id}`;

  const baseMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.55,
    metalness: 0.45,
  });
  const postMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.28,
    metalness: 0.82,
  });
  const backingMat = new THREE.MeshStandardMaterial({
    color: 0xf1f5f9,
    roughness: 0.75,
    metalness: 0.05,
  });

  // Contact shadow
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(0.22, 0.22),
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.42,
    }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.002;
  group.add(shadow);

  // Base plate flush on terrain surface
  const basePlate = new THREE.Mesh(
    new THREE.BoxGeometry(0.15, 0.014, 0.09),
    baseMat,
  );
  basePlate.position.set(0, 0.005, 0);
  basePlate.castShadow = true;
  basePlate.receiveShadow = true;
  group.add(basePlate);

  // Label plate on base top
  const labelTex = createTagBaseLabelTexture(id);
  const labelMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(0.11, 0.055),
    new THREE.MeshBasicMaterial({ map: labelTex }),
  );
  labelMesh.rotation.x = -Math.PI / 2;
  labelMesh.position.set(0, 0.0125, 0.012);
  group.add(labelMesh);

  // Upright post
  const post = new THREE.Mesh(
    new THREE.BoxGeometry(0.018, TAG_CENTER_Y_M + 0.03, 0.016),
    postMat,
  );
  post.position.set(0, (TAG_CENTER_Y_M + 0.03) / 2, -0.016);
  post.castShadow = true;
  group.add(post);

  // Rigid card backing
  const cardDepth = 0.008;
  const backing = new THREE.Mesh(
    new THREE.BoxGeometry(TAG_CARD_SIZE_M, TAG_CARD_SIZE_M, cardDepth),
    backingMat,
  );
  backing.position.set(0, TAG_CENTER_Y_M, -0.004);
  backing.castShadow = true;
  backing.receiveShadow = true;
  group.add(backing);

  // Front AprilTag face (0.1875 m card with exact 0.15 m inner black square)
  const tagTex = createTag36h11Texture(id, maxAnisotropy);
  const tagPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(TAG_CARD_SIZE_M, TAG_CARD_SIZE_M),
    new THREE.MeshStandardMaterial({
      map: tagTex,
      roughness: 0.72,
      metalness: 0.0,
    }),
  );
  tagPlane.position.set(0, TAG_CENTER_Y_M, 0.0005);
  group.add(tagPlane);

  // Subtle floor ring indicating current active target
  const highlightRing = new THREE.Mesh(
    new THREE.RingGeometry(0.105, 0.122, 32),
    new THREE.MeshBasicMaterial({
      color: id === 3 ? 0xf59e0b : 0x0ea5e9,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
    }),
  );
  highlightRing.rotation.x = -Math.PI / 2;
  highlightRing.position.y = 0.005;
  highlightRing.visible = false;
  group.add(highlightRing);

  // Simplified invisible drag proxy for fast pointer raycasting
  const hitProxy = new THREE.Mesh(
    new THREE.BoxGeometry(0.22, 0.25, 0.16),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  hitProxy.position.set(0, 0.12, 0);
  hitProxy.userData = { dragKind: 'tag', tagId: id };
  group.add(hitProxy);

  return { id, group, tagPlane, hitProxy, highlightRing };
}

export function createObstacleModel(
  cfg: ObstacleInitialConfig,
  shadowTex: THREE.CanvasTexture,
): ObstacleItem {
  const group = new THREE.Group();
  group.name = cfg.id;
  group.position.set(cfg.x, 0, cfg.z);

  const rubberPadMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.85,
    metalness: 0.1,
  });
  const isDynamic = cfg.id.startsWith('dyn-');
  const blockMat = new THREE.MeshStandardMaterial({
    color: isDynamic ? 0xdc2626 : 0xd97706,
    roughness: 0.52,
    metalness: 0.16,
  });
  const capMat = new THREE.MeshStandardMaterial({
    color: 0x475569,
    roughness: 0.38,
    metalness: 0.55,
  });

  // Contact shadow
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(cfg.width + 0.08, cfg.depth + 0.08),
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.45,
    }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.003;
  group.add(shadow);

  // Bottom rubber skirt flush on terrain
  const basePad = new THREE.Mesh(
    new THREE.BoxGeometry(cfg.width + 0.01, 0.018, cfg.depth + 0.01),
    rubberPadMat,
  );
  basePad.position.y = 0.005;
  basePad.castShadow = true;
  basePad.receiveShadow = true;
  group.add(basePad);

  // Main solid obstacle body (blocks camera raycast and LIDAR)
  const solidMesh = new THREE.Mesh(
    new THREE.BoxGeometry(cfg.width, cfg.height - 0.026, cfg.depth),
    blockMat,
  );
  solidMesh.position.y = 0.014 + (cfg.height - 0.026) / 2;
  solidMesh.castShadow = true;
  solidMesh.receiveShadow = true;
  group.add(solidMesh);

  // Top metallic trim cap
  const topCap = new THREE.Mesh(
    new THREE.BoxGeometry(cfg.width - 0.012, 0.012, cfg.depth - 0.012),
    capMat,
  );
  topCap.position.y = cfg.height - 0.006;
  topCap.castShadow = true;
  group.add(topCap);

  // Invisible drag proxy
  const hitProxy = new THREE.Mesh(
    new THREE.BoxGeometry(cfg.width + 0.04, cfg.height + 0.04, cfg.depth + 0.04),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  hitProxy.position.y = cfg.height / 2;
  hitProxy.userData = { dragKind: 'obstacle', obstacleId: cfg.id };
  group.add(hitProxy);

  return {
    id: cfg.id,
    group,
    solidMesh,
    hitProxy,
    halfW: cfg.width / 2,
    halfD: cfg.depth / 2,
  };
}

export function createLabRoom(scene: THREE.Scene): {
  shadowTex: THREE.CanvasTexture;
} {
  const shadowTex = createContactShadowTexture();

  // Extended lab room floor & walls sized for largest terrain map (open-track 3.6 x 2.8 m)
  const roomFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(24, 24),
    new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.9,
      metalness: 0.05,
    }),
  );
  roomFloor.rotation.x = -Math.PI / 2;
  roomFloor.position.y = -0.74;
  roomFloor.receiveShadow = true;
  scene.add(roomFloor);

  const roomWallMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.88,
    metalness: 0.05,
  });
  const roomHalf = 4.2;
  const roomWallH = 3.0;
  const roomWalls: [number, number, number, number][] = [
    [0, -roomHalf, roomHalf * 2, 0.08],
    [0, roomHalf, roomHalf * 2, 0.08],
    [-roomHalf, 0, 0.08, roomHalf * 2],
    [roomHalf, 0, 0.08, roomHalf * 2],
  ];
  for (const [rx, rz, rw, rd] of roomWalls) {
    const rwMesh = new THREE.Mesh(
      new THREE.BoxGeometry(rw, roomWallH, rd),
      roomWallMat,
    );
    rwMesh.position.set(rx, -0.74 + roomWallH / 2, rz);
    rwMesh.receiveShadow = true;
    scene.add(rwMesh);
  }

  return { shadowTex };
}
