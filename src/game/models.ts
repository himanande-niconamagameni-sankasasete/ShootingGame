import * as THREE from 'three';
import { ProceduralTextures } from './textures';

export interface PlayerRig {
  group: THREE.Group;
  leftFlame: THREE.Mesh;
  rightFlame: THREE.Mesh;
  shieldMesh: THREE.Mesh;
}

export interface FortressRig {
  group: THREE.Group;
  outerRing: THREE.Mesh;
  coreMesh: THREE.Mesh;
  coreMaterial: THREE.MeshStandardMaterial;
  shutterGroup: THREE.Group;
  batteries: Array<{
    mesh: THREE.Group;
    domeMat: THREE.MeshStandardMaterial;
    offset: THREE.Vector3;
    hp: number;
    maxHp: number;
    alive: boolean;
    fireCooldown: number;
  }>;
}

// Helper to create beveled swept wing shape
function createWingGeometry(): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0.45);
  shape.lineTo(1.75, -0.55);
  shape.lineTo(1.62, -0.95);
  shape.lineTo(0.45, -0.62);
  shape.lineTo(0, -0.78);
  shape.lineTo(-0.45, -0.62);
  shape.lineTo(-1.62, -0.95);
  shape.lineTo(-1.75, -0.55);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.14,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.04,
    bevelSegments: 2,
  });
  geo.rotateX(Math.PI / 2);
  geo.translate(0, 0.07, 0);
  geo.computeVertexNormals();
  return geo;
}

export function createPlayerModel(textures: ProceduralTextures): PlayerRig {
  const group = new THREE.Group();

  const hullMat = new THREE.MeshPhysicalMaterial({
    color: 0xf4f7fb,
    map: textures.hullMetal,
    metalness: 0.35,
    roughness: 0.28,
    clearcoat: 0.85,
    clearcoatRoughness: 0.12,
  });

  const cobaltMat = new THREE.MeshStandardMaterial({
    color: 0x1d4ed8,
    metalness: 0.72,
    roughness: 0.26,
  });

  const crimsonMat = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    metalness: 0.45,
    roughness: 0.38,
  });

  const darkAlloyMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    metalness: 0.85,
    roughness: 0.34,
  });

  const canopyMat = new THREE.MeshPhysicalMaterial({
    color: 0x38bdf8,
    metalness: 0.15,
    roughness: 0.08,
    clearcoat: 1.0,
    emissive: 0x0c4a6e,
    emissiveIntensity: 0.55,
  });

  // Main swept delta wings
  const wings = new THREE.Mesh(createWingGeometry(), hullMat);
  wings.castShadow = true;
  wings.position.y = 0;
  group.add(wings);

  // Forward fuselage spine
  const noseGeo = new THREE.ConeGeometry(0.42, 2.55, 6);
  noseGeo.rotateX(-Math.PI / 2);
  noseGeo.scale(1.1, 0.58, 1);
  const nose = new THREE.Mesh(noseGeo, hullMat);
  nose.position.set(0, 0.1, -0.55);
  nose.castShadow = true;
  group.add(nose);

  // Twin crimson nose strakes (classic Solvalou visual nod)
  const strakeGeo = new THREE.BoxGeometry(0.14, 0.12, 1.35);
  const leftStrake = new THREE.Mesh(strakeGeo, crimsonMat);
  leftStrake.position.set(-0.62, 0.08, -0.25);
  leftStrake.rotation.y = 0.22;
  const rightStrake = new THREE.Mesh(strakeGeo, crimsonMat);
  rightStrake.position.set(0.62, 0.08, -0.25);
  rightStrake.rotation.y = -0.22;
  group.add(leftStrake, rightStrake);

  // Cobalt dorsal wing fairings
  const fairingGeo = new THREE.BoxGeometry(0.32, 0.16, 1.05);
  const leftFairing = new THREE.Mesh(fairingGeo, cobaltMat);
  leftFairing.position.set(-0.98, 0.12, 0.28);
  leftFairing.rotation.y = 0.18;
  const rightFairing = new THREE.Mesh(fairingGeo, cobaltMat);
  rightFairing.position.set(0.98, 0.12, 0.28);
  rightFairing.rotation.y = -0.18;
  group.add(leftFairing, rightFairing);

  // Vertical twin tail fins
  const finGeo = new THREE.BoxGeometry(0.08, 0.58, 0.72);
  const leftFin = new THREE.Mesh(finGeo, cobaltMat);
  leftFin.position.set(-1.12, 0.34, 0.58);
  leftFin.rotation.z = 0.28;
  const rightFin = new THREE.Mesh(finGeo, cobaltMat);
  rightFin.position.set(1.12, 0.34, 0.58);
  rightFin.rotation.z = -0.28;
  group.add(leftFin, rightFin);

  // Bubble canopy
  const canopyGeo = new THREE.SphereGeometry(0.28, 16, 12);
  canopyGeo.scale(0.92, 0.65, 1.85);
  const canopy = new THREE.Mesh(canopyGeo, canopyMat);
  canopy.position.set(0, 0.28, -0.18);
  group.add(canopy);

  // Twin engine pods & nozzles
  const nozzleGeo = new THREE.CylinderGeometry(0.2, 0.24, 0.45, 12);
  nozzleGeo.rotateX(Math.PI / 2);
  const leftNozzle = new THREE.Mesh(nozzleGeo, darkAlloyMat);
  leftNozzle.position.set(-0.34, 0.04, 0.88);
  const rightNozzle = new THREE.Mesh(nozzleGeo, darkAlloyMat);
  rightNozzle.position.set(0.34, 0.04, 0.88);
  group.add(leftNozzle, rightNozzle);

  // Glowing plasma afterburner cones
  const flameGeo = new THREE.ConeGeometry(0.16, 1.05, 10);
  flameGeo.rotateX(Math.PI / 2);
  flameGeo.translate(0, 0, 0.52);
  const flameMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const leftFlame = new THREE.Mesh(flameGeo, flameMat);
  leftFlame.position.set(-0.34, 0.04, 1.08);
  const rightFlame = new THREE.Mesh(flameGeo, flameMat);
  rightFlame.position.set(0.34, 0.04, 1.08);
  group.add(leftFlame, rightFlame);

  // Invulnerability energy shield (hidden normally)
  const shieldGeo = new THREE.SphereGeometry(1.95, 18, 14);
  shieldGeo.scale(1.05, 0.55, 1.05);
  const shieldMat = new THREE.MeshBasicMaterial({
    color: 0x60a5fa,
    transparent: true,
    opacity: 0,
    wireframe: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const shieldMesh = new THREE.Mesh(shieldGeo, shieldMat);
  group.add(shieldMesh);

  return { group, leftFlame, rightFlame, shieldMesh };
}

export function createToroidModel(): THREE.Group {
  const group = new THREE.Group();

  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    metalness: 0.92,
    roughness: 0.16,
  });
  const coreMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xd97706,
    emissiveIntensity: 1.15,
    metalness: 0.2,
    roughness: 0.4,
  });
  const finMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    metalness: 0.8,
    roughness: 0.35,
  });

  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.88, 0.24, 10, 20), chromeMat);
  ring.rotation.x = Math.PI / 2;
  ring.castShadow = true;
  group.add(ring);

  const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), coreMat);
  group.add(core);

  // 4 stabilizer blades
  const bladeGeo = new THREE.BoxGeometry(0.28, 0.14, 0.55);
  for (let i = 0; i < 4; i++) {
    const a = (Math.PI / 2) * i;
    const blade = new THREE.Mesh(bladeGeo, finMat);
    blade.position.set(Math.cos(a) * 1.05, 0, Math.sin(a) * 1.05);
    blade.rotation.y = -a + Math.PI / 2;
    group.add(blade);
  }
  return group;
}

export function createInterceptorModel(): THREE.Group {
  const group = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    metalness: 0.82,
    roughness: 0.26,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: 0x991b1b,
    metalness: 0.45,
    roughness: 0.48,
  });
  const eyeMat = new THREE.MeshStandardMaterial({
    color: 0xf43f5e,
    emissive: 0xe11d48,
    emissiveIntensity: 1.5,
    roughness: 0.2,
  });

  const fuselage = new THREE.Mesh(new THREE.ConeGeometry(0.55, 2.1, 4), bodyMat);
  fuselage.rotation.x = Math.PI / 2;
  fuselage.scale.set(1.2, 1, 0.55);
  fuselage.castShadow = true;
  group.add(fuselage);

  const wing = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.12, 0.65), accentMat);
  wing.position.set(0, 0, -0.2);
  wing.castShadow = true;
  group.add(wing);

  const leftTip = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 0.95), bodyMat);
  leftTip.position.set(-1.22, 0, 0.05);
  const rightTip = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 0.95), bodyMat);
  rightTip.position.set(1.22, 0, 0.05);
  group.add(leftTip, rightTip);

  const sensor = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 8), eyeMat);
  sensor.position.set(0, 0.16, 0.25);
  group.add(sensor);

  return group;
}

export function createMonolithSlabModel(): THREE.Group {
  // Indestructible spinning metal plate (Bacura-inspired)
  const group = new THREE.Group();

  const slabMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    metalness: 0.95,
    roughness: 0.15,
  });
  const edgeMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    metalness: 0.85,
    roughness: 0.42,
  });

  const plate = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.26, 1.4), slabMat);
  plate.castShadow = true;
  group.add(plate);

  const rim = new THREE.Mesh(new THREE.BoxGeometry(2.38, 0.12, 1.58), edgeMat);
  group.add(rim);

  const core = new THREE.Mesh(
    new THREE.CylinderGeometry(0.32, 0.32, 0.32, 6),
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 0.9,
      roughness: 0.2,
    })
  );
  group.add(core);

  return group;
}

export function createTurretModel(textures: ProceduralTextures): THREE.Group {
  // Ground artillery bunker (Logram-inspired) — pivoted at y = 0
  const group = new THREE.Group();

  const baseMat = new THREE.MeshStandardMaterial({
    color: 0x64748b,
    roughness: 0.85,
    metalness: 0.12,
  });
  const domeMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    map: textures.hullMetal,
    metalness: 0.65,
    roughness: 0.3,
  });
  const coreMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0xdc2626,
    emissiveIntensity: 1.4,
    roughness: 0.22,
  });

  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(1.42, 1.68, 0.65, 8), baseMat);
  plinth.position.y = 0.32;
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  group.add(plinth);

  const ring = new THREE.Mesh(new THREE.CylinderGeometry(1.18, 1.24, 0.22, 8), coreMat);
  ring.position.y = 0.68;
  group.add(ring);

  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.95, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), domeMat);
  dome.position.y = 0.72;
  dome.castShadow = true;
  group.add(dome);

  const emitter = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 8), coreMat);
  emitter.position.set(0, 1.55, 0);
  group.add(emitter);

  return group;
}

export function createTankModel(): THREE.Group {
  // Armored ground tank (Derota/Domogram-inspired) — pivoted at y = 0
  const group = new THREE.Group();

  const trackMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.82,
    metalness: 0.25,
  });
  const armorMat = new THREE.MeshStandardMaterial({
    color: 0xd97706,
    metalness: 0.45,
    roughness: 0.42,
  });
  const gunMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    metalness: 0.85,
    roughness: 0.25,
  });

  const leftTrack = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.55, 2.35), trackMat);
  leftTrack.position.set(-0.78, 0.28, 0);
  leftTrack.castShadow = true;
  const rightTrack = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.55, 2.35), trackMat);
  rightTrack.position.set(0.78, 0.28, 0);
  rightTrack.castShadow = true;
  group.add(leftTrack, rightTrack);

  const hull = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.62, 1.95), armorMat);
  hull.position.set(0, 0.62, 0);
  hull.castShadow = true;
  group.add(hull);

  const turretPivot = new THREE.Group();
  turretPivot.name = 'turretPivot';
  turretPivot.position.set(0, 1.08, -0.05);

  const turret = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.68, 0.45, 6), armorMat);
  turret.position.set(0, 0.04, 0);
  turret.castShadow = true;
  turretPivot.add(turret);

  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 1.3, 8), gunMat);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.08, 0.77);
  turretPivot.add(barrel);

  group.add(turretPivot);

  return group;
}

export function createRadarBaseModel(): THREE.Group {
  const group = new THREE.Group();

  const stoneMat = new THREE.MeshStandardMaterial({
    color: 0x475569,
    roughness: 0.78,
    metalness: 0.2,
  });
  const alloyMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    metalness: 0.8,
    roughness: 0.25,
  });
  const beaconMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0ea5e9,
    emissiveIntensity: 1.3,
    roughness: 0.2,
  });

  const base = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.75, 0.55, 6), stoneMat);
  base.position.y = 0.27;
  base.castShadow = true;
  base.receiveShadow = true;
  group.add(base);

  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.42, 1.1, 6), alloyMat);
  mast.position.y = 0.95;
  group.add(mast);

  const dish = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.22, 0.65), alloyMat);
  dish.position.y = 1.5;
  dish.rotation.x = 0.35;
  dish.name = 'spinner';
  group.add(dish);

  const beacon = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 0), beaconMat);
  beacon.position.y = 1.95;
  group.add(beacon);

  return group;
}

export function createObeliskSealModel(): { group: THREE.Group; tower: THREE.Mesh } {
  // Hidden Sol-inspired golden tower: starts sunken under a subtle ground seal!
  const group = new THREE.Group();

  const sealMat = new THREE.MeshBasicMaterial({
    color: 0xfbbf24,
    transparent: true,
    opacity: 0.42,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    depthWrite: false,
  });
  const sealRing = new THREE.Mesh(new THREE.RingGeometry(1.05, 1.38, 6), sealMat);
  sealRing.rotation.x = -Math.PI / 2;
  sealRing.position.y = 0.12;
  group.add(sealRing);

  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    metalness: 0.92,
    roughness: 0.18,
    emissive: 0xb45309,
    emissiveIntensity: 0.55,
  });
  const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.68, 4.2, 4), goldMat);
  tower.position.y = -2.4; // Hidden below ground until bombed!
  tower.castShadow = true;
  group.add(tower);

  return { group, tower };
}

export function createBuriedTurretModel(textures: ProceduralTextures): {
  group: THREE.Group;
  riser: THREE.Group;
  hatchMat: THREE.MeshBasicMaterial;
} {
  // Hidden armored pop-up turret buried flush beneath a ground hatch
  const group = new THREE.Group();

  const collarMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    metalness: 0.72,
    roughness: 0.55,
  });
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(1.48, 1.72, 0.24, 8), collarMat);
  collar.position.y = 0.08;
  collar.receiveShadow = true;
  group.add(collar);

  const hatchMat = new THREE.MeshBasicMaterial({
    color: 0xf97316,
    transparent: true,
    opacity: 0.58,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const hatchRing = new THREE.Mesh(new THREE.RingGeometry(0.95, 1.32, 8), hatchMat);
  hatchRing.rotation.x = -Math.PI / 2;
  hatchRing.position.y = 0.22;
  group.add(hatchRing);

  // Rising turret assembly (starts submerged inside ground)
  const riser = new THREE.Group();
  riser.position.y = -1.65;

  const housingMat = new THREE.MeshStandardMaterial({
    color: 0x64748b,
    map: textures.hullMetal,
    metalness: 0.7,
    roughness: 0.34,
  });
  const coreMat = new THREE.MeshStandardMaterial({
    color: 0xfb7185,
    emissive: 0xe11d48,
    emissiveIntensity: 1.5,
    roughness: 0.22,
  });

  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.88, 1.02, 1.25, 8), housingMat);
  shaft.position.y = 0.62;
  shaft.castShadow = true;
  riser.add(shaft);

  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.76, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), housingMat);
  cap.position.y = 1.22;
  cap.castShadow = true;
  riser.add(cap);

  const barrelGeo = new THREE.CylinderGeometry(0.12, 0.15, 0.9, 6);
  barrelGeo.rotateX(Math.PI / 2);
  const bLeft = new THREE.Mesh(barrelGeo, collarMat);
  bLeft.position.set(-0.34, 1.38, 0.62);
  const bRight = new THREE.Mesh(barrelGeo, collarMat);
  bRight.position.set(0.34, 1.38, 0.62);
  riser.add(bLeft, bRight);

  const eye = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 8), coreMat);
  eye.position.set(0, 1.66, 0.24);
  riser.add(eye);

  group.add(riser);
  return { group, riser, hatchMat };
}

export function createFortressModel(textures: ProceduralTextures, hpMul: number, areaNum = 1): FortressRig {
  // Massive hovering multi-ring hexagonal fortress (Andor Genesis-inspired)
  const group = new THREE.Group();

  const armorMat = new THREE.MeshStandardMaterial({
    color: 0x3b4759,
    map: textures.fortressArmor,
    metalness: 0.78,
    roughness: 0.34,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    metalness: 0.88,
    roughness: 0.22,
  });
  const coreMaterial = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0xf97316,
    emissiveIntensity: 1.5,
    metalness: 0.25,
    roughness: 0.18,
  });

  // Main hexagonal deck
  const mainHull = new THREE.Mesh(new THREE.CylinderGeometry(6.8, 7.6, 2.2, 6), armorMat);
  mainHull.castShadow = true;
  mainHull.receiveShadow = true;
  group.add(mainHull);

  // Outer rotating energy ring
  const outerRing = new THREE.Mesh(new THREE.TorusGeometry(8.2, 0.34, 8, 6), trimMat);
  outerRing.rotation.x = Math.PI / 2;
  outerRing.position.y = 0.2;
  group.add(outerRing);

  // Glowing lower perimeter accents
  const rimGlow = new THREE.Mesh(
    new THREE.TorusGeometry(7.2, 0.16, 8, 24),
    new THREE.MeshBasicMaterial({ color: 0xf97316 })
  );
  rimGlow.rotation.x = Math.PI / 2;
  rimGlow.position.y = -0.75;
  group.add(rimGlow);

  // Upper stepped command plates
  const upperDeck = new THREE.Mesh(new THREE.CylinderGeometry(4.4, 5.4, 1.0, 6), trimMat);
  upperDeck.position.y = 1.45;
  group.add(upperDeck);

  // Central exposed crystal core
  const coreMesh = new THREE.Mesh(new THREE.OctahedronGeometry(1.75, 1), coreMaterial);
  coreMesh.position.y = 2.05;
  group.add(coreMesh);

  // Retractable iris shutter plates covering core until batteries fall
  const shutterGroup = new THREE.Group();
  shutterGroup.position.y = 2.4;
  for (let i = 0; i < 4; i++) {
    const a = (Math.PI / 2) * i + Math.PI / 4;
    const plate = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.48, 2.3), armorMat);
    plate.position.set(Math.cos(a) * 1.15, 0, Math.sin(a) * 1.15);
    plate.rotation.y = a;
    shutterGroup.add(plate);
  }
  group.add(shutterGroup);

  // 4 destructible outer plasma turrets
  const batteryOffsets = [
    new THREE.Vector3(-4.2, 1.2, -3.4),
    new THREE.Vector3(4.2, 1.2, -3.4),
    new THREE.Vector3(-4.2, 1.2, 3.4),
    new THREE.Vector3(4.2, 1.2, 3.4),
  ];

  const bBaseMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    metalness: 0.8,
    roughness: 0.42,
  });

  const domeStageMul = 1 + Math.max(0, areaNum - 1) * 0.35;
  const domeScale = Math.min(1.22, 1 + Math.max(0, areaNum - 1) * 0.04);

  const batteries = batteryOffsets.map((offset, idx) => {
    const bGroup = new THREE.Group();
    bGroup.position.copy(offset);

    const bPlinth = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.38, 0.8, 8), bBaseMat);
    bGroup.add(bPlinth);

    const domeMat = new THREE.MeshStandardMaterial({
      color: areaNum >= 3 ? 0x67e8f9 : 0x38bdf8,
      emissive: areaNum >= 3 ? 0x06b6d4 : 0x0284c7,
      emissiveIntensity: Math.min(1.8, 0.9 + Math.max(0, areaNum - 1) * 0.14),
      metalness: 0.35,
      roughness: 0.25,
    });
    const bDome = new THREE.Mesh(new THREE.SphereGeometry(0.76 * domeScale, 12, 10), domeMat);
    bDome.position.y = 0.55;
    bGroup.add(bDome);

    group.add(bGroup);
    const maxHp = Math.round(5 * hpMul * domeStageMul);
    return {
      mesh: bGroup,
      domeMat,
      offset,
      hp: maxHp,
      maxHp,
      alive: true,
      fireCooldown: 0.8 + idx * 0.35,
    };
  });

  return { group, outerRing, coreMesh, coreMaterial, shutterGroup, batteries };
}
