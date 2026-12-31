import * as THREE from 'three';

function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export interface ProceduralTextures {
  groundAlbedo: THREE.CanvasTexture;
  groundRoughness: THREE.CanvasTexture;
  hullMetal: THREE.CanvasTexture;
  fortressArmor: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  glowSprite: THREE.CanvasTexture;
  dispose: () => void;
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextures {
  const rand = seededRandom(42819);

  // 1. Lush emerald / ochre terrain micro-grain & subtle Nazca ruin etchings
  const groundCanvas = document.createElement('canvas');
  groundCanvas.width = 512;
  groundCanvas.height = 512;
  const gCtx = groundCanvas.getContext('2d')!;
  gCtx.fillStyle = '#536e45';
  gCtx.fillRect(0, 0, 512, 512);

  // Organic layered moss & meadow patches
  for (let i = 0; i < 650; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const r = 8 + rand() * 34;
    const shade = rand();
    if (shade < 0.35) {
      gCtx.fillStyle = `rgba(60, 88, 52, ${0.14 + rand() * 0.14})`;
    } else if (shade < 0.72) {
      gCtx.fillStyle = `rgba(104, 126, 74, ${0.1 + rand() * 0.14})`;
    } else {
      gCtx.fillStyle = `rgba(148, 134, 96, ${0.09 + rand() * 0.1})`;
    }
    gCtx.beginPath();
    gCtx.arc(x, y, r, 0, Math.PI * 2);
    gCtx.fill();
  }

  // Subtle carved stone gridlines / ancient lines
  gCtx.strokeStyle = 'rgba(218, 206, 172, 0.14)';
  gCtx.lineWidth = 2;
  for (let i = 0; i < 8; i++) {
    const p = i * 64 + 32;
    gCtx.beginPath();
    gCtx.moveTo(p, 0);
    gCtx.lineTo(p, 512);
    gCtx.stroke();
    gCtx.beginPath();
    gCtx.moveTo(0, p);
    gCtx.lineTo(512, p);
    gCtx.stroke();
  }

  const groundAlbedo = new THREE.CanvasTexture(groundCanvas);
  groundAlbedo.wrapS = THREE.RepeatWrapping;
  groundAlbedo.wrapT = THREE.RepeatWrapping;
  groundAlbedo.repeat.set(3, 6);
  groundAlbedo.colorSpace = THREE.SRGBColorSpace;
  groundAlbedo.anisotropy = maxAnisotropy;

  // 2. Ground roughness map (linear)
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = 256;
  roughCanvas.height = 256;
  const rCtx = roughCanvas.getContext('2d')!;
  rCtx.fillStyle = '#cfcfcf';
  rCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 360; i++) {
    const v = Math.floor(175 + rand() * 75);
    rCtx.fillStyle = `rgb(${v},${v},${v})`;
    rCtx.beginPath();
    rCtx.arc(rand() * 256, rand() * 256, 4 + rand() * 18, 0, Math.PI * 2);
    rCtx.fill();
  }
  const groundRoughness = new THREE.CanvasTexture(roughCanvas);
  groundRoughness.wrapS = THREE.RepeatWrapping;
  groundRoughness.wrapT = THREE.RepeatWrapping;
  groundRoughness.repeat.set(3, 6);
  groundRoughness.anisotropy = maxAnisotropy;

  // 3. Brushed aerospace hull plate texture
  const hullCanvas = document.createElement('canvas');
  hullCanvas.width = 256;
  hullCanvas.height = 256;
  const hCtx = hullCanvas.getContext('2d')!;
  hCtx.fillStyle = '#e7edf5';
  hCtx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 2) {
    const alpha = 0.02 + rand() * 0.05;
    hCtx.fillStyle = rand() > 0.5 ? `rgba(255,255,255,${alpha})` : `rgba(80,100,130,${alpha})`;
    hCtx.fillRect(0, y, 256, 1);
  }
  hCtx.strokeStyle = 'rgba(70, 92, 120, 0.25)';
  hCtx.lineWidth = 2;
  hCtx.strokeRect(12, 12, 232, 232);
  hCtx.beginPath();
  hCtx.moveTo(128, 0);
  hCtx.lineTo(128, 256);
  hCtx.moveTo(0, 128);
  hCtx.lineTo(256, 128);
  hCtx.stroke();

  const hullMetal = new THREE.CanvasTexture(hullCanvas);
  hullMetal.colorSpace = THREE.SRGBColorSpace;
  hullMetal.anisotropy = maxAnisotropy;

  // 4. Fortress dark hexagonal armor deck
  const fortCanvas = document.createElement('canvas');
  fortCanvas.width = 256;
  fortCanvas.height = 256;
  const fCtx = fortCanvas.getContext('2d')!;
  fCtx.fillStyle = '#2c3442';
  fCtx.fillRect(0, 0, 256, 256);
  fCtx.strokeStyle = 'rgba(130, 155, 190, 0.35)';
  fCtx.lineWidth = 2;
  const hexR = 24;
  for (let row = -1; row < 10; row++) {
    for (let col = -1; col < 10; col++) {
      const cx = col * hexR * 1.5;
      const cy = row * hexR * Math.sqrt(3) + (col % 2 ? (hexR * Math.sqrt(3)) / 2 : 0);
      fCtx.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = (Math.PI / 3) * k;
        const px = cx + Math.cos(a) * hexR;
        const py = cy + Math.sin(a) * hexR;
        if (k === 0) fCtx.moveTo(px, py);
        else fCtx.lineTo(px, py);
      }
      fCtx.closePath();
      fCtx.fillStyle = rand() > 0.65 ? '#364152' : '#262e3a';
      fCtx.fill();
      fCtx.stroke();
    }
  }
  const fortressArmor = new THREE.CanvasTexture(fortCanvas);
  fortressArmor.wrapS = THREE.RepeatWrapping;
  fortressArmor.wrapT = THREE.RepeatWrapping;
  fortressArmor.repeat.set(2, 2);
  fortressArmor.colorSpace = THREE.SRGBColorSpace;
  fortressArmor.anisotropy = maxAnisotropy;

  // 5. Soft radial contact shadow
  const shCanvas = document.createElement('canvas');
  shCanvas.width = 128;
  shCanvas.height = 128;
  const sCtx = shCanvas.getContext('2d')!;
  const shGrad = sCtx.createRadialGradient(64, 64, 6, 64, 64, 60);
  shGrad.addColorStop(0, 'rgba(6, 12, 18, 0.72)');
  shGrad.addColorStop(0.55, 'rgba(6, 12, 18, 0.34)');
  shGrad.addColorStop(1, 'rgba(6, 12, 18, 0)');
  sCtx.fillStyle = shGrad;
  sCtx.fillRect(0, 0, 128, 128);
  const contactShadow = new THREE.CanvasTexture(shCanvas);

  // 6. Soft additive glow sprite for muzzle flashes & engine flares
  const glCanvas = document.createElement('canvas');
  glCanvas.width = 128;
  glCanvas.height = 128;
  const glCtx = glCanvas.getContext('2d')!;
  const glGrad = glCtx.createRadialGradient(64, 64, 2, 64, 64, 62);
  glGrad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  glGrad.addColorStop(0.28, 'rgba(255, 220, 160, 0.8)');
  glGrad.addColorStop(0.65, 'rgba(255, 120, 40, 0.25)');
  glGrad.addColorStop(1, 'rgba(255, 60, 10, 0)');
  glCtx.fillStyle = glGrad;
  glCtx.fillRect(0, 0, 128, 128);
  const glowSprite = new THREE.CanvasTexture(glCanvas);
  glowSprite.colorSpace = THREE.SRGBColorSpace;

  return {
    groundAlbedo,
    groundRoughness,
    hullMetal,
    fortressArmor,
    contactShadow,
    glowSprite,
    dispose: () => {
      groundAlbedo.dispose();
      groundRoughness.dispose();
      hullMetal.dispose();
      fortressArmor.dispose();
      contactShadow.dispose();
      glowSprite.dispose();
    },
  };
}
