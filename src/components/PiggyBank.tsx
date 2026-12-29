"use client";

import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { formatMoney } from "@/lib/client-types";
import { playSound } from "@/lib/sounds";
import { useDeviceProfile } from "@/lib/device";
import {
  DEFAULT_BANK_SKIN_ID,
  getBankSkinDefinition,
  resolveBankSkinId,
  type BankSkinDefinition,
  type BankSkinId,
} from "@/lib/bank-skins";

interface PiggyBankProps {
  credits: number;
  moneyMinor: number;
  currencySymbol: string;
  skin?: BankSkinId | string | null;
  dropTrigger?: number;
  droppedAmount?: number;
  breakTrigger?: number;
  breakFromCredits?: number;
  breakToCredits?: number;
  upgradeTrigger?: number;
  upgradeFromCredits?: number;
  upgradeToCredits?: number;
}

const VAULT_THRESHOLD = 500;

interface Coin3DCoord {
  x: number;
  y: number;
  z: number;
  rx: number;
  rz: number;
}

const PIGGY_COIN_COORDS: Coin3DCoord[] = (() => {
  const list: Coin3DCoord[] = [];
  const layers = [
    { y: -0.76, count: 8, rSpread: 0.44 },
    { y: -0.54, count: 10, rSpread: 0.62 },
    { y: -0.3, count: 11, rSpread: 0.72 },
    { y: -0.06, count: 11, rSpread: 0.7 },
    { y: 0.18, count: 9, rSpread: 0.58 },
    { y: 0.42, count: 7, rSpread: 0.42 },
  ];
  let seed = 17;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (const layer of layers) {
    for (let i = 0; i < layer.count; i++) {
      const angle = (i / layer.count) * Math.PI * 2 + rand() * 0.45;
      const dist = (0.22 + rand() * 0.75) * layer.rSpread;
      list.push({
        x: Math.cos(angle) * dist * 1.1,
        y: layer.y + (rand() - 0.5) * 0.07,
        z: Math.sin(angle) * dist * 0.82,
        rx: (rand() - 0.5) * 0.46,
        rz: (rand() - 0.5) * 0.46,
      });
    }
  }
  return list;
})();

function projectOntoEllipsoid(
  x: number,
  y: number,
  z: number,
  rx = 1.406,
  ry = 1.106,
  rz = 1.106
): THREE.Vector3 {
  const len = Math.hypot(x, y, z) || 1;
  return new THREE.Vector3((x / len) * rx, (y / len) * ry, (z / len) * rz);
}

function buildSurfaceCrackMesh(
  points: [number, number, number][],
  material: THREE.Material,
  geometries: THREE.BufferGeometry[]
): THREE.Mesh {
  const subdivided: THREE.Vector3[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const [x1, y1, z1] = points[i];
    const [x2, y2, z2] = points[i + 1];
    const steps = 4;
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      subdivided.push(
        projectOntoEllipsoid(
          x1 + (x2 - x1) * t,
          y1 + (y2 - y1) * t,
          z1 + (z2 - z1) * t
        )
      );
    }
  }
  const [lx, ly, lz] = points[points.length - 1];
  subdivided.push(projectOntoEllipsoid(lx, ly, lz));

  const curve = new THREE.CatmullRomCurve3(subdivided);
  const geo = new THREE.TubeGeometry(curve, 24, 0.0075, 6, false);
  geometries.push(geo);

  const mesh = new THREE.Mesh(geo, material);
  mesh.renderOrder = 3;
  return mesh;
}

function createStudioEnvironmentTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const bg = ctx.createLinearGradient(0, 0, 0, 128);
    bg.addColorStop(0, "#fffbeb");
    bg.addColorStop(0.32, "#fde047");
    bg.addColorStop(0.66, "#3730a3");
    bg.addColorStop(1, "#090d1f");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 256, 128);

    ctx.fillStyle = "rgba(255,255,255,0.92)";
    ctx.fillRect(24, 14, 56, 22);
    ctx.fillRect(156, 16, 68, 20);
    ctx.fillStyle = "rgba(253,224,71,0.85)";
    ctx.fillRect(82, 46, 92, 16);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCoinFaceTextures(): {
  map: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
} {
  const colorCanvas = document.createElement("canvas");
  colorCanvas.width = 128;
  colorCanvas.height = 128;
  const cctx = colorCanvas.getContext("2d");
  if (cctx) {
    const grad = cctx.createRadialGradient(48, 44, 6, 64, 64, 64);
    grad.addColorStop(0, "#fef08a");
    grad.addColorStop(0.5, "#facc15");
    grad.addColorStop(0.84, "#eab308");
    grad.addColorStop(1, "#b45309");
    cctx.fillStyle = grad;
    cctx.fillRect(0, 0, 128, 128);

    // Inner recessed ring
    cctx.strokeStyle = "#b45309";
    cctx.lineWidth = 4;
    cctx.beginPath();
    cctx.arc(64, 64, 48, 0, Math.PI * 2);
    cctx.stroke();

    // Raised star stamp
    cctx.fillStyle = "#fde047";
    cctx.strokeStyle = "#92400e";
    cctx.lineWidth = 2.5;
    cctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? 26 : 12;
      const a = (i * Math.PI) / 5 - Math.PI / 2;
      const x = 64 + Math.cos(a) * r;
      const y = 64 + Math.sin(a) * r;
      if (i === 0) cctx.moveTo(x, y);
      else cctx.lineTo(x, y);
    }
    cctx.closePath();
    cctx.fill();
    cctx.stroke();
  }

  const bumpCanvas = document.createElement("canvas");
  bumpCanvas.width = 128;
  bumpCanvas.height = 128;
  const bctx = bumpCanvas.getContext("2d");
  if (bctx) {
    bctx.fillStyle = "#707070";
    bctx.fillRect(0, 0, 128, 128);
    bctx.strokeStyle = "#ffffff";
    bctx.lineWidth = 10;
    bctx.beginPath();
    bctx.arc(64, 64, 56, 0, Math.PI * 2);
    bctx.stroke();
    bctx.fillStyle = "#e8e8e8";
    bctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? 26 : 12;
      const a = (i * Math.PI) / 5 - Math.PI / 2;
      const x = 64 + Math.cos(a) * r;
      const y = 64 + Math.sin(a) * r;
      if (i === 0) bctx.moveTo(x, y);
      else bctx.lineTo(x, y);
    }
    bctx.closePath();
    bctx.fill();
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const bump = new THREE.CanvasTexture(bumpCanvas);
  return { map, bump };
}

function createSparkleTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 30);
    grad.addColorStop(0, "rgba(255, 255, 255, 1)");
    grad.addColorStop(0.28, "rgba(254, 240, 138, 0.92)");
    grad.addColorStop(0.65, "rgba(250, 204, 21, 0.22)");
    grad.addColorStop(1, "rgba(250, 204, 21, 0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);

    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.moveTo(32, 5);
    ctx.lineTo(35.5, 28.5);
    ctx.lineTo(59, 32);
    ctx.lineTo(35.5, 35.5);
    ctx.lineTo(32, 59);
    ctx.lineTo(28.5, 35.5);
    ctx.lineTo(5, 32);
    ctx.lineTo(28.5, 28.5);
    ctx.closePath();
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createGrandShineTextures(): {
  halo: THREE.CanvasTexture;
  rays: THREE.CanvasTexture;
} {
  const haloCanvas = document.createElement("canvas");
  haloCanvas.width = 256;
  haloCanvas.height = 256;
  const hctx = haloCanvas.getContext("2d");
  if (hctx) {
    const g = hctx.createRadialGradient(128, 128, 6, 128, 128, 126);
    g.addColorStop(0, "rgba(255, 255, 235, 1)");
    g.addColorStop(0.24, "rgba(254, 240, 138, 0.92)");
    g.addColorStop(0.55, "rgba(250, 204, 21, 0.42)");
    g.addColorStop(0.82, "rgba(245, 158, 11, 0.12)");
    g.addColorStop(1, "rgba(245, 158, 11, 0)");
    hctx.fillStyle = g;
    hctx.fillRect(0, 0, 256, 256);
  }

  const raysCanvas = document.createElement("canvas");
  raysCanvas.width = 256;
  raysCanvas.height = 256;
  const rctx = raysCanvas.getContext("2d");
  if (rctx) {
    rctx.translate(128, 128);
    const rayCount = 12;
    for (let i = 0; i < rayCount; i++) {
      rctx.save();
      rctx.rotate((i / rayCount) * Math.PI * 2);
      const rg = rctx.createLinearGradient(0, 0, 124, 0);
      rg.addColorStop(0, "rgba(255, 251, 235, 0.9)");
      rg.addColorStop(0.45, "rgba(253, 224, 71, 0.45)");
      rg.addColorStop(1, "rgba(250, 204, 21, 0)");
      rctx.fillStyle = rg;
      rctx.beginPath();
      rctx.moveTo(0, -6);
      rctx.lineTo(124, -18);
      rctx.lineTo(124, 18);
      rctx.lineTo(0, 6);
      rctx.closePath();
      rctx.fill();
      rctx.restore();
    }
  }

  const halo = new THREE.CanvasTexture(haloCanvas);
  halo.colorSpace = THREE.SRGBColorSpace;
  const rays = new THREE.CanvasTexture(raysCanvas);
  rays.colorSpace = THREE.SRGBColorSpace;
  return { halo, rays };
}

const easeOutBack = (t: number): number => {
  const c1 = 1.55;
  const c3 = c1 + 1;
  const x = Math.max(0, Math.min(1, t));
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
};

const easeOutCubic = (t: number): number => {
  const x = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - x, 3);
};

const easeInOutCubic = (t: number): number => {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};

export default function PiggyBank({
  credits,
  moneyMinor,
  currencySymbol,
  skin = DEFAULT_BANK_SKIN_ID,
  dropTrigger = 0,
  droppedAmount = 0,
  breakTrigger = 0,
  breakFromCredits = 0,
  breakToCredits = 0,
  upgradeTrigger = 0,
  upgradeFromCredits = 0,
  upgradeToCredits = 0,
}: PiggyBankProps) {
  const { isPhone } = useDeviceProfile();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [vaultOpen, setVaultOpen] = useState(false);
  const [burstText, setBurstText] = useState<{
    key: number;
    text: string;
  } | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);

  const isVault = credits >= VAULT_THRESHOLD;
  const resolvedSkinId = resolveBankSkinId(skin);
  const skinDef = getBankSkinDefinition(resolvedSkinId);
  const skinRef = useRef<BankSkinDefinition>(skinDef);
  const applySkinRef = useRef<((def: BankSkinDefinition) => void) | null>(null);

  useEffect(() => {
    skinRef.current = skinDef;
    applySkinRef.current?.(skinDef);
  }, [skinDef]);

  const stateRef = useRef({
    credits,
    isVault,
    vaultOpen,
    isPhone,
    clickShake: 0,
    dropBounce: 0,
    hoverX: 0,
    hoverY: 0,
    autoOpenTimer: 0,
  });

  useEffect(() => {
    stateRef.current.credits = credits;
    stateRef.current.isVault = isVault;
    stateRef.current.vaultOpen = vaultOpen;
    stateRef.current.isPhone = isPhone;
  }, [credits, isVault, vaultOpen, isPhone]);

  const spawnDropRef = useRef<((count: number) => void) | null>(null);
  const startBreakRef = useRef<((fromCredits: number, toCredits: number) => void) | null>(null);
  const startUpgradeRef = useRef<((fromCredits: number, toCredits: number) => void) | null>(null);

  useEffect(() => {
    if (dropTrigger > 0) {
      const coinCount = Math.min(
        9,
        Math.max(5, Math.ceil((droppedAmount || 10) / 10))
      );
      spawnDropRef.current?.(coinCount);
    }
  }, [dropTrigger, droppedAmount]);

  useEffect(() => {
    if (breakTrigger > 0) {
      startBreakRef.current?.(breakFromCredits, breakToCredits);
    }
  }, [breakTrigger, breakFromCredits, breakToCredits]);

  useEffect(() => {
    if (upgradeTrigger > 0) {
      startUpgradeRef.current?.(upgradeFromCredits, upgradeToCredits);
    }
  }, [upgradeTrigger, upgradeFromCredits, upgradeToCredits]);

  useEffect(() => {
    const host = containerRef.current;
    if (!host) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        alpha: true,
        antialias: true,
        powerPreference: "high-performance",
      });
    } catch {
      queueMicrotask(() => setWebglFailed(true));
      return;
    }

    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];
    const textures: THREE.Texture[] = [];
    const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      geometries.push(g);
      return g;
    };
    const trackMat = <T extends THREE.Material>(m: T): T => {
      materials.push(m);
      return m;
    };

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setWebglFailed(true);
    };
    renderer.domElement.addEventListener("webglcontextlost", handleContextLost);

    const width = host.clientWidth || 240;
    const height = host.clientHeight || 192;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.style.display = "block";
    host.innerHTML = "";
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const envTex = createStudioEnvironmentTexture();
    textures.push(envTex);
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envRT = pmrem.fromEquirectangular(envTex);
    scene.environment = envRT.texture;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 50);
    camera.position.set(0, 0.56, 6.45);
    camera.lookAt(0, 0.12, 0);

    const syncRendererSize = (w: number, h: number) => {
      const safeW = Math.max(1, Math.round(w));
      const safeH = Math.max(1, Math.round(h));
      camera.aspect = safeW / safeH;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(safeW, safeH, false);
    };
    syncRendererSize(width, height);

    const ambient = new THREE.AmbientLight(0xfffbeb, 0.85);
    scene.add(ambient);

    const keyLight = new THREE.DirectionalLight(0xffffff, 2.2);
    keyLight.position.set(4, 6, 5);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(skinRef.current.rimLightColor, 1.8);
    rimLight.position.set(-5, 2.5, -4);
    scene.add(rimLight);

    const gleamLight = new THREE.PointLight(0xfde047, 3.6, 9);
    gleamLight.position.set(0.8, 0.6, 2.5);
    scene.add(gleamLight);

    // Rich metallic stamped gold coins (6 phase-shifted materials for continuous gleam)
    const coinTex = createCoinFaceTextures();
    textures.push(coinTex.map, coinTex.bump);

    const coinGeo = trackGeo(new THREE.CylinderGeometry(0.18, 0.18, 0.056, 24));
    const coinEdgeMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        emissive: 0xb45309,
        emissiveIntensity: 0.2,
        metalness: 0.9,
        roughness: 0.22,
        envMapIntensity: 1.7,
      })
    );
    const coinFaceMats = Array.from({ length: 6 }, () =>
      trackMat(
        new THREE.MeshStandardMaterial({
          map: coinTex.map,
          bumpMap: coinTex.bump,
          bumpScale: 0.025,
          color: 0xffffff,
          emissive: 0xd97706,
          emissiveIntensity: 0.18,
          metalness: 0.85,
          roughness: 0.22,
          envMapIntensity: 1.75,
        })
      )
    );
    const coinMultiMats = coinFaceMats.map((faceMat) => [
      coinEdgeMat,
      faceMat,
      faceMat,
    ]);

    const barGoldMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xfacc15,
        emissive: 0xd97706,
        emissiveIntensity: 0.22,
        metalness: 0.88,
        roughness: 0.18,
        envMapIntensity: 1.8,
      })
    );

    const sparkleTex = createSparkleTexture();
    textures.push(sparkleTex);

    // === 1. 3D CRYSTAL PIGGY BANK GROUP ===
    const piggyGroup = new THREE.Group();
    scene.add(piggyGroup);

    const glassMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: skinRef.current.glassColor,
        emissive: skinRef.current.glassEmissive,
        emissiveIntensity: skinRef.current.glassEmissiveIntensity,
        transparent: true,
        opacity: skinRef.current.glassOpacity,
        roughness: 0.05,
        metalness: 0.05,
        clearcoat: 1.0,
        clearcoatRoughness: 0.03,
        reflectivity: 1.0,
        envMapIntensity: 2.2,
        depthWrite: false,
        side: THREE.FrontSide,
      })
    );

    const assemblyGlassMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: skinRef.current.glassColor,
        emissive: skinRef.current.assemblyEmissive,
        emissiveIntensity: 0.28,
        transparent: true,
        opacity: Math.min(0.65, skinRef.current.glassOpacity + 0.17),
        roughness: 0.06,
        metalness: 0.06,
        clearcoat: 1.0,
        clearcoatRoughness: 0.03,
        reflectivity: 1.0,
        envMapIntensity: 2.3,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );

    interface PiggyPiece {
      obj: THREE.Object3D;
      homePos: THREE.Vector3;
      homeRot: THREE.Euler;
      orbitRadius: number;
      extraTurns: number;
      orbitElev: number;
      spinSign: number;
      stagger: number;
      tumbleAxis: THREE.Vector3;
      phase: number;
      isShellPlate: boolean;
    }
    const piggyPieces: PiggyPiece[] = [];
    const registerPiggyPiece = (
      obj: THREE.Object3D,
      opts: {
        isShellPlate?: boolean;
        stagger: number;
        orbitRadius: number;
        extraTurns?: number;
        orbitElev?: number;
        spinSign?: number;
        phase: number;
      }
    ) => {
      piggyPieces.push({
        obj,
        homePos: obj.position.clone(),
        homeRot: obj.rotation.clone(),
        orbitRadius: opts.orbitRadius,
        extraTurns: opts.extraTurns ?? 0.5,
        orbitElev: opts.orbitElev ?? 0.55,
        spinSign: opts.spinSign ?? 1,
        stagger: opts.stagger,
        tumbleAxis: new THREE.Vector3(
          Math.sin(opts.phase * 1.7),
          Math.cos(opts.phase * 1.3),
          Math.sin(opts.phase * 2.3 + 0.6)
        ).normalize(),
        phase: opts.phase,
        isShellPlate: Boolean(opts.isShellPlate),
      });
    };

    const bodyGeo = trackGeo(new THREE.SphereGeometry(1, 36, 28));
    const bodyMesh = new THREE.Mesh(bodyGeo, glassMat);
    bodyMesh.scale.set(1.4, 1.1, 1.1);
    bodyMesh.renderOrder = 2;
    piggyGroup.add(bodyMesh);

    // 20 curved crystal shell plates forming a seamless (1.4, 1.1, 1.1) ellipsoid during grand assembly
    const latBands = 4;
    const lonBands = 5;
    for (let lat = 0; lat < latBands; lat++) {
      const theta0 = (lat / latBands) * Math.PI;
      const thetaLen = Math.PI / latBands;
      const midTheta = theta0 + thetaLen * 0.5;
      for (let lon = 0; lon < lonBands; lon++) {
        const phi0 = (lon / lonBands) * Math.PI * 2;
        const phiLen = (Math.PI * 2) / lonBands;
        const midPhi = phi0 + phiLen * 0.5;
        const plateGeo = trackGeo(
          new THREE.SphereGeometry(1, 10, 8, phi0, phiLen, theta0, thetaLen)
        );
        plateGeo.scale(1.4, 1.1, 1.1);
        const hx = -1.4 * Math.cos(midPhi) * Math.sin(midTheta);
        const hy = 1.1 * Math.cos(midTheta);
        const hz = 1.1 * Math.sin(midPhi) * Math.sin(midTheta);
        plateGeo.translate(-hx, -hy, -hz);

        const plate = new THREE.Mesh(plateGeo, assemblyGlassMat);
        plate.position.set(hx, hy, hz);
        plate.renderOrder = 2;
        plate.visible = false;
        piggyGroup.add(plate);

        const idx = lat * lonBands + lon;
        registerPiggyPiece(plate, {
          isShellPlate: true,
          stagger: (idx % 5) * 0.025,
          orbitRadius: 1.9 + (lat % 2) * 0.45 + (lon % 3) * 0.22,
          extraTurns: 0.4 + (lat % 3) * 0.35,
          orbitElev: 0.65 + (lat - 1.5) * 0.18,
          spinSign: lat % 2 === 0 ? 1 : -1,
          phase: idx * 0.63,
        });
      }
    }

    const snoutGroup = new THREE.Group();
    snoutGroup.position.set(1.44, -0.05, 0);
    piggyGroup.add(snoutGroup);

    const snoutGeo = trackGeo(new THREE.CylinderGeometry(0.31, 0.35, 0.3, 24));
    const snoutMesh = new THREE.Mesh(snoutGeo, glassMat);
    snoutMesh.rotation.z = -Math.PI / 2;
    snoutMesh.renderOrder = 2;
    snoutGroup.add(snoutMesh);

    const darkMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x0f172a,
        roughness: 0.18,
        metalness: 0.35,
      })
    );

    const nostrilGeo = trackGeo(new THREE.CylinderGeometry(0.05, 0.05, 0.05, 12));
    const nostril1 = new THREE.Mesh(nostrilGeo, darkMat);
    nostril1.rotation.z = -Math.PI / 2;
    nostril1.position.set(0.14, 0.07, 0.11);
    nostril1.renderOrder = 3;
    const nostril2 = nostril1.clone();
    nostril2.position.set(0.14, 0.07, -0.11);
    snoutGroup.add(nostril1, nostril2);
    registerPiggyPiece(snoutGroup, {
      stagger: 0.16,
      orbitRadius: 2.35,
      extraTurns: 0.8,
      orbitElev: 0.55,
      spinSign: 1,
      phase: 1.1,
    });

    // Cute glossy dark button eyes with white catchlight dot
    const eyeGeo = trackGeo(new THREE.SphereGeometry(0.082, 16, 16));
    const glossyEyeMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x090d1a,
        roughness: 0.06,
        metalness: 0.25,
        envMapIntensity: 1.6,
      })
    );
    const glintGeo = trackGeo(new THREE.SphereGeometry(0.024, 10, 10));
    const glintMat = trackMat(
      new THREE.MeshBasicMaterial({ color: 0xffffff })
    );

    [0.56, -0.56].forEach((ez, idx) => {
      const eyeGroup = new THREE.Group();
      eyeGroup.position.set(1.06, 0.36, ez);
      const eye = new THREE.Mesh(eyeGeo, glossyEyeMat);
      eye.renderOrder = 3;
      const glint = new THREE.Mesh(glintGeo, glintMat);
      glint.position.set(0.05, 0.04, ez > 0 ? 0.04 : -0.04);
      glint.renderOrder = 4;
      eyeGroup.add(eye, glint);
      piggyGroup.add(eyeGroup);
      registerPiggyPiece(eyeGroup, {
        stagger: 0.22,
        orbitRadius: 2.45,
        extraTurns: 0.95,
        orbitElev: 0.72,
        spinSign: idx === 0 ? 1 : -1,
        phase: 2.2 + idx * 1.4,
      });
    });

    const earGeo = trackGeo(new THREE.ConeGeometry(0.22, 0.4, 16));
    const ear1 = new THREE.Mesh(earGeo, glassMat);
    ear1.position.set(0.66, 1.0, 0.42);
    ear1.rotation.set(0.25, 0, -0.25);
    ear1.renderOrder = 2;
    const ear2 = new THREE.Mesh(earGeo, glassMat);
    ear2.position.set(0.66, 1.0, -0.42);
    ear2.rotation.set(-0.25, 0, -0.25);
    ear2.renderOrder = 2;
    piggyGroup.add(ear1, ear2);
    registerPiggyPiece(ear1, {
      stagger: 0.18,
      orbitRadius: 2.15,
      extraTurns: 0.75,
      orbitElev: 0.85,
      spinSign: 1,
      phase: 3.1,
    });
    registerPiggyPiece(ear2, {
      stagger: 0.2,
      orbitRadius: 2.15,
      extraTurns: 0.75,
      orbitElev: 0.85,
      spinSign: -1,
      phase: 3.9,
    });

    const legGeo = trackGeo(new THREE.CylinderGeometry(0.16, 0.13, 0.34, 16));
    (
      [
        [0.64, -1.03, 0.46],
        [0.64, -1.03, -0.46],
        [-0.64, -1.03, 0.46],
        [-0.64, -1.03, -0.46],
      ] as [number, number, number][]
    ).forEach(([lx, ly, lz], idx) => {
      const leg = new THREE.Mesh(legGeo, glassMat);
      leg.position.set(lx, ly, lz);
      leg.renderOrder = 2;
      piggyGroup.add(leg);
      registerPiggyPiece(leg, {
        stagger: 0.12 + idx * 0.02,
        orbitRadius: 2.05,
        extraTurns: 0.6,
        orbitElev: -0.45,
        spinSign: idx % 2 === 0 ? 1 : -1,
        phase: 4.2 + idx * 0.8,
      });
    });

    const tailGeo = trackGeo(
      new THREE.TorusGeometry(0.21, 0.05, 12, 24, Math.PI * 1.45)
    );
    const tailMesh = new THREE.Mesh(tailGeo, glassMat);
    tailMesh.position.set(-1.45, 0.24, 0);
    tailMesh.rotation.y = Math.PI / 2;
    tailMesh.renderOrder = 2;
    piggyGroup.add(tailMesh);
    registerPiggyPiece(tailMesh, {
      stagger: 0.19,
      orbitRadius: 2.3,
      extraTurns: 1.0,
      orbitElev: 0.6,
      spinSign: -1,
      phase: 5.5,
    });

    const slotGeo = trackGeo(new THREE.BoxGeometry(0.56, 0.05, 0.12));
    const slotMesh = new THREE.Mesh(slotGeo, darkMat);
    slotMesh.position.set(0, 1.1, 0);
    slotMesh.renderOrder = 3;
    piggyGroup.add(slotMesh);
    registerPiggyPiece(slotMesh, {
      stagger: 0.24,
      orbitRadius: 1.8,
      extraTurns: 0.7,
      orbitElev: 0.95,
      spinSign: 1,
      phase: 6.1,
    });

    const resetPiggyPiecesToRest = () => {
      bodyMesh.visible = true;
      for (const pc of piggyPieces) {
        pc.obj.position.copy(pc.homePos);
        pc.obj.rotation.copy(pc.homeRot);
        pc.obj.scale.setScalar(1);
        pc.obj.visible = !pc.isShellPlate;
      }
      assemblyGlassMat.opacity = 0.44;
      assemblyGlassMat.emissiveIntensity = 0.28;
    };

    const piggyCoinMeshes: THREE.Mesh[] = PIGGY_COIN_COORDS.map((c, idx) => {
      const m = new THREE.Mesh(
        coinGeo,
        coinMultiMats[idx % coinMultiMats.length]
      );
      m.position.set(c.x, c.y, c.z);
      m.rotation.set(c.rx, idx * 0.7, c.rz);
      m.renderOrder = 1;
      piggyGroup.add(m);
      return m;
    });

    // Continuous 3D star sparkles inside piggy belly
    const piggySparkles: {
      sprite: THREE.Sprite;
      phase: number;
      minCreds: number;
    }[] = [];
    for (let i = 0; i < 10; i++) {
      const coord =
        PIGGY_COIN_COORDS[
          Math.min(
            PIGGY_COIN_COORDS.length - 1,
            Math.floor((i / 10) * PIGGY_COIN_COORDS.length)
          )
        ];
      const spMat = trackMat(
        new THREE.SpriteMaterial({
          map: sparkleTex,
          color: 0xffffff,
          transparent: true,
          opacity: 0.9,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      const sp = new THREE.Sprite(spMat);
      sp.position.set(coord.x, coord.y + 0.14, coord.z + 0.12);
      sp.renderOrder = 3;
      piggyGroup.add(sp);
      piggySparkles.push({
        sprite: sp,
        phase: i * 0.72,
        minCreds: i === 0 ? 1 : Math.round((i / 10) * VAULT_THRESHOLD),
      });
    }

    // Fine frosted glass stress cracks (surface-hugging)
    const crackMatLight = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xf8fafc,
        emissive: 0xfef08a,
        emissiveIntensity: 0.22,
        transparent: true,
        opacity: 0.68,
        roughness: 0.25,
      })
    );
    const crackMatGold = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xfef08a,
        emissive: 0xf59e0b,
        emissiveIntensity: 0.3,
        transparent: true,
        opacity: 0.75,
        roughness: 0.22,
      })
    );

    const cracksGroup = new THREE.Group();
    piggyGroup.add(cracksGroup);

    const crackStage1 = [
      buildSurfaceCrackMesh(
        [
          [-0.2, 0.9, 0.6],
          [-0.05, 0.55, 0.92],
          [-0.25, 0.25, 1.04],
          [-0.08, -0.05, 1.08],
        ],
        crackMatLight,
        geometries
      ),
    ];
    const crackStage2 = [
      buildSurfaceCrackMesh(
        [
          [-0.05, 0.55, 0.92],
          [0.32, 0.42, 0.96],
          [0.24, 0.1, 1.06],
        ],
        crackMatGold,
        geometries
      ),
      buildSurfaceCrackMesh(
        [
          [0.55, -0.7, 0.65],
          [0.4, -0.4, 0.9],
          [0.65, -0.15, 0.92],
        ],
        crackMatLight,
        geometries
      ),
    ];
    const crackStage3 = [
      buildSurfaceCrackMesh(
        [
          [-0.75, 0.2, 0.85],
          [-0.45, 0.05, 1.0],
          [-0.25, 0.25, 1.04],
        ],
        crackMatGold,
        geometries
      ),
      buildSurfaceCrackMesh(
        [
          [-0.08, -0.05, 1.08],
          [0.24, 0.1, 1.06],
          [0.65, -0.15, 0.92],
        ],
        crackMatGold,
        geometries
      ),
    ];
    for (const ln of [...crackStage1, ...crackStage2, ...crackStage3]) {
      cracksGroup.add(ln);
    }

    // === 2. 3D INTERACTIVE BANK VAULT GROUP (500+ CREDITS) ===
    const vaultGroup = new THREE.Group();
    vaultGroup.scale.setScalar(0.88);
    scene.add(vaultGroup);

    const steelMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: skinRef.current.steelColor,
        metalness: skinRef.current.steelMetalness,
        roughness: skinRef.current.steelRoughness,
        envMapIntensity: 1.35,
      })
    );
    const steelDarkMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: skinRef.current.steelDarkColor,
        metalness: Math.max(0.55, skinRef.current.steelMetalness - 0.1),
        roughness: Math.min(0.6, skinRef.current.steelRoughness + 0.15),
      })
    );
    const vaultDoorMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: skinRef.current.doorColor,
        emissive: skinRef.current.doorEmissive,
        emissiveIntensity: skinRef.current.doorEmissiveIntensity,
        metalness: 0.72,
        roughness: 0.22,
        envMapIntensity: 1.75,
      })
    );
    const vaultTrimMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: skinRef.current.trimColor,
        emissive: skinRef.current.trimEmissive,
        emissiveIntensity: skinRef.current.trimEmissiveIntensity,
        metalness: 0.88,
        roughness: 0.16,
        envMapIntensity: 1.9,
      })
    );
    const vaultAccentMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: skinRef.current.accentGlowColor,
        transparent: true,
        opacity: 0.82,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );

    applySkinRef.current = (def: BankSkinDefinition) => {
      glassMat.color.setHex(def.glassColor);
      glassMat.emissive.setHex(def.glassEmissive);
      glassMat.emissiveIntensity = def.glassEmissiveIntensity;
      glassMat.opacity = def.glassOpacity;
      assemblyGlassMat.color.setHex(def.glassColor);
      assemblyGlassMat.emissive.setHex(def.assemblyEmissive);
      assemblyGlassMat.opacity = Math.min(0.65, def.glassOpacity + 0.17);
      steelMat.color.setHex(def.steelColor);
      steelMat.emissive.setHex(0x000000);
      steelMat.emissiveIntensity = 0;
      steelMat.metalness = def.steelMetalness;
      steelMat.roughness = def.steelRoughness;
      steelDarkMat.color.setHex(def.steelDarkColor);
      steelDarkMat.metalness = Math.max(0.55, def.steelMetalness - 0.1);
      steelDarkMat.roughness = Math.min(0.6, def.steelRoughness + 0.15);
      vaultDoorMat.color.setHex(def.doorColor);
      vaultDoorMat.emissive.setHex(def.doorEmissive);
      vaultDoorMat.emissiveIntensity = def.doorEmissiveIntensity;
      vaultTrimMat.color.setHex(def.trimColor);
      vaultTrimMat.emissive.setHex(def.trimEmissive);
      vaultTrimMat.emissiveIntensity = def.trimEmissiveIntensity;
      vaultAccentMat.color.setHex(def.accentGlowColor);
      rimLight.color.setHex(def.rimLightColor);
      gleamLight.color.setHex(def.animation === "none" ? 0xfde047 : def.accentGlowColor);
      skinAuraSprite.visible = def.animation !== "none";
      skinRaysSprite.visible = def.animation !== "none";
      skinAuraMat.color.setHex(def.accentGlowColor);
      skinRaysMat.color.setHex(def.trimColor);
    };

    const backWallGeo = trackGeo(new THREE.BoxGeometry(2.5, 2.2, 0.18));
    const topBotWallGeo = trackGeo(new THREE.BoxGeometry(2.5, 0.18, 2.18));
    const sideWallGeo = trackGeo(new THREE.BoxGeometry(0.18, 2.2, 2.18));
    const interiorBackGeo = trackGeo(new THREE.BoxGeometry(2.12, 1.82, 0.08));

    const backWall = new THREE.Mesh(backWallGeo, steelMat);
    backWall.position.set(0, 0, -1.0);
    const topWall = new THREE.Mesh(topBotWallGeo, steelMat);
    topWall.position.set(0, 1.01, 0);
    const botWall = new THREE.Mesh(topBotWallGeo, steelMat);
    botWall.position.set(0, -1.01, 0);
    const leftWall = new THREE.Mesh(sideWallGeo, steelMat);
    leftWall.position.set(-1.16, 0, 0);
    const rightWall = new THREE.Mesh(sideWallGeo, steelMat);
    rightWall.position.set(1.16, 0, 0);
    const interiorBack = new THREE.Mesh(interiorBackGeo, steelDarkMat);
    interiorBack.position.set(0, 0, -0.88);
    vaultGroup.add(backWall, topWall, botWall, leftWall, rightWall, interiorBack);

    const bezelHGeo = trackGeo(new THREE.BoxGeometry(2.54, 0.08, 0.08));
    const bezelVGeo = trackGeo(new THREE.BoxGeometry(0.08, 2.28, 0.08));
    const bezelTop = new THREE.Mesh(bezelHGeo, vaultTrimMat);
    bezelTop.position.set(0, 1.1, 1.09);
    const bezelBot = new THREE.Mesh(bezelHGeo, vaultTrimMat);
    bezelBot.position.set(0, -1.1, 1.09);
    const bezelLeft = new THREE.Mesh(bezelVGeo, vaultTrimMat);
    bezelLeft.position.set(-1.23, 0, 1.09);
    const bezelRight = new THREE.Mesh(bezelVGeo, vaultTrimMat);
    bezelRight.position.set(1.23, 0, 1.09);
    vaultGroup.add(bezelTop, bezelBot, bezelLeft, bezelRight);

    const footGeo = trackGeo(new THREE.BoxGeometry(0.32, 0.22, 0.32));
    for (const [fx, fz] of [
      [-0.95, 0.85],
      [0.95, 0.85],
      [-0.95, -0.85],
      [0.95, -0.85],
    ]) {
      const foot = new THREE.Mesh(footGeo, steelDarkMat);
      foot.position.set(fx, -1.2, fz);
      vaultGroup.add(foot);
    }

    const barGeo = trackGeo(new THREE.BoxGeometry(0.55, 0.22, 0.35));
    for (const [bx, by, bz] of [
      [-0.58, -0.8, -0.2],
      [0.0, -0.8, -0.2],
      [0.58, -0.8, -0.2],
      [-0.28, -0.58, -0.2],
      [0.3, -0.58, -0.2],
      [0.0, -0.36, -0.25],
    ] as [number, number, number][]) {
      const bar = new THREE.Mesh(barGeo, barGoldMat);
      bar.position.set(bx, by, bz);
      vaultGroup.add(bar);
    }
    for (let i = 0; i < 20; i++) {
      const c = new THREE.Mesh(
        coinGeo,
        coinMultiMats[i % coinMultiMats.length]
      );
      const col = (i % 5) - 2;
      const row = Math.floor(i / 5);
      c.position.set(
        col * 0.36 + (row % 2) * 0.1,
        -0.84 + row * 0.16,
        0.38 - (row % 2) * 0.18
      );
      c.rotation.set(0.15 * ((i % 3) - 1), 0, 0.12 * ((i % 2) - 0.5));
      vaultGroup.add(c);
    }

    const vaultSparkles: { sprite: THREE.Sprite; phase: number }[] = [];
    for (let i = 0; i < 6; i++) {
      const spMat = trackMat(
        new THREE.SpriteMaterial({
          map: sparkleTex,
          color: 0xffffff,
          transparent: true,
          opacity: 0.9,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      const sp = new THREE.Sprite(spMat);
      sp.position.set(-0.65 + i * 0.26, -0.55 + (i % 3) * 0.24, 0.55);
      vaultGroup.add(sp);
      vaultSparkles.push({ sprite: sp, phase: i * 1.05 });
    }

    // Flush vault door spanning [-1.16, +1.16] with bold skin-colored plate, glowing rim & handle wheel
    const doorPivot = new THREE.Group();
    doorPivot.position.set(-1.16, 0, 1.13);
    vaultGroup.add(doorPivot);

    const hingeGeo = trackGeo(new THREE.CylinderGeometry(0.06, 0.06, 1.75, 14));
    const hingePin = new THREE.Mesh(hingeGeo, vaultTrimMat);
    doorPivot.add(hingePin);

    const doorPanelGeo = trackGeo(new THREE.BoxGeometry(2.32, 2.04, 0.1));
    const doorPanel = new THREE.Mesh(doorPanelGeo, vaultDoorMat);
    doorPanel.position.set(1.16, 0, 0);
    doorPivot.add(doorPanel);

    // Inset glowing border lines on the front door so the door color pops unmistakably
    const doorInsetHGeo = trackGeo(new THREE.BoxGeometry(1.94, 0.055, 0.03));
    const doorInsetVGeo = trackGeo(new THREE.BoxGeometry(0.055, 1.66, 0.03));
    const dTop = new THREE.Mesh(doorInsetHGeo, vaultAccentMat);
    dTop.position.set(1.16, 0.82, 0.055);
    const dBot = new THREE.Mesh(doorInsetHGeo, vaultAccentMat);
    dBot.position.set(1.16, -0.82, 0.055);
    const dLeft = new THREE.Mesh(doorInsetVGeo, vaultAccentMat);
    dLeft.position.set(0.21, 0, 0.055);
    const dRight = new THREE.Mesh(doorInsetVGeo, vaultAccentMat);
    dRight.position.set(2.11, 0, 0.055);
    doorPivot.add(dTop, dBot, dLeft, dRight);

    // Four metallic corner rivets on the front door
    const rivetGeo = trackGeo(new THREE.CylinderGeometry(0.05, 0.05, 0.05, 12));
    for (const [rx, ry] of [
      [0.36, 0.68],
      [1.96, 0.68],
      [0.36, -0.68],
      [1.96, -0.68],
    ] as [number, number][]) {
      const rv = new THREE.Mesh(rivetGeo, vaultTrimMat);
      rv.rotation.x = Math.PI / 2;
      rv.position.set(rx, ry, 0.06);
      doorPivot.add(rv);
    }

    // Glowing halo ring behind the handle wheel
    const doorHaloGeo = trackGeo(new THREE.TorusGeometry(0.57, 0.032, 12, 40));
    const doorHalo = new THREE.Mesh(doorHaloGeo, vaultAccentMat);
    doorHalo.position.set(1.16, 0, 0.065);
    doorPivot.add(doorHalo);

    const wheelGroup = new THREE.Group();
    wheelGroup.position.set(1.16, 0, 0.11);
    doorPivot.add(wheelGroup);

    const wheelRimGeo = trackGeo(new THREE.TorusGeometry(0.46, 0.06, 14, 32));
    const wheelRim = new THREE.Mesh(wheelRimGeo, vaultTrimMat);
    const wheelHubGeo = trackGeo(
      new THREE.CylinderGeometry(0.14, 0.14, 0.12, 20)
    );
    const wheelHub = new THREE.Mesh(wheelHubGeo, vaultTrimMat);
    wheelHub.rotation.x = Math.PI / 2;
    const spokeGeo = trackGeo(new THREE.BoxGeometry(0.88, 0.07, 0.06));
    const spoke1 = new THREE.Mesh(spokeGeo, vaultTrimMat);
    const spoke2 = new THREE.Mesh(spokeGeo, vaultTrimMat);
    spoke2.rotation.z = Math.PI / 3;
    const spoke3 = new THREE.Mesh(spokeGeo, vaultTrimMat);
    spoke3.rotation.z = -Math.PI / 3;
    wheelGroup.add(wheelRim, wheelHub, spoke1, spoke2, spoke3);

    // === 3. SYNCHRONIZED 3D FALLING COINS (LOCAL SPACE TO PIGGY / VAULT) ===
    interface FallingCoin {
      mesh: THREE.Mesh;
      parentGroup: THREE.Group;
      age: number;
      delay: number;
      duration: number;
      startY: number;
      targetY: number;
      startZ: number;
      targetZ: number;
      spinSpeed: number;
    }
    const fallingCoins: FallingCoin[] = [];

    const VAULT_DROP_OPEN_END = 0.45;
    const VAULT_DROP_CLOSE_START = 1.62;
    const VAULT_DROP_CLOSE_END = 2.15;
    const VAULT_DROP_RIGHT_START = 1.82;
    const VAULT_DROP_RIGHT_END = 2.45;
    const VAULT_DROP_TOTAL_SEC = 2.68;

    interface VaultDropCoin {
      mesh: THREE.Mesh;
      delay: number;
      duration: number;
      x0: number;
      y0: number;
      z0: number;
      x1: number;
      y1: number;
      z1: number;
      spinSpeed: number;
      caught: boolean;
    }
    const vaultDropCoins: VaultDropCoin[] = [];
    let activeVaultDrop: {
      elapsed: number;
      startRx: number;
      startRy: number;
      startY: number;
      startDoor: number;
      startWheel: number;
      shineTriggered: boolean;
    } | null = null;

    const clearVaultDropEntities = () => {
      for (const vc of vaultDropCoins) scene.remove(vc.mesh);
      vaultDropCoins.length = 0;
    };

    spawnDropRef.current = (count: number) => {
      const inVault = stateRef.current.isVault;
      const fillRatio = Math.min(1, Math.max(0, stateRef.current.credits / VAULT_THRESHOLD));
      const pileTopY = Math.min(0.28, -0.7 + fillRatio * 0.95);

      if (inVault) {
        if (activeUpgrade || activeBreak) return;
        clearVaultDropEntities();
        activeVaultDrop = {
          elapsed: 0,
          startRx: vaultGroup.rotation.x,
          startRy: vaultGroup.rotation.y,
          startY: vaultGroup.position.y,
          startDoor: doorPivot.rotation.y,
          startWheel: wheelGroup.rotation.z,
          shineTriggered: false,
        };
        for (let i = 0; i < count; i++) {
          const m = new THREE.Mesh(
            coinGeo,
            coinMultiMats[i % coinMultiMats.length]
          );
          m.visible = false;
          m.renderOrder = 5;
          scene.add(m);
          const targetX = (Math.random() - 0.5) * 0.78;
          const targetZ = -0.04 + Math.random() * 0.34;
          vaultDropCoins.push({
            mesh: m,
            delay: 0.36 + i * 0.085,
            duration: 0.58 + Math.random() * 0.1,
            x0: targetX * 0.7 + (Math.random() - 0.5) * 0.18,
            y0: 2.15,
            z0: targetZ + (Math.random() - 0.5) * 0.08,
            x1: targetX,
            y1: -0.12,
            z1: targetZ,
            spinSpeed: 8.5 + Math.random() * 3.5,
            caught: false,
          });
        }
        return;
      }

      for (let i = 0; i < count; i++) {
        const m = new THREE.Mesh(
          coinGeo,
          coinMultiMats[i % coinMultiMats.length]
        );
        m.renderOrder = 3;
        m.visible = false;

        // Spawn centered directly over the top coin slot, edge-on
        const rx = (Math.random() - 0.5) * 0.34;
        const rz = (Math.random() - 0.5) * 0.04;
        m.position.set(rx, 2.02, rz);
        m.rotation.set(0, 0, Math.PI / 2);
        piggyGroup.add(m);
        fallingCoins.push({
          mesh: m,
          parentGroup: piggyGroup,
          age: 0,
          delay: i * 0.125,
          duration: 0.78,
          startY: 2.02,
          targetY: pileTopY,
          startZ: rz,
          targetZ: rz,
          spinSpeed: 5.5,
        });
      }
    };

    // === 4. GRAND YELLOW SHINE + FLUID BREAK / UPGRADE ANIMATIONS ===
    const shineTextures = createGrandShineTextures();
    textures.push(shineTextures.halo, shineTextures.rays);

    // Soft luminous backdrop aura & spinning light rays (no rings or dots!)
    const skinAuraMat = trackMat(
      new THREE.SpriteMaterial({
        map: shineTextures.halo,
        color: skinRef.current.accentGlowColor,
        transparent: true,
        opacity: 0.55,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const skinAuraSprite = new THREE.Sprite(skinAuraMat);
    skinAuraSprite.position.set(0, 0.02, -1.65);
    skinAuraSprite.renderOrder = 0;
    skinAuraSprite.scale.set(4.1, 4.1, 1);
    skinAuraSprite.visible = skinRef.current.animation !== "none";
    scene.add(skinAuraSprite);

    const skinRaysMat = trackMat(
      new THREE.SpriteMaterial({
        map: shineTextures.rays,
        color: skinRef.current.trimColor,
        transparent: true,
        opacity: 0.36,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const skinRaysSprite = new THREE.Sprite(skinRaysMat);
    skinRaysSprite.position.set(0, 0.02, -1.55);
    skinRaysSprite.renderOrder = 0;
    skinRaysSprite.scale.set(4.4, 4.4, 1);
    skinRaysSprite.visible = skinRef.current.animation !== "none";
    scene.add(skinRaysSprite);

    applySkinRef.current(skinRef.current);

    const grandHaloMat = trackMat(
      new THREE.SpriteMaterial({
        map: shineTextures.halo,
        color: 0xfef08a,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const grandHaloSprite = new THREE.Sprite(grandHaloMat);
    grandHaloSprite.position.set(0, 0.05, -0.4);
    grandHaloSprite.renderOrder = 1;
    grandHaloSprite.visible = false;
    scene.add(grandHaloSprite);

    const grandRaysMat = trackMat(
      new THREE.SpriteMaterial({
        map: shineTextures.rays,
        color: 0xfde047,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const grandRaysSprite = new THREE.Sprite(grandRaysMat);
    grandRaysSprite.position.set(0, 0.05, -0.3);
    grandRaysSprite.renderOrder = 1;
    grandRaysSprite.visible = false;
    scene.add(grandRaysSprite);

    const grandCrownSparkles: { sprite: THREE.Sprite; angle: number }[] = [];
    for (let i = 0; i < 8; i++) {
      const spMat = trackMat(
        new THREE.SpriteMaterial({
          map: sparkleTex,
          color: 0xfef08a,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      const sp = new THREE.Sprite(spMat);
      sp.renderOrder = 6;
      sp.visible = false;
      scene.add(sp);
      grandCrownSparkles.push({ sprite: sp, angle: (i / 8) * Math.PI * 2 });
    }

    const BREAK_TOTAL_SEC = 4.65;
    const BREAK_SHATTER_AT = 0.85;
    const BREAK_FORM_START = 1.15;
    const BREAK_FORM_END = 3.05;

    const glassShardGeo = trackGeo(new THREE.OctahedronGeometry(0.28, 0));
    const glassShellGeo = trackGeo(
      new THREE.SphereGeometry(0.55, 6, 4, 0, Math.PI * 0.65, 0, Math.PI * 0.55)
    );
    const steelShardGeo = trackGeo(new THREE.BoxGeometry(0.28, 0.22, 0.16));
    const glassShardMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0xe0f2fe,
        emissive: 0x60a5fa,
        emissiveIntensity: 0.45,
        transparent: true,
        opacity: 0.92,
        roughness: 0.08,
        clearcoat: 1.0,
        side: THREE.DoubleSide,
      })
    );
    const steelShardMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x475569,
        metalness: 0.8,
        roughness: 0.25,
        transparent: true,
        opacity: 0.95,
      })
    );

    interface BreakShard {
      mesh: THREE.Mesh;
      vx: number;
      vy: number;
      vz: number;
      rxSpeed: number;
      rySpeed: number;
      rzSpeed: number;
      baseScale: number;
    }
    const breakShards: BreakShard[] = [];
    let activeBreak: {
      elapsed: number;
      fromVault: boolean;
      toVault: boolean;
      shattered: boolean;
      shineTriggered: boolean;
    } | null = null;

    let grandShineAge = -1;
    const GRAND_SHINE_DUR = 1.35;

    const clearBreakShards = () => {
      for (const sh of breakShards) scene.remove(sh.mesh);
      breakShards.length = 0;
    };

    const spawnBreakExplosion = (fromVault: boolean, targetIsVault: boolean) => {
      clearBreakShards();
      clearUpgradeEntities();

      const shardCount = 28;
      for (let i = 0; i < shardCount; i++) {
        const mesh = fromVault
          ? new THREE.Mesh(
              steelShardGeo,
              i % 4 === 1 ? barGoldMat : steelShardMat
            )
          : new THREE.Mesh(
              i % 2 === 0 ? glassShellGeo : glassShardGeo,
              glassShardMat
            );

        const angle = (i / shardCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.4;
        const speed = 1.7 + Math.random() * 2.1;
        mesh.position.set(
          Math.cos(angle) * 0.3,
          (Math.random() - 0.35) * 0.45,
          Math.sin(angle) * 0.3
        );
        mesh.rotation.set(
          Math.random() * Math.PI,
          Math.random() * Math.PI,
          Math.random() * Math.PI
        );
        const baseScale = 0.72 + Math.random() * 0.62;
        mesh.scale.setScalar(baseScale);
        mesh.renderOrder = 4;
        scene.add(mesh);

        breakShards.push({
          mesh,
          vx: Math.cos(angle) * speed,
          vy: 1.5 + Math.random() * 2.4,
          vz: Math.sin(angle) * speed * 0.72 + 0.45,
          rxSpeed: (Math.random() - 0.5) * 11,
          rySpeed: (Math.random() - 0.5) * 11,
          rzSpeed: (Math.random() - 0.5) * 11,
          baseScale,
        });
      }

      // Launch 18 coins upwards high above center, then fall straight into the assembling empty Piggy Bank!
      const coinCount = 18;
      for (let i = 0; i < coinCount; i++) {
        const mesh = new THREE.Mesh(
          coinGeo,
          coinMultiMats[i % coinMultiMats.length]
        );
        mesh.visible = false;
        mesh.renderOrder = 1;
        scene.add(mesh);
        tossedCoins.push({
          mesh,
          delay: i * 0.015,
          duration: 2.05 + Math.random() * 0.4,
          x0: (Math.random() - 0.5) * 0.55,
          y0: -0.05,
          z0: (Math.random() - 0.5) * 0.25,
          peakY: 1.52 + Math.random() * 0.4,
          x1: (Math.random() - 0.5) * (targetIsVault ? 0.75 : 0.62),
          y1: targetIsVault ? -0.25 : -0.34 + Math.random() * 0.2,
          z1: (Math.random() - 0.5) * 0.26,
          spinSpeed: 8 + Math.random() * 4,
          caught: false,
        });
      }
    };

    startBreakRef.current = (fromCredits: number, toCredits: number) => {
      // Only break & reform across the Vault -> Piggy threshold (500+) -> (<500)
      if (!(fromCredits >= VAULT_THRESHOLD && toCredits < VAULT_THRESHOLD)) {
        return;
      }
      clearBreakShards();
      clearUpgradeEntities();
      clearVaultDropEntities();
      resetPiggyPiecesToRest();
      activeUpgrade = null;
      activeVaultDrop = null;
      grandShineAge = -1;
      piggyCatchBounce = 0;
      activeBreak = {
        elapsed: 0,
        fromVault: true,
        toVault: false,
        shattered: false,
        shineTriggered: false,
      };
    };

    // === 5. PIGGY BREAK -> COINS TOSSED UP -> UPTURNED VAULT CATCHES -> CLOSES & RIGHTS (4.9s) ===
    const UPGRADE_TOTAL_SEC = 4.9;
    const UPGRADE_SHATTER_AT = 0.95;
    const UPGRADE_VAULT_APPEAR_AT = 1.35;
    const UPGRADE_CLOSE_START = 3.15;
    const UPGRADE_CLOSE_END = 3.85;
    const UPGRADE_RIGHT_START = 3.45;
    const UPGRADE_RIGHT_END = 4.3;

    interface TossedCoin {
      mesh: THREE.Mesh;
      delay: number;
      duration: number;
      x0: number;
      y0: number;
      z0: number;
      peakY: number;
      x1: number;
      y1: number;
      z1: number;
      spinSpeed: number;
      caught: boolean;
    }
    const tossedCoins: TossedCoin[] = [];
    let vaultCatchBounce = 0;
    let piggyCatchBounce = 0;
    let activeUpgrade: {
      elapsed: number;
      shattered: boolean;
      shineTriggered: boolean;
    } | null = null;

    const clearUpgradeEntities = () => {
      for (const tc of tossedCoins) scene.remove(tc.mesh);
      tossedCoins.length = 0;
    };

    const spawnUpgradeToss = () => {
      clearBreakShards();
      clearUpgradeEntities();

      const shardCount = 24;
      for (let i = 0; i < shardCount; i++) {
        const mesh = new THREE.Mesh(
          i % 2 === 0 ? glassShellGeo : glassShardGeo,
          glassShardMat
        );
        const angle = (i / shardCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
        const speed = 1.7 + Math.random() * 1.9;
        mesh.position.set(
          Math.cos(angle) * 0.3,
          (Math.random() - 0.35) * 0.45,
          Math.sin(angle) * 0.3
        );
        mesh.rotation.set(
          Math.random() * Math.PI,
          Math.random() * Math.PI,
          Math.random() * Math.PI
        );
        const baseScale = 0.68 + Math.random() * 0.55;
        mesh.scale.setScalar(baseScale);
        mesh.renderOrder = 4;
        scene.add(mesh);

        breakShards.push({
          mesh,
          vx: Math.cos(angle) * speed,
          vy: 1.4 + Math.random() * 2.0,
          vz: Math.sin(angle) * speed * 0.7 + 0.4,
          rxSpeed: (Math.random() - 0.5) * 10,
          rySpeed: (Math.random() - 0.5) * 10,
          rzSpeed: (Math.random() - 0.5) * 10,
          baseScale,
        });
      }

      const coinCount = 20;
      for (let i = 0; i < coinCount; i++) {
        const mesh = new THREE.Mesh(
          coinGeo,
          coinMultiMats[i % coinMultiMats.length]
        );
        mesh.visible = false;
        mesh.renderOrder = 5;
        scene.add(mesh);
        tossedCoins.push({
          mesh,
          delay: i * 0.014,
          duration: 1.8 + Math.random() * 0.32,
          x0: (Math.random() - 0.5) * 0.65,
          y0: -0.1,
          z0: (Math.random() - 0.5) * 0.35,
          peakY: 1.38 + Math.random() * 0.44,
          x1: (Math.random() - 0.5) * 0.85,
          y1: -0.12,
          z1: -0.05 + Math.random() * 0.35,
          spinSpeed: 8.5 + Math.random() * 4,
          caught: false,
        });
      }
    };

    startUpgradeRef.current = () => {
      clearBreakShards();
      clearUpgradeEntities();
      clearVaultDropEntities();
      resetPiggyPiecesToRest();
      activeBreak = null;
      activeVaultDrop = null;
      grandShineAge = -1;
      vaultCatchBounce = 0;
      piggyCatchBounce = 0;
      activeUpgrade = {
        elapsed: 0,
        shattered: false,
        shineTriggered: false,
      };
    };

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        syncRendererSize(
          entry.contentRect.width || 240,
          entry.contentRect.height || 192
        );
      }
    });
    ro.observe(host);

    const handleWindowResize = () => {
      syncRendererSize(host.clientWidth || 240, host.clientHeight || 192);
    };
    window.addEventListener("resize", handleWindowResize);

    let rafId = 0;
    let lastTimeMs = performance.now();
    let elapsed = 0;

    function animate(nowMs: number) {
      const rawDt = Math.max(0, (nowMs - lastTimeMs) / 1000);
      lastTimeMs = nowMs;
      const wallDt = Math.min(rawDt, 0.25);
      const dt = Math.min(rawDt, 0.05);
      elapsed += wallDt;

      const targetDpr = Math.min(window.devicePixelRatio || 1, 2);
      if (renderer.getPixelRatio() !== targetDpr) {
        syncRendererSize(host?.clientWidth || 240, host?.clientHeight || 192);
      }

      const st = stateRef.current;
      const smooth = (rate: number) => 1 - Math.exp(-rate * dt);
      const targetCamZ = st.isPhone ? 6.85 : 6.45;
      if (Math.abs(camera.position.z - targetCamZ) > 0.005) {
        camera.position.z += (targetCamZ - camera.position.z) * smooth(8);
      }

      let showVault = st.isVault;
      let hideBothForShatter = false;
      let breakShakeAmp = 0;
      let forceAllCracks = false;
      let reformScale = 1;
      let reformGlassAlpha = 0.27;
      let customVaultRx: number | null = null;
      let customVaultRy: number | null = null;
      let customVaultY: number | null = null;
      let customDoorAngle: number | null = null;
      let customWheelSpin: number | null = null;
      let upgradeVaultScale = 0.88;

      if (activeUpgrade) {
        activeUpgrade.elapsed += wallDt;
        const ut = activeUpgrade.elapsed;
        if (ut < UPGRADE_SHATTER_AT) {
          showVault = false;
          const ramp = easeInOutCubic(ut / UPGRADE_SHATTER_AT);
          breakShakeAmp = 0.05 + ramp * 0.16;
          forceAllCracks = true;
          crackMatLight.emissiveIntensity = 0.4 + ramp * 1.4;
          crackMatGold.emissiveIntensity = 0.5 + ramp * 1.5;
        } else if (ut < UPGRADE_VAULT_APPEAR_AT) {
          crackMatLight.emissiveIntensity = 0.22;
          crackMatGold.emissiveIntensity = 0.3;
          if (!activeUpgrade.shattered) {
            activeUpgrade.shattered = true;
            spawnUpgradeToss();
          }
          hideBothForShatter = true;
        } else if (ut < UPGRADE_TOTAL_SEC) {
          showVault = true;
          const appearP = Math.min(1, (ut - UPGRADE_VAULT_APPEAR_AT) / 0.55);
          const closeP = Math.max(
            0,
            Math.min(1, (ut - UPGRADE_CLOSE_START) / (UPGRADE_CLOSE_END - UPGRADE_CLOSE_START))
          );
          const rightP = Math.max(
            0,
            Math.min(1, (ut - UPGRADE_RIGHT_START) / (UPGRADE_RIGHT_END - UPGRADE_RIGHT_START))
          );
          const eClose = easeInOutCubic(closeP);
          const eRight = easeInOutCubic(rightP);

          upgradeVaultScale = 0.88 * Math.min(1.06, Math.max(0.1, easeOutBack(appearP)));
          customDoorAngle = -1.64 * (1 - eClose);
          customWheelSpin = 2.4 * (1 - eClose);
          customVaultRx = -1.16 + (0.11 - -1.16) * eRight;
          customVaultRy = -0.14 + (-0.34 - -0.14) * eRight;
          customVaultY = -0.26 * (1 - eRight);

          if (!activeUpgrade.shineTriggered && ut >= UPGRADE_RIGHT_END - 0.15) {
            activeUpgrade.shineTriggered = true;
            grandShineAge = 0;
          }
        } else {
          crackMatLight.emissiveIntensity = 0.22;
          crackMatGold.emissiveIntensity = 0.3;
          clearBreakShards();
          clearUpgradeEntities();
          activeUpgrade = null;
        }

        for (const tc of tossedCoins) {
          if (tc.caught) continue;
          const flyAge = ut - UPGRADE_SHATTER_AT - tc.delay;
          if (flyAge < 0) continue;
          tc.mesh.visible = true;
          const u = Math.min(1, flyAge / tc.duration);
          const oneMinus = 1 - u;
          const controlY = 2 * tc.peakY - 0.5 * (tc.y0 + tc.y1);
          tc.mesh.position.x = tc.x0 + (tc.x1 - tc.x0) * u;
          tc.mesh.position.z = tc.z0 + (tc.z1 - tc.z0) * u;
          tc.mesh.position.y =
            oneMinus * oneMinus * tc.y0 +
            2 * oneMinus * u * controlY +
            u * u * tc.y1;
          tc.mesh.rotation.x += tc.spinSpeed * wallDt;
          tc.mesh.rotation.y += tc.spinSpeed * 0.7 * wallDt;
          const sc = u > 0.86 ? Math.max(0.15, (1 - u) / 0.14) : 1;
          tc.mesh.scale.setScalar(sc);

          if (u >= 1) {
            tc.caught = true;
            scene.remove(tc.mesh);
            vaultCatchBounce = 0.55;
          }
        }
      } else if (activeBreak) {
        activeBreak.elapsed += wallDt;
        const bt = activeBreak.elapsed;
        if (bt < BREAK_SHATTER_AT) {
          showVault = activeBreak.fromVault;
          const ramp = easeInOutCubic(bt / BREAK_SHATTER_AT);
          breakShakeAmp = 0.05 + ramp * 0.16;
          forceAllCracks = true;
          crackMatLight.emissiveIntensity = 0.35 + ramp * 1.4;
          crackMatGold.emissiveIntensity = 0.45 + ramp * 1.5;
          if (showVault) {
            st.autoOpenTimer = 0.2;
          }
        } else if (bt < BREAK_FORM_START) {
          crackMatLight.emissiveIntensity = 0.22;
          crackMatGold.emissiveIntensity = 0.3;
          if (!activeBreak.shattered) {
            activeBreak.shattered = true;
            spawnBreakExplosion(activeBreak.fromVault, activeBreak.toVault);
          }
          hideBothForShatter = true;
        } else if (bt < BREAK_TOTAL_SEC) {
          crackMatLight.emissiveIntensity = 0.22;
          crackMatGold.emissiveIntensity = 0.3;
          showVault = activeBreak.toVault;
          const formP = Math.min(
            1,
            (bt - BREAK_FORM_START) / (BREAK_FORM_END - BREAK_FORM_START)
          );

          if (!activeBreak.toVault) {
            if (formP < 1) {
              const sealFade =
                formP < 0.72 ? 0 : easeInOutCubic((formP - 0.72) / 0.28);
              bodyMesh.visible = formP >= 0.72;
              reformGlassAlpha = 0.27 * sealFade;
              assemblyGlassMat.opacity =
                0.44 *
                easeOutCubic(Math.min(1, formP * 3.5)) *
                (1 - sealFade);
              assemblyGlassMat.emissiveIntensity =
                0.24 + 0.42 * Math.sin(formP * Math.PI);

              for (const pc of piggyPieces) {
                const pieceP = Math.max(
                  0,
                  Math.min(1, (formP - pc.stagger) / (1 - pc.stagger))
                );
                const eP = easeInOutCubic(pieceP);
                const inv = 1 - eP;
                const enterScale =
                  0.25 + 0.75 * easeOutCubic(Math.min(1, pieceP * 1.65));
                const swirlAngle =
                  inv * (Math.PI * 2.2 + pc.extraTurns) * pc.spinSign;
                const cosT = Math.cos(swirlAngle);
                const sinT = Math.sin(swirlAngle);
                const rx = pc.homePos.x * cosT - pc.homePos.z * sinT;
                const rz = pc.homePos.x * sinT + pc.homePos.z * cosT;
                const rLen = Math.hypot(rx, rz) || 1;
                const radialOut = inv * pc.orbitRadius;

                pc.obj.visible = pieceP > 0.01;
                pc.obj.position.set(
                  rx + (rx / rLen) * radialOut,
                  pc.homePos.y +
                    Math.sin(inv * Math.PI * 1.6 + pc.phase) *
                      pc.orbitElev *
                      inv +
                    inv * 0.35,
                  rz + (rz / rLen) * radialOut
                );
                pc.obj.rotation.set(
                  pc.homeRot.x + pc.tumbleAxis.x * inv * 4.2,
                  pc.homeRot.y + swirlAngle + pc.tumbleAxis.y * inv * 3.6,
                  pc.homeRot.z + pc.tumbleAxis.z * inv * 4.2
                );
                pc.obj.scale.setScalar(enterScale);
              }
            } else {
              resetPiggyPiecesToRest();
              reformGlassAlpha = 0.27;
            }
          } else {
            const eForm = easeOutBack(formP);
            reformScale = Math.max(0.14, Math.min(1.05, eForm));
            if (formP >= 1) reformScale = 1;
            reformGlassAlpha = 0.27 * easeOutCubic(Math.min(1, formP * 1.15));
          }

          if (!activeBreak.shineTriggered && bt >= BREAK_FORM_END) {
            activeBreak.shineTriggered = true;
            grandShineAge = 0;
          }
        } else {
          crackMatLight.emissiveIntensity = 0.22;
          crackMatGold.emissiveIntensity = 0.3;
          clearBreakShards();
          clearUpgradeEntities();
          resetPiggyPiecesToRest();
          activeBreak = null;
        }

        // Parabolic tossed coins rising up, then caught inside the forming Piggy Bank / Vault!
        for (const tc of tossedCoins) {
          if (tc.caught) continue;
          const flyAge = bt - BREAK_SHATTER_AT - tc.delay;
          if (flyAge < 0) continue;
          tc.mesh.visible = true;
          const u = Math.min(1, flyAge / tc.duration);
          const oneMinus = 1 - u;
          const controlY = 2 * tc.peakY - 0.5 * (tc.y0 + tc.y1);
          tc.mesh.position.x = tc.x0 + (tc.x1 - tc.x0) * u;
          tc.mesh.position.z = tc.z0 + (tc.z1 - tc.z0) * u;
          tc.mesh.position.y =
            oneMinus * oneMinus * tc.y0 +
            2 * oneMinus * u * controlY +
            u * u * tc.y1;
          tc.mesh.rotation.x += tc.spinSpeed * wallDt;
          tc.mesh.rotation.y += tc.spinSpeed * 0.7 * wallDt;
          const sc = u > 0.88 ? Math.max(0.12, (1 - u) / 0.12) : 1;
          tc.mesh.scale.setScalar(sc);

          if (u >= 1) {
            tc.caught = true;
            scene.remove(tc.mesh);
            if (activeBreak?.toVault) vaultCatchBounce = 0.45;
            else piggyCatchBounce = 0.45;
          }
        }
      } else if (activeVaultDrop) {
        activeVaultDrop.elapsed += wallDt;
        const vt = activeVaultDrop.elapsed;
        showVault = true;

        if (vt < VAULT_DROP_TOTAL_SEC) {
          const openP = Math.min(1, vt / VAULT_DROP_OPEN_END);
          const closeP = Math.max(
            0,
            Math.min(
              1,
              (vt - VAULT_DROP_CLOSE_START) /
                (VAULT_DROP_CLOSE_END - VAULT_DROP_CLOSE_START)
            )
          );
          const rightP = Math.max(
            0,
            Math.min(
              1,
              (vt - VAULT_DROP_RIGHT_START) /
                (VAULT_DROP_RIGHT_END - VAULT_DROP_RIGHT_START)
            )
          );

          const eOpen = easeInOutCubic(openP);
          const eClose = easeInOutCubic(closeP);
          const eRight = easeInOutCubic(rightP);

          const openRx =
            activeVaultDrop.startRx + (-1.16 - activeVaultDrop.startRx) * eOpen;
          const openRy =
            activeVaultDrop.startRy + (-0.14 - activeVaultDrop.startRy) * eOpen;
          const openY =
            activeVaultDrop.startY + (-0.26 - activeVaultDrop.startY) * eOpen;
          const openDoor =
            activeVaultDrop.startDoor +
            (-1.64 - activeVaultDrop.startDoor) * eOpen;
          const openWheel =
            activeVaultDrop.startWheel +
            (2.4 - activeVaultDrop.startWheel) * eOpen;

          customDoorAngle = openDoor * (1 - eClose);
          customWheelSpin = openWheel * (1 - eClose);
          customVaultRx = openRx + (0.11 - openRx) * eRight;
          customVaultRy = openRy + (-0.34 - openRy) * eRight;
          customVaultY = openY * (1 - eRight);

          if (
            !activeVaultDrop.shineTriggered &&
            vt >= VAULT_DROP_RIGHT_END - 0.12
          ) {
            activeVaultDrop.shineTriggered = true;
            grandShineAge = 0;
          }
        } else {
          clearVaultDropEntities();
          activeVaultDrop = null;
        }

        for (const vc of vaultDropCoins) {
          if (vc.caught) continue;
          const flyAge = vt - vc.delay;
          if (flyAge < 0) continue;
          vc.mesh.visible = true;
          const u = Math.min(1, flyAge / vc.duration);
          const easeY = u * u * 0.7 + u * 0.3;
          vc.mesh.position.x = vc.x0 + (vc.x1 - vc.x0) * u;
          vc.mesh.position.z = vc.z0 + (vc.z1 - vc.z0) * u;
          vc.mesh.position.y = vc.y0 + (vc.y1 - vc.y0) * easeY;
          vc.mesh.rotation.x += vc.spinSpeed * wallDt;
          vc.mesh.rotation.y += vc.spinSpeed * 0.7 * wallDt;
          const fadeIn = Math.min(1, u / 0.16);
          const fadeOut = u > 0.84 ? Math.max(0.14, (1 - u) / 0.16) : 1;
          vc.mesh.scale.setScalar((0.35 + 0.65 * fadeIn) * fadeOut);

          if (u >= 1) {
            vc.caught = true;
            scene.remove(vc.mesh);
            vaultCatchBounce = 0.52;
          }
        }
      }

      // Grand Yellow Shine aura after object finishes transforming!
      if (grandShineAge >= 0) {
        grandShineAge += wallDt;
        if (grandShineAge >= GRAND_SHINE_DUR) {
          grandShineAge = -1;
          grandHaloSprite.visible = false;
          grandRaysSprite.visible = false;
          for (const gc of grandCrownSparkles) gc.sprite.visible = false;
        } else {
          const gp = grandShineAge / GRAND_SHINE_DUR;
          const fadeEnv =
            gp < 0.22
              ? easeOutCubic(gp / 0.22)
              : Math.max(0, 1 - easeInOutCubic((gp - 0.22) / 0.78));
          const bloomScale = 2.0 + easeOutCubic(gp) * 3.1;
          grandHaloSprite.visible = true;
          grandHaloSprite.scale.set(bloomScale, bloomScale, 1);
          grandHaloMat.opacity = 0.92 * fadeEnv;

          grandRaysSprite.visible = true;
          const rayScale = 2.4 + easeOutCubic(gp) * 3.6;
          grandRaysSprite.scale.set(rayScale, rayScale, 1);
          grandRaysMat.rotation = elapsed * 0.9;
          grandRaysMat.opacity = 0.78 * fadeEnv;

          const crownR = 1.0 + easeOutCubic(gp) * 1.15;
          grandCrownSparkles.forEach((gc, idx) => {
            gc.sprite.visible = true;
            const a = gc.angle + elapsed * 0.65;
            gc.sprite.position.set(
              Math.cos(a) * crownR,
              Math.sin(a) * crownR * 0.78 + 0.05,
              0.65
            );
            const spSize = (0.35 + 0.25 * Math.sin(elapsed * 8 + idx)) * fadeEnv;
            gc.sprite.scale.set(spSize, spSize, 1);
            gc.sprite.material.opacity = fadeEnv;
          });
        }
      } else {
        grandHaloSprite.visible = false;
        grandRaysSprite.visible = false;
        for (const gc of grandCrownSparkles) gc.sprite.visible = false;
      }

      glassMat.opacity = activeBreak
        ? reformGlassAlpha
        : skinRef.current.glassOpacity;

      if (breakShards.length > 0) {
        const shatterAge = activeUpgrade
          ? Math.max(0, activeUpgrade.elapsed - UPGRADE_SHATTER_AT)
          : activeBreak
            ? Math.max(0, activeBreak.elapsed - BREAK_SHATTER_AT)
            : 2;
        const shatterWindow = activeUpgrade
          ? 1.15
          : BREAK_FORM_START - BREAK_SHATTER_AT + 0.4;
        const fadeT = Math.min(1, shatterAge / shatterWindow);
        const shardScaleMult = fadeT > 0.55 ? Math.max(0.01, (1 - fadeT) / 0.45) : 1;
        for (const sh of breakShards) {
          sh.vy -= 5.8 * wallDt;
          sh.mesh.position.x += sh.vx * wallDt;
          sh.mesh.position.y += sh.vy * wallDt;
          sh.mesh.position.z += sh.vz * wallDt;
          sh.mesh.rotation.x += sh.rxSpeed * wallDt;
          sh.mesh.rotation.y += sh.rySpeed * wallDt;
          sh.mesh.rotation.z += sh.rzSpeed * wallDt;
          sh.mesh.scale.setScalar(sh.baseScale * shardScaleMult);
        }
      }

      piggyGroup.visible = !hideBothForShatter && !showVault;
      vaultGroup.visible = !hideBothForShatter && showVault;

      // Flashy full-body animated skin effects (pure glow & color waves — no hard rings or dots!)
      const activeSkin = skinRef.current;
      const pulseWave = 0.5 + 0.5 * Math.sin(elapsed * 3.8);
      if (activeSkin.animation !== "none") {
        skinAuraSprite.visible = !hideBothForShatter;
        skinRaysSprite.visible = !hideBothForShatter;
        const auraPulse = 3.9 + pulseWave * 0.95;
        skinAuraSprite.scale.set(auraPulse, auraPulse, 1);
        const rayPulse = 4.2 + pulseWave * 1.15;
        skinRaysSprite.scale.set(rayPulse, rayPulse, 1);
        skinRaysMat.rotation = elapsed * (activeSkin.animation === "plasma" ? 1.15 : 0.72);
        skinAuraMat.opacity = 0.52 + pulseWave * 0.34;
        skinRaysMat.opacity = 0.30 + pulseWave * 0.30;

        if (activeSkin.animation === "rainbow") {
          const h1 = (elapsed * 0.22) % 1;
          const h2 = (h1 + 0.33) % 1;
          const h3 = (h1 + 0.66) % 1;
          const fast = 0.5 + 0.5 * Math.sin(elapsed * 6.0);
          glassMat.color.setHSL(h1, 0.95, 0.70);
          glassMat.emissive.setHSL(h2, 1.0, 0.56);
          glassMat.emissiveIntensity = 0.38 + fast * 0.24;
          assemblyGlassMat.color.setHSL(h1, 0.95, 0.76);
          assemblyGlassMat.emissive.setHSL(h2, 1.0, 0.58);
          steelMat.color.setHSL(h2, 0.68, 0.26);
          steelMat.emissive.setHSL(h3, 0.95, 0.36);
          steelMat.emissiveIntensity = 0.34 + pulseWave * 0.22;
          vaultDoorMat.color.setHSL(h1, 0.96, 0.52);
          vaultDoorMat.emissive.setHSL(h2, 1.0, 0.48);
          vaultDoorMat.emissiveIntensity = 0.62 + fast * 0.38;
          vaultTrimMat.color.setHSL(h3, 1.0, 0.66);
          vaultTrimMat.emissive.setHSL(h1, 1.0, 0.54);
          vaultTrimMat.emissiveIntensity = 0.58 + fast * 0.34;
          vaultAccentMat.color.setHSL(h2, 1.0, 0.68);
          vaultAccentMat.opacity = 0.78 + fast * 0.22;
          skinAuraMat.color.setHSL(h1, 1.0, 0.60);
          skinRaysMat.color.setHSL(h3, 1.0, 0.68);
          rimLight.color.setHSL(h2, 1.0, 0.72);
          gleamLight.color.setHSL(h3, 1.0, 0.72);
          if (grandShineAge < 0) gleamLight.intensity = 4.6 + fast * 2.2;
        } else if (activeSkin.animation === "aurora") {
          // Vivid northern-lights emerald -> electric cyan -> neon violet
          const t = 0.5 + 0.5 * Math.sin(elapsed * 1.15);
          const h1 = 0.40 + t * 0.38;
          const h2 = 0.56 - t * 0.16;
          const h3 = (h1 + 0.18) % 1;
          glassMat.color.setHSL(h1, 0.88, 0.72);
          glassMat.emissive.setHSL(h2, 1.0, 0.52);
          glassMat.emissiveIntensity = 0.36 + pulseWave * 0.24;
          steelMat.color.setHSL(h2, 0.62, 0.22);
          steelMat.emissive.setHSL(h1, 0.92, 0.34);
          steelMat.emissiveIntensity = 0.30 + pulseWave * 0.22;
          vaultDoorMat.color.setHSL(h1, 0.92, 0.48);
          vaultDoorMat.emissive.setHSL(h2, 1.0, 0.44);
          vaultDoorMat.emissiveIntensity = 0.58 + pulseWave * 0.38;
          vaultTrimMat.color.setHSL(h2, 0.95, 0.68);
          vaultTrimMat.emissive.setHSL(h3, 1.0, 0.54);
          vaultTrimMat.emissiveIntensity = 0.54 + pulseWave * 0.30;
          vaultAccentMat.color.setHSL(h2, 1.0, 0.70);
          vaultAccentMat.opacity = 0.76 + pulseWave * 0.24;
          skinAuraMat.color.setHSL(h1, 0.96, 0.58);
          skinRaysMat.color.setHSL(h2, 0.96, 0.66);
          rimLight.color.setHSL(h2, 0.95, 0.74);
          gleamLight.color.setHSL(h3, 0.95, 0.74);
          if (grandShineAge < 0) gleamLight.intensity = 4.4 + pulseWave * 2.0;
        } else if (activeSkin.animation === "plasma") {
          // Explosive molten gold / solar orange / hot magenta breathing flare
          const t = 0.5 + 0.5 * Math.sin(elapsed * 2.8);
          const h1 = 0.01 + t * 0.11;
          const h2 = (0.95 + (1 - t) * 0.08) % 1;
          const fastPulse = 0.5 + 0.5 * Math.sin(elapsed * 7.2);
          glassMat.color.setHSL(h1, 1.0, 0.68);
          glassMat.emissive.setHSL(h2, 1.0, 0.52);
          glassMat.emissiveIntensity = 0.40 + fastPulse * 0.30;
          steelMat.color.setHSL(0.01, 0.70, 0.18);
          steelMat.emissive.setHSL(h1, 1.0, 0.36);
          steelMat.emissiveIntensity = 0.36 + fastPulse * 0.28;
          vaultDoorMat.color.setHSL(h1, 1.0, 0.50);
          vaultDoorMat.emissive.setHSL(h2, 1.0, 0.46);
          vaultDoorMat.emissiveIntensity = 0.68 + fastPulse * 0.42;
          vaultTrimMat.color.setHSL(0.12 + t * 0.03, 1.0, 0.68);
          vaultTrimMat.emissive.setHSL(0.05, 1.0, 0.54);
          vaultTrimMat.emissiveIntensity = 0.65 + fastPulse * 0.35;
          vaultAccentMat.color.setHSL(0.13, 1.0, 0.72);
          vaultAccentMat.opacity = 0.80 + fastPulse * 0.20;
          skinAuraMat.color.setHSL(0.06, 1.0, 0.58);
          skinRaysMat.color.setHSL(0.13, 1.0, 0.68);
          rimLight.color.setHSL(0.08, 1.0, 0.68);
          gleamLight.color.setHSL(0.12, 1.0, 0.74);
          if (grandShineAge < 0) gleamLight.intensity = 4.8 + fastPulse * 2.6;
        } else if (activeSkin.animation === "holo") {
          // Ultra-shiny iridescent cyan -> electric orchid -> champagne gold sweep
          const h1 = (0.50 + Math.sin(elapsed * 1.45) * 0.28 + 1) % 1;
          const h2 = (h1 + 0.34) % 1;
          const h3 = (h1 + 0.62) % 1;
          const shimmer = 0.5 + 0.5 * Math.sin(elapsed * 5.8);
          glassMat.color.setHSL(h1, 0.85, 0.80);
          glassMat.emissive.setHSL(h2, 0.96, 0.60);
          glassMat.emissiveIntensity = 0.34 + shimmer * 0.24;
          steelMat.color.setHSL(h2, 0.52, 0.28);
          steelMat.emissive.setHSL(h1, 0.90, 0.38);
          steelMat.emissiveIntensity = 0.30 + shimmer * 0.24;
          vaultDoorMat.color.setHSL(h1, 0.92, 0.62);
          vaultDoorMat.emissive.setHSL(h2, 0.96, 0.52);
          vaultDoorMat.emissiveIntensity = 0.58 + shimmer * 0.34;
          vaultTrimMat.color.setHSL(h3, 0.95, 0.76);
          vaultTrimMat.emissive.setHSL(h1, 0.95, 0.58);
          vaultTrimMat.emissiveIntensity = 0.54 + shimmer * 0.32;
          vaultAccentMat.color.setHSL(h1, 1.0, 0.78);
          vaultAccentMat.opacity = 0.76 + shimmer * 0.24;
          skinAuraMat.color.setHSL(h1, 0.95, 0.70);
          skinRaysMat.color.setHSL(h2, 0.95, 0.74);
          rimLight.color.setHSL(h2, 0.95, 0.80);
          gleamLight.color.setHSL(h3, 0.95, 0.80);
          if (grandShineAge < 0) gleamLight.intensity = 4.5 + shimmer * 2.1;
        }
      } else {
        skinAuraSprite.visible = false;
        skinRaysSprite.visible = false;
        vaultAccentMat.opacity = 0.68 + 0.22 * pulseWave;
      }

      // Sweeping light position + grand yellow shine flare + staggered gleam
      gleamLight.position.x = Math.sin(elapsed * (activeSkin.animation !== "none" ? 3.1 : 2.0)) * 2.7;
      gleamLight.position.y = 0.7 + Math.cos(elapsed * (activeSkin.animation !== "none" ? 2.4 : 1.4)) * 0.9;
      if (grandShineAge >= 0) {
        gleamLight.intensity = 7.2;
      } else if (activeSkin.animation === "none") {
        gleamLight.intensity = 3.6;
      }
      coinFaceMats.forEach((mat, idx) => {
        const wave = 0.5 + 0.5 * Math.sin(elapsed * 3.4 + idx * 1.05);
        mat.emissiveIntensity = 0.14 + wave * 0.24;
      });

      if (!showVault) {
        const targetCoins =
          st.credits <= 0
            ? 0
            : Math.min(
                piggyCoinMeshes.length,
                Math.max(
                  2,
                  Math.ceil((st.credits / VAULT_THRESHOLD) * piggyCoinMeshes.length)
                )
              );

        let visibleCount = targetCoins;
        let allowSparkles = true;
        if (activeBreak && !activeBreak.toVault) {
          // Forming Piggy Bank starts completely empty and fills ONLY as falling coins land inside it!
          const totalTossed = tossedCoins.length;
          const caughtCount = tossedCoins.reduce(
            (acc, tc) => acc + (tc.caught ? 1 : 0),
            0
          );
          visibleCount =
            totalTossed > 0
              ? Math.floor((caughtCount / totalTossed) * targetCoins)
              : 0;
          allowSparkles = caughtCount > 0;
        }

        piggyCoinMeshes.forEach((m, idx) => {
          m.visible = idx < visibleCount;
        });

        piggySparkles.forEach((sp) => {
          sp.sprite.visible = allowSparkles && st.credits >= sp.minCreds;
          if (sp.sprite.visible) {
            const s =
              0.15 + 0.2 * (0.5 + 0.5 * Math.sin(elapsed * 4.2 + sp.phase));
            sp.sprite.scale.set(s, s, 1);
            sp.sprite.material.opacity =
              0.3 + 0.7 * (0.5 + 0.5 * Math.sin(elapsed * 4.2 + sp.phase));
          }
        });

        const suppressCracksDuringAssembly =
          activeBreak && !activeBreak.toVault && activeBreak.elapsed < BREAK_FORM_END;
        const crack = forceAllCracks
          ? 3
          : suppressCracksDuringAssembly
            ? 0
            : st.credits >= 420
              ? 3
              : st.credits >= 280
                ? 2
                : st.credits >= 150
                  ? 1
                  : 0;
        crackStage1.forEach((l) => (l.visible = crack >= 1));
        crackStage2.forEach((l) => (l.visible = crack >= 2));
        crackStage3.forEach((l) => (l.visible = crack >= 3));

        if (breakShakeAmp > 0) {
          piggyGroup.position.x = Math.sin(elapsed * 52) * breakShakeAmp;
          piggyGroup.position.y = Math.cos(elapsed * 47) * breakShakeAmp * 0.7;
          piggyGroup.rotation.z = Math.sin(elapsed * 40) * breakShakeAmp * 1.8;
        } else if (st.clickShake > 0.002) {
          piggyGroup.rotation.z =
            Math.sin(elapsed * 20) * st.clickShake * 0.15;
          st.clickShake *= Math.pow(0.02, dt);
        } else {
          piggyGroup.position.x += (0 - piggyGroup.position.x) * smooth(14);
          piggyGroup.rotation.z += (0 - piggyGroup.rotation.z) * smooth(12);
        }

        if (activeBreak && reformScale !== 1) {
          piggyGroup.position.y = -piggyCatchBounce * 0.1;
          piggyGroup.scale.setScalar(reformScale);
          if (piggyCatchBounce > 0.002) piggyCatchBounce *= Math.pow(0.015, dt);
        } else if (piggyCatchBounce > 0.002) {
          piggyGroup.position.y = -piggyCatchBounce * 0.12;
          const sx = 1 + piggyCatchBounce * 0.06;
          const sy = 1 - piggyCatchBounce * 0.06;
          piggyGroup.scale.set(sx, sy, sx);
          piggyCatchBounce *= Math.pow(0.015, dt);
        } else if (st.dropBounce > 0.002) {
          piggyGroup.position.y = -st.dropBounce * 0.12;
          const sx = 1 + st.dropBounce * 0.06;
          const sy = 1 - st.dropBounce * 0.06;
          piggyGroup.scale.set(sx, sy, sx);
          st.dropBounce *= Math.pow(0.015, dt);
        } else if (breakShakeAmp === 0) {
          piggyGroup.position.y += (0 - piggyGroup.position.y) * smooth(12);
          piggyGroup.scale.lerp(new THREE.Vector3(1, 1, 1), smooth(12));
        }

        // Skin-specific 3D movement choreographies
        let moveX = 0;
        let moveY = 0;
        let moveRz = 0;
        let moveRyAdd = 0;
        let moveRxAdd = 0;
        let moveScale = 1;
        if (activeSkin.animation === "rainbow") {
          // Playful Figure-8 Dance + joyful tilt wobble + rhythmic bounce
          moveX = Math.sin(elapsed * 1.8) * 0.14;
          moveY = Math.sin(elapsed * 3.6) * 0.10;
          moveRz = Math.sin(elapsed * 2.4) * 0.09;
          moveRyAdd = Math.sin(elapsed * 1.8) * 0.36;
          moveRxAdd = Math.cos(elapsed * 3.6) * 0.08;
        } else if (activeSkin.animation === "aurora") {
          // Dreamy weightless float & wide graceful side-to-side drift
          moveX = Math.sin(elapsed * 0.9) * 0.18;
          moveY = Math.sin(elapsed * 1.45) * 0.14;
          moveRz = Math.sin(elapsed * 0.9) * 0.055;
          moveRyAdd = Math.sin(elapsed * 0.75) * 0.28;
          moveRxAdd = Math.sin(elapsed * 1.2) * 0.07;
        } else if (activeSkin.animation === "plasma") {
          // Energetic Reactor Pulse + snappy micro-hop + subtle power vibration
          const hop = Math.abs(Math.sin(elapsed * 3.8));
          const flare = Math.pow(0.5 + 0.5 * Math.sin(elapsed * 5.2), 3);
          moveX = Math.sin(elapsed * 34) * flare * 0.032;
          moveY = hop * 0.13;
          moveRz = Math.sin(elapsed * 28) * flare * 0.045;
          moveScale = 1 + 0.055 * flare;
          moveRyAdd = Math.sin(elapsed * 2.1) * 0.22;
        } else if (activeSkin.animation === "holo") {
          // Sleek 360° Showcase Turntable spin + wave tilt
          moveY = Math.sin(elapsed * 1.9) * 0.07;
          moveRyAdd = elapsed * 0.85;
          moveRxAdd = Math.sin(elapsed * 1.4) * 0.12;
          moveRz = Math.cos(elapsed * 1.4) * 0.05;
        }

        if (breakShakeAmp === 0 && !activeBreak && piggyCatchBounce <= 0.002 && st.dropBounce <= 0.002) {
          piggyGroup.position.x += (moveX - piggyGroup.position.x) * smooth(10);
          piggyGroup.position.y += (moveY - piggyGroup.position.y) * smooth(10);
          if (st.clickShake <= 0.002) {
            piggyGroup.rotation.z += (moveRz - piggyGroup.rotation.z) * smooth(10);
          }
          if (activeSkin.animation === "plasma") {
            piggyGroup.scale.lerp(new THREE.Vector3(moveScale, moveScale, moveScale), smooth(14));
          }
        }
        const targetRy =
          activeSkin.animation === "holo"
            ? moveRyAdd + st.hoverX * 0.45
            : -0.36 + st.hoverX * 0.45 + Math.sin(elapsed * 0.9) * 0.07 + moveRyAdd;
        const targetRx = 0.12 - st.hoverY * 0.25 + moveRxAdd;
        piggyGroup.rotation.y += (targetRy - piggyGroup.rotation.y) * smooth(5);
        piggyGroup.rotation.x += (targetRx - piggyGroup.rotation.x) * smooth(5);
      } else {
        if (st.autoOpenTimer > 0) {
          st.autoOpenTimer = Math.max(0, st.autoOpenTimer - wallDt);
        }
        const openNow =
          activeUpgrade || activeVaultDrop
            ? (customDoorAngle ?? 0) < -0.1
            : st.vaultOpen || st.autoOpenTimer > 0;
        if (customDoorAngle !== null && customWheelSpin !== null) {
          doorPivot.rotation.y = customDoorAngle;
          wheelGroup.rotation.z = customWheelSpin;
        } else {
          const targetDoorAngle = openNow ? -1.16 : 0;
          const targetWheelSpin = openNow ? 2.2 : 0;
          doorPivot.rotation.y +=
            (targetDoorAngle - doorPivot.rotation.y) * smooth(8);
          wheelGroup.rotation.z +=
            (targetWheelSpin - wheelGroup.rotation.z) * smooth(8);
        }

        let vMoveX = 0;
        let vMoveY = 0;
        let vMoveRz = 0;
        let vMoveRyAdd = 0;
        let vMoveRxAdd = 0;
        let vScaleMult = 1;
        if (!activeUpgrade && !activeVaultDrop) {
          if (activeSkin.animation === "rainbow") {
            vMoveX = Math.sin(elapsed * 1.8) * 0.12;
            vMoveY = Math.sin(elapsed * 3.6) * 0.09;
            vMoveRz = Math.sin(elapsed * 2.4) * 0.07;
            vMoveRyAdd = Math.sin(elapsed * 1.6) * 0.28;
            vMoveRxAdd = Math.cos(elapsed * 3.2) * 0.06;
          } else if (activeSkin.animation === "aurora") {
            vMoveX = Math.sin(elapsed * 0.9) * 0.15;
            vMoveY = Math.sin(elapsed * 1.45) * 0.12;
            vMoveRz = Math.sin(elapsed * 0.9) * 0.05;
            vMoveRyAdd = Math.sin(elapsed * 0.75) * 0.24;
            vMoveRxAdd = Math.sin(elapsed * 1.2) * 0.06;
          } else if (activeSkin.animation === "plasma") {
            const hop = Math.abs(Math.sin(elapsed * 3.8));
            const flare = Math.pow(0.5 + 0.5 * Math.sin(elapsed * 5.2), 3);
            vMoveX = Math.sin(elapsed * 34) * flare * 0.028;
            vMoveY = hop * 0.11;
            vMoveRz = Math.sin(elapsed * 28) * flare * 0.038;
            vScaleMult = 1 + 0.05 * flare;
            vMoveRyAdd = Math.sin(elapsed * 2.0) * 0.20;
          } else if (activeSkin.animation === "holo") {
            vMoveY = Math.sin(elapsed * 1.9) * 0.06;
            vMoveRyAdd = Math.sin(elapsed * 1.05) * 0.62;
            vMoveRxAdd = Math.sin(elapsed * 1.4) * 0.10;
            vMoveRz = Math.cos(elapsed * 1.4) * 0.04;
          }
        }

        if (breakShakeAmp > 0) {
          vaultGroup.position.x = Math.sin(elapsed * 52) * breakShakeAmp;
          vaultGroup.position.y = Math.cos(elapsed * 47) * breakShakeAmp * 0.7;
          vaultGroup.rotation.z = Math.sin(elapsed * 40) * breakShakeAmp * 1.4;
        } else if (vaultCatchBounce > 0.002) {
          vaultGroup.position.x += (0 - vaultGroup.position.x) * smooth(14);
          vaultGroup.position.y =
            (customVaultY ?? 0) - vaultCatchBounce * 0.11;
          vaultGroup.rotation.z += (0 - vaultGroup.rotation.z) * smooth(12);
          vaultCatchBounce *= Math.pow(0.015, dt);
        } else {
          const restY = (customVaultY ?? 0) + vMoveY;
          vaultGroup.position.x += (vMoveX - vaultGroup.position.x) * smooth(10);
          vaultGroup.position.y += (restY - vaultGroup.position.y) * smooth(10);
          vaultGroup.rotation.z += (vMoveRz - vaultGroup.rotation.z) * smooth(10);
        }

        vaultGroup.scale.setScalar(
          activeUpgrade
            ? upgradeVaultScale
            : activeBreak && reformScale !== 1
              ? 0.88 * reformScale
              : 0.88 * vScaleMult
        );

        vaultSparkles.forEach((sp) => {
          sp.sprite.visible = openNow;
          if (openNow) {
            const s =
              0.18 + 0.22 * (0.5 + 0.5 * Math.sin(elapsed * 4.5 + sp.phase));
            sp.sprite.scale.set(s, s, 1);
          }
        });

        if (customVaultRx !== null && customVaultRy !== null) {
          vaultGroup.rotation.x = customVaultRx;
          vaultGroup.rotation.y = customVaultRy;
        } else {
          const targetRy =
            -0.34 + st.hoverX * 0.35 + Math.sin(elapsed * 0.6) * 0.05 + vMoveRyAdd;
          const targetRx = 0.11 - st.hoverY * 0.2 + vMoveRxAdd;
          vaultGroup.rotation.y += (targetRy - vaultGroup.rotation.y) * smooth(5);
          vaultGroup.rotation.x += (targetRx - vaultGroup.rotation.x) * smooth(5);
        }
      }

      for (let i = fallingCoins.length - 1; i >= 0; i--) {
        const fc = fallingCoins[i];
        fc.age += wallDt;
        const fallTime = fc.age - fc.delay;
        if (fallTime < 0) continue;

        fc.mesh.visible = true;
        const p = Math.min(1, fallTime / fc.duration);
        // Accelerate smoothly downward into piggy slot
        const easeY = p * p * 0.65 + p * 0.35;
        fc.mesh.position.y = fc.startY + (fc.targetY - fc.startY) * easeY;
        fc.mesh.rotation.y += fc.spinSpeed * wallDt;

        // Smooth scale fade-in at top, tuck shrink onto pile at landing
        const fadeIn = Math.min(1, p / 0.18);
        const fadeOut = p > 0.88 ? (1 - p) / 0.12 : 1;
        const sc = 0.3 + 0.7 * fadeIn * fadeOut;
        fc.mesh.scale.setScalar(Math.max(0.05, sc));

        if (p >= 1) {
          fc.parentGroup.remove(fc.mesh);
          fallingCoins.splice(i, 1);
          st.dropBounce = 0.68;
        }
      }

      renderer.render(scene, camera);
      rafId = requestAnimationFrame(animate);
    }

    rafId = requestAnimationFrame(animate);

    return () => {
      applySkinRef.current = null;
      cancelAnimationFrame(rafId);
      ro.disconnect();
      window.removeEventListener("resize", handleWindowResize);
      renderer.domElement.removeEventListener(
        "webglcontextlost",
        handleContextLost
      );
      for (const fc of fallingCoins) fc.parentGroup.remove(fc.mesh);
      clearBreakShards();
      clearUpgradeEntities();
      clearVaultDropEntities();
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
      for (const t of textures) t.dispose();
      envRT.dispose();
      renderer.dispose();
    };
  }, []);

  function handleClick() {
    if (isVault) {
      playSound("vaultToggle");
      setVaultOpen((prev) => !prev);
      setBurstText({
        key: Date.now(),
        text: `★ ∞ Vault • ${credits} Credits (${formatMoney(moneyMinor, currencySymbol)})`,
      });
    } else {
      playSound("piggyTap");
      stateRef.current.clickShake = 1.0;
      setBurstText({
        key: Date.now(),
        text: `★ ${credits} Credits • ${formatMoney(moneyMinor, currencySymbol)}`,
      });
    }
  }

  return (
    <div className="relative flex flex-col items-center select-none touch-pan-y">
      {burstText && (
        <div
          key={burstText.key}
          className="pointer-events-none absolute -top-4 left-1/2 -translate-x-1/2 z-20 whitespace-nowrap rounded-full bg-yellow-300 text-slate-950 px-3 sm:px-3.5 py-1 text-[11px] sm:text-xs font-extrabold shadow-lg shadow-amber-500/30 animate-coin-float max-w-[90vw] truncate"
        >
          {burstText.text}
        </div>
      )}

      <button
        type="button"
        onClick={handleClick}
        onPointerMove={(e) => {
          if (e.pointerType === "touch") return;
          const rect = e.currentTarget.getBoundingClientRect();
          stateRef.current.hoverX =
            ((e.clientX - rect.left) / rect.width - 0.5) * 2;
          stateRef.current.hoverY =
            ((e.clientY - rect.top) / rect.height - 0.5) * 2;
        }}
        onPointerLeave={() => {
          stateRef.current.hoverX = 0;
          stateRef.current.hoverY = 0;
        }}
        onPointerUp={() => {
          stateRef.current.hoverX = 0;
          stateRef.current.hoverY = 0;
        }}
        title={
          isVault
            ? vaultOpen
              ? `${isPhone ? "Tap" : "Click"} to close 3D Bank Vault`
              : `${isPhone ? "Tap" : "Click"} to open 3D Bank Vault`
            : `${isPhone ? "Tap" : "Click"} to shake 3D Piggy Bank`
        }
        aria-label={
          webglFailed
            ? isVault
              ? `Bank Vault storing ${credits} credits. ${isPhone ? "Tap" : "Click"} to ${vaultOpen ? "close" : "open"}.`
              : `Piggy Bank holding ${credits} credits. ${isPhone ? "Tap" : "Click"} to shake.`
            : isVault
              ? `3D Bank Vault storing ${credits} credits. ${isPhone ? "Tap" : "Click"} to ${vaultOpen ? "close" : "open"}.`
              : `3D Glass Piggy Bank holding ${credits} credits. ${isPhone ? "Tap" : "Click"} to shake.`
        }
        className="relative cursor-pointer touch-pan-y bg-transparent border-0 p-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 rounded-3xl"
      >
        {webglFailed ? (
          <div
            className={`px-4 py-3 rounded-2xl bg-gradient-to-br ${skinDef.fallbackGradient} border border-white/10 flex flex-col items-center justify-center gap-1 text-yellow-300`}
          >
            <span className="text-5xl leading-none">{isVault ? "🏦" : "🐷"}</span>
            <span className="text-[11px] font-bold">{credits} Credits</span>
          </div>
        ) : (
          <div
            ref={containerRef}
            className={
              isPhone ? "w-40 h-32 xs:w-44 xs:h-36" : "w-48 h-40 sm:w-60 sm:h-48"
            }
          />
        )}
      </button>
    </div>
  );
}
