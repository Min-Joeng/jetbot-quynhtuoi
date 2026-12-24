import * as THREE from 'three';
import { TagId } from './apriltagConfig';

// Official AprilRobotics tag36h11 36-bit payload codes for IDs 0..3
const TAG36H11_CODES: Record<TagId, bigint> = {
  0: 0x0000000d7e00984bn,
  1: 0x0000000dda664ca7n,
  2: 0x0000000dc4a1c821n,
  3: 0x0000000e17b470e9n,
};

export function createTag36h11Texture(
  id: TagId,
  maxAnisotropy = 4,
): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const cells = 10;
  const code = TAG36H11_CODES[id];

  // Fill outer white quiet zone
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, size, size);

  for (let row = 0; row < cells; row++) {
    for (let col = 0; col < cells; col++) {
      let isWhite = true;

      if (row === 0 || row === cells - 1 || col === 0 || col === cells - 1) {
        // Outer 1-cell white quiet border
        isWhite = true;
      } else if (row === 1 || row === cells - 2 || col === 1 || col === cells - 2) {
        // 8x8 black fiducial border (exact 0.15 m in 3D space)
        isWhite = false;
      } else {
        // 6x6 inner data payload (36 bits)
        const r = row - 2;
        const c = col - 2;
        const bitIndex = 35 - (r * 6 + c);
        isWhite = ((code >> BigInt(bitIndex)) & 1n) === 1n;
      }

      if (!isWhite) {
        const x0 = Math.floor((col * size) / cells);
        const y0 = Math.floor((row * size) / cells);
        const x1 = Math.ceil(((col + 1) * size) / cells);
        const y1 = Math.ceil(((row + 1) * size) / cells);
        ctx.fillStyle = '#09090b';
        ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
      }
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.anisotropy = maxAnisotropy;
  texture.needsUpdate = true;
  return texture;
}

export function createTagBaseLabelTexture(id: TagId): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 0, 256, 128);

  ctx.fillStyle = id === 3 ? '#f59e0b' : '#e2e8f0';
  ctx.font = '700 44px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(id === 3 ? `ID ${id} · ĐÍCH` : `ID ${id}`, 128, 64);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

export function createFloorGridTexture(maxAnisotropy = 4): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Clean neutral matte robotics lab floor
  ctx.fillStyle = '#d3d7de';
  ctx.fillRect(0, 0, size, size);

  // Very subtle architectural stone/epoxy grain
  for (let i = 0; i < 9000; i++) {
    const x = Math.abs((Math.sin(i * 12.9898) * 43758.5453) % 1) * size;
    const y = Math.abs((Math.sin(i * 78.233) * 19341.1234) % 1) * size;
    ctx.fillStyle =
      i % 2 === 0 ? 'rgba(255,255,255,0.06)' : 'rgba(30,41,59,0.03)';
    ctx.fillRect(x, y, 2, 2);
  }

  // Faint minimalist tile seams (6 large 0.40 m tiles across 2.40 m floor)
  const tiles = 6;
  ctx.strokeStyle = 'rgba(30, 41, 59, 0.055)';
  ctx.lineWidth = 1.5;

  for (let i = 0; i <= tiles; i++) {
    const p = Math.round((i * size) / tiles);
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAnisotropy;
  texture.needsUpdate = true;
  return texture;
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(
    size / 2,
    size / 2,
    size * 0.08,
    size / 2,
    size / 2,
    size * 0.48,
  );
  grad.addColorStop(0, 'rgba(2, 6, 23, 0.42)');
  grad.addColorStop(0.6, 'rgba(2, 6, 23, 0.16)');
  grad.addColorStop(1, 'rgba(2, 6, 23, 0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}
