/*
 * Sakura (Cherry-Blossom) Branch Layer
 * Draws organic growing cherry branches framing the edges and corners,
 * deep-pink buds opening into shaded 5-petal blossoms, glowing dust motes,
 * and drifting petals in a smooth looping cycle.
 */
(() => {
  "use strict";

  const LOOP = true;            // repeat the grow -> bloom -> hold -> shed -> regrow cycle
  const CYCLE_SECONDS = 26;     // total duration of one sakura cycle in seconds
  const GROW_SECONDS = 5.5;     // seconds for branches, buds, and blossoms to grow in
  const MAX_PETALS = 28;        // maximum simultaneous drifting petals

  const canvas = document.getElementById("flowers");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");

  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const PETAL_CAP = reduceMotion ? Math.min(MAX_PETALS, 10) : MAX_PETALS;
  const SWAY_SCALE = reduceMotion ? 0.25 : 1.0;

  let enabled = true;
  let W = 0, H = 0;
  let branches = [];
  let blooms = [];
  let dust = [];
  let petals = [];
  let sprites = null;

  const previewT = new URLSearchParams(location.search).get("t");
  let animTime = previewT !== null ? Math.max(0, parseFloat(previewT) || 0) : 0;
  let lastNow = performance.now();
  let lastCycleIndex = -1;

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const smooth = (a, b, x) => {
    const t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };
  const hash = (a, b, c = 0) => {
    const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const isDarkTheme = () => document.body.dataset.theme !== "paper";

  // Pre-render sakura blossoms, half-open blossoms, buds, petals, and haze once per theme.
  function makeSprite(size, drawFn) {
    const c = document.createElement("canvas");
    c.width = size;
    c.height = size;
    const sctx = c.getContext("2d");
    sctx.translate(size / 2, size / 2);
    drawFn(sctx, size);
    return c;
  }

  function drawNotchedPetal(sctx, len, wid, fillStyle, highlightStyle) {
    sctx.beginPath();
    sctx.moveTo(0, 0);
    sctx.bezierCurveTo(-wid * 0.65, -len * 0.28, -wid * 0.92, -len * 0.78, -wid * 0.26, -len * 0.98);
    sctx.lineTo(0, -len * 0.84);
    sctx.lineTo(wid * 0.26, -len * 0.98);
    sctx.bezierCurveTo(wid * 0.92, -len * 0.78, wid * 0.65, -len * 0.28, 0, 0);
    sctx.closePath();
    sctx.fillStyle = fillStyle;
    sctx.fill();

    if (highlightStyle) {
      sctx.beginPath();
      sctx.moveTo(-wid * 0.14, -len * 0.22);
      sctx.quadraticCurveTo(-wid * 0.34, -len * 0.56, -wid * 0.12, -len * 0.82);
      sctx.strokeStyle = highlightStyle;
      sctx.lineWidth = Math.max(1, len * 0.055);
      sctx.lineCap = "round";
      sctx.stroke();
    }
  }

  function buildThemeSprites(dark) {
    const petalOuter = dark ? "#fff5f8" : "#ffd6e3";
    const petalMid = dark ? "#ffc2d6" : "#f598b6";
    const petalInner = dark ? "#e96d95" : "#c74470";
    const centerGlow = dark ? "rgba(255, 190, 212, 0.22)" : null;
    const sepalColor = dark ? "#4f7a56" : "#3a6341";
    const stamenColor = dark ? "#ffe082" : "#cc8b14";
    const highlight = dark ? "rgba(255, 255, 255, 0.42)" : "rgba(255, 255, 255, 0.55)";

    const makeFullBlossom = (rotOffset) => makeSprite(84, (sctx) => {
      if (centerGlow) {
        const glow = sctx.createRadialGradient(0, 0, 4, 0, 0, 40);
        glow.addColorStop(0, centerGlow);
        glow.addColorStop(1, "rgba(255, 190, 212, 0)");
        sctx.fillStyle = glow;
        sctx.beginPath();
        sctx.arc(0, 0, 40, 0, Math.PI * 2);
        sctx.fill();
      }

      // Small green sepals peeking between petals.
      for (let i = 0; i < 5; i++) {
        sctx.save();
        sctx.rotate(rotOffset + ((i + 0.5) * Math.PI * 2) / 5);
        sctx.beginPath();
        sctx.moveTo(-2.5, -2);
        sctx.lineTo(0, -13);
        sctx.lineTo(2.5, -2);
        sctx.closePath();
        sctx.fillStyle = sepalColor;
        sctx.fill();
        sctx.restore();
      }

      // Five notched petals with pink-to-white shading.
      for (let i = 0; i < 5; i++) {
        sctx.save();
        sctx.rotate(rotOffset + (i * Math.PI * 2) / 5);
        const grad = sctx.createLinearGradient(0, 0, 0, -30);
        grad.addColorStop(0, petalInner);
        grad.addColorStop(0.42, petalMid);
        grad.addColorStop(1, petalOuter);
        drawNotchedPetal(sctx, 30, 15.5, grad, highlight);
        sctx.restore();
      }

      // Deeper pink center & yellow stamens.
      const core = sctx.createRadialGradient(0, 0, 0, 0, 0, 8);
      core.addColorStop(0, dark ? "#b83362" : "#9c224e");
      core.addColorStop(1, "rgba(217, 75, 120, 0)");
      sctx.fillStyle = core;
      sctx.beginPath();
      sctx.arc(0, 0, 8, 0, Math.PI * 2);
      sctx.fill();

      sctx.strokeStyle = stamenColor;
      sctx.fillStyle = stamenColor;
      sctx.lineWidth = 1.1;
      for (let i = 0; i < 11; i++) {
        const a = (i / 11) * Math.PI * 2 + rotOffset;
        const r = 6 + (i % 2) * 3;
        const sx = Math.cos(a) * r;
        const sy = Math.sin(a) * r;
        sctx.beginPath();
        sctx.moveTo(0, 0);
        sctx.lineTo(sx, sy);
        sctx.stroke();
        sctx.beginPath();
        sctx.arc(sx, sy, 1.35, 0, Math.PI * 2);
        sctx.fill();
      }
    });

    const halfOpen = makeSprite(64, (sctx) => {
      if (centerGlow) {
        const glow = sctx.createRadialGradient(0, -6, 2, 0, -6, 28);
        glow.addColorStop(0, centerGlow);
        glow.addColorStop(1, "rgba(255, 190, 212, 0)");
        sctx.fillStyle = glow;
        sctx.beginPath();
        sctx.arc(0, -6, 28, 0, Math.PI * 2);
        sctx.fill();
      }
      // Cupped side petals.
      for (const ang of [-0.55, 0.55, -0.22, 0.22, 0]) {
        sctx.save();
        sctx.translate(0, 6);
        sctx.rotate(ang);
        const grad = sctx.createLinearGradient(0, 0, 0, -24);
        grad.addColorStop(0, petalInner);
        grad.addColorStop(0.55, petalMid);
        grad.addColorStop(1, petalOuter);
        drawNotchedPetal(sctx, 24, 11.5, grad, highlight);
        sctx.restore();
      }
      // Calyx base.
      sctx.beginPath();
      sctx.moveTo(-6, 7);
      sctx.quadraticCurveTo(0, 12, 6, 7);
      sctx.lineTo(0, 2);
      sctx.closePath();
      sctx.fillStyle = sepalColor;
      sctx.fill();
    });

    const bud = makeSprite(34, (sctx) => {
      const grad = sctx.createLinearGradient(0, 6, 0, -11);
      grad.addColorStop(0, dark ? "#a82450" : "#8e1c43");
      grad.addColorStop(0.65, dark ? "#df4f7e" : "#c73866");
      grad.addColorStop(1, dark ? "#ffb8cf" : "#f28ead");
      sctx.beginPath();
      sctx.moveTo(0, 6);
      sctx.bezierCurveTo(-6.5, 2, -6, -6, 0, -11);
      sctx.bezierCurveTo(6, -6, 6.5, 2, 0, 6);
      sctx.closePath();
      sctx.fillStyle = grad;
      sctx.fill();

      sctx.beginPath();
      sctx.moveTo(-4.5, 5);
      sctx.quadraticCurveTo(0, 9.5, 4.5, 5);
      sctx.lineTo(0, 2);
      sctx.closePath();
      sctx.fillStyle = sepalColor;
      sctx.fill();
    });

    const petalSprites = [
      [petalOuter, petalMid],
      [petalMid, petalInner],
      [dark ? "#ffe8f0" : "#f7a8c2", petalMid],
    ].map(([c1, c2]) => makeSprite(28, (sctx) => {
      const grad = sctx.createLinearGradient(0, 9, 0, -10);
      grad.addColorStop(0, c2);
      grad.addColorStop(1, c1);
      sctx.translate(0, 8);
      drawNotchedPetal(sctx, 18, 8.5, grad, null);
    }));

    const haze = dark ? makeSprite(256, (sctx) => {
      const g = sctx.createRadialGradient(0, 0, 10, 0, 0, 128);
      g.addColorStop(0, "rgba(110, 16, 36, 0.24)");
      g.addColorStop(0.55, "rgba(70, 10, 24, 0.10)");
      g.addColorStop(1, "rgba(40, 0, 12, 0)");
      sctx.fillStyle = g;
      sctx.fillRect(-128, -128, 256, 256);
    }) : null;

    return {
      full: [makeFullBlossom(0), makeFullBlossom(0.35), makeFullBlossom(-0.28)],
      half: halfOpen,
      bud,
      petals: petalSprites,
      haze,
    };
  }

  function ensureSprites() {
    if (!sprites) {
      sprites = {
        dark: buildThemeSprites(true),
        paper: buildThemeSprites(false),
      };
    }
    return isDarkTheme() ? sprites.dark : sprites.paper;
  }

  // Build organic Bezier branch tree + twigs + child buds/blossoms anchored to twig progress.
  function evalQuad(p0, p1, p2, u) {
    const m = 1 - u;
    return {
      x: m * m * p0.x + 2 * m * u * p1.x + u * u * p2.x,
      y: m * m * p0.y + 2 * m * u * p1.y + u * u * p2.y,
    };
  }

  function createBranchSpec(rootX, rootY, angle, length, thickness, depth, startTime, growDur, sideZone, seed) {
    const p0 = { x: rootX, y: rootY };
    const bend = (hash(seed, 1) - 0.5) * length * 0.42;
    const midAngle = angle + (hash(seed, 2) - 0.5) * 0.35;
    const p1 = {
      x: rootX + Math.cos(midAngle) * length * 0.52 - Math.sin(angle) * bend,
      y: rootY + Math.sin(midAngle) * length * 0.52 + Math.cos(angle) * bend,
    };
    const p2 = {
      x: rootX + Math.cos(angle) * length,
      y: rootY + Math.sin(angle) * length,
    };

    const seg = {
      p0, p1, p2,
      w0: thickness,
      w1: thickness * (depth > 0 ? 0.52 : 0.35),
      startTime,
      growDur,
      sideZone, // "left" keeps branches softer so plain-text lyrics remain crisp
      swayPhase: hash(seed, 3) * 6.283,
      swaySpeed: 0.45 + hash(seed, 4) * 0.35,
      swayAmp: (depth === 0 ? 2.5 : depth === 1 ? 4.5 : 6.5) * SWAY_SCALE,
    };
    branches.push(seg);

    // Attach buds and blossoms strictly along this segment after its u-point grows.
    const count = depth === 0 ? 2 : depth === 1 ? 4 : 5;
    for (let i = 0; i < count; i++) {
      const u = clamp(0.26 + (i / Math.max(1, count - 1)) * 0.7 + (hash(seed, i + 10) - 0.5) * 0.1, 0.2, 0.98);
      const pt = evalQuad(p0, p1, p2, u);
      const twigReached = startTime + u * growDur;
      const side = hash(seed, i + 20) > 0.5 ? 1 : -1;
      const offsetDist = (depth === 0 ? 8 : 11) * (0.5 + hash(seed, i + 30) * 0.7);
      const perpA = angle + side * 1.35;
      const bx = pt.x + Math.cos(perpA) * offsetDist;
      const by = pt.y + Math.sin(perpA) * offsetDist;
      const kindRoll = hash(seed, i + 40);
      const kind = kindRoll < 0.24 ? "bud" : kindRoll < 0.48 ? "half" : "full";

      blooms.push({
        x: bx,
        y: by,
        u,
        seg,
        appearTime: twigReached + 0.18 + hash(seed, i + 50) * 0.45,
        openDur: 1.2 + hash(seed, i + 60) * 0.9,
        scale: (kind === "bud" ? 0.58 : 0.48 + hash(seed, i + 70) * 0.52) * (sideZone === "left" ? 0.85 : 1),
        rot: hash(seed, i + 80) * Math.PI * 2,
        variant: Math.floor(hash(seed, i + 90) * 3) % 3,
        kind,
        sideZone,
      });
    }

    // Sub-twigs branching outward (kept clear of center portrait & left lyric region).
    if (depth < 2) {
      const childCount = depth === 0 ? 2 : 2;
      for (let c = 0; c < childCount; c++) {
        const u = 0.36 + c * 0.36 + (hash(seed, c + 100) - 0.5) * 0.08;
        const pt = evalQuad(p0, p1, p2, clamp(u, 0.25, 0.85));
        const forkSide = c % 2 === 0 ? 1 : -1;
        const childAngle = angle + forkSide * (0.34 + hash(seed, c + 110) * 0.32);
        const childStart = startTime + u * growDur * 0.95;
        createBranchSpec(
          pt.x,
          pt.y,
          childAngle,
          length * (0.52 + hash(seed, c + 120) * 0.16),
          thickness * 0.56,
          depth + 1,
          childStart,
          growDur * 0.72,
          sideZone,
          seed * 13 + c + 1
        );
      }
    }
  }

  function buildLayout() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    canvas.style.width = W + "px";
    canvas.style.height = H + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    branches = [];
    blooms = [];
    dust = [];

    const narrow = W < 680;
    const minDim = Math.min(W, H);
    const scale = narrow ? 0.68 : clamp(minDim / 960, 0.72, 1.15);
    const grow = Math.max(2.2, GROW_SECONDS * 0.52);

    // Right-side branches: lush main sakura framing top-right, and bottom-right on desktop/tablet.
    createBranchSpec(W + 6, H * 0.12, Math.PI * 0.92, 235 * scale, 9.5 * scale, 0, 0.15, grow, "right", 11);
    createBranchSpec(W * 0.86, -6, Math.PI * 0.62, 165 * scale, 7.5 * scale, 0, 0.45, grow * 0.9, "top", 23);
    if (!narrow) {
      createBranchSpec(W + 6, H * 0.84, -Math.PI * 0.88, 210 * scale, 8.5 * scale, 0, 0.35, grow, "right", 37);
    }

    // Left-side branches: fewer & kept light/near corners so plain-text left lyrics stay crisp.
    createBranchSpec(-6, H * 0.08, 0.18, (narrow ? 125 : 170) * scale, 7 * scale, 0, 0.25, grow * 0.9, "left", 53);
    if (!narrow) {
      createBranchSpec(-6, H * 0.9, -0.22, 155 * scale, 6.8 * scale, 0, 0.55, grow * 0.88, "left", 71);
      createBranchSpec(W * 0.18, -6, Math.PI * 0.46, 120 * scale, 5.5 * scale, 0, 0.7, grow * 0.8, "top", 89);
    } else {
      createBranchSpec(W * 0.22, -6, Math.PI * 0.45, 95 * scale, 5 * scale, 0, 0.6, grow * 0.8, "top", 89);
    }

    // Glowing white dust particles hovering around branches.
    const dustCount = reduceMotion ? 16 : 38;
    for (let i = 0; i < dustCount; i++) {
      const b = branches[i % branches.length];
      const u = hash(i, 1);
      const pt = evalQuad(b.p0, b.p1, b.p2, u);
      dust.push({
        x: pt.x + (hash(i, 2) - 0.5) * 60,
        y: pt.y + (hash(i, 3) - 0.5) * 60,
        r: 0.9 + hash(i, 4) * 1.4,
        phase: hash(i, 5) * 6.283,
        speed: 0.8 + hash(i, 6) * 0.9,
        sideZone: b.sideZone,
      });
    }

    resetPetals(true);
  }

  function spawnPetal(scatter = false) {
    const fullBlooms = blooms.filter((b) => b.kind !== "bud");
    const src = fullBlooms.length ? fullBlooms[Math.floor(Math.random() * fullBlooms.length)] : null;
    const x = src ? src.x + (Math.random() - 0.5) * 16 : Math.random() * W;
    const y = scatter ? Math.random() * H : src ? src.y : -12;
    return {
      x,
      y,
      vx: -18 - Math.random() * 24,
      vy: (reduceMotion ? 14 : 26) + Math.random() * (reduceMotion ? 10 : 24),
      rot: Math.random() * 6.283,
      vrot: (Math.random() - 0.5) * (reduceMotion ? 0.6 : 1.8),
      flipPhase: Math.random() * 6.283,
      flipSpeed: (reduceMotion ? 0.6 : 1.6) + Math.random() * 1.4,
      scale: 0.55 + Math.random() * 0.45,
      variant: Math.floor(Math.random() * 3),
      alpha: 0,
      bornAt: src ? src.appearTime + src.openDur : GROW_SECONDS * 0.7,
    };
  }

  function resetPetals(initial = false) {
    petals = [];
    for (let i = 0; i < PETAL_CAP; i++) {
      const p = spawnPetal(false);
      p.bornAt = GROW_SECONDS * 0.65 + (i / PETAL_CAP) * 5.0;
      if (initial && previewT !== null) {
        p.y = (p.y + (parseFloat(previewT) || 0) * p.vy * 0.5) % (H + 20);
      }
      petals.push(p);
    }
  }

  function drawPartialBranch(seg, prog, cycleFade, dark) {
    if (prog <= 0.01) return;
    const sway = Math.sin(animTime * seg.swaySpeed + seg.swayPhase) * seg.swayAmp;
    const p0 = seg.p0;
    const p1 = { x: seg.p1.x + sway * 0.45, y: seg.p1.y + sway * 0.2 };
    const p2 = { x: seg.p2.x + sway, y: seg.p2.y + sway * 0.45 };

    // Subdivide quadratic curve at u = prog (de Casteljau).
    const q0 = { x: p0.x + (p1.x - p0.x) * prog, y: p0.y + (p1.y - p0.y) * prog };
    const q1 = { x: p1.x + (p2.x - p1.x) * prog, y: p1.y + (p2.y - p1.y) * prog };
    const end = { x: q0.x + (q1.x - q0.x) * prog, y: q0.y + (q1.y - q0.y) * prog };

    const leftDim = seg.sideZone === "left" ? (dark ? 0.52 : 0.62) : 1;
    ctx.save();
    ctx.globalAlpha = cycleFade * leftDim;
    ctx.lineCap = "round";

    // Draw bark in tapered steps for organic branch silhouette.
    const steps = 6;
    for (let i = 0; i < steps; i++) {
      const u0 = i / steps;
      const u1 = (i + 1) / steps;
      const a = evalQuad(p0, q0, end, u0);
      const b = evalQuad(p0, q0, end, u1);
      const w = seg.w0 + (seg.w1 - seg.w0) * (u0 * prog);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.strokeStyle = dark ? "#4f3429" : "#3b241b";
      ctx.lineWidth = Math.max(1.2, w);
      ctx.stroke();

      if (w > 2.8) {
        ctx.beginPath();
        ctx.moveTo(a.x, a.y - 0.6);
        ctx.lineTo(b.x, b.y - 0.6);
        ctx.strokeStyle = dark ? "rgba(138, 96, 78, 0.38)" : "rgba(110, 74, 58, 0.3)";
        ctx.lineWidth = Math.max(0.8, w * 0.35);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(Math.max((now - lastNow) / 1000, 0), 0.1);
    lastNow = now;

    if (!enabled) {
      ctx.clearRect(0, 0, W, H);
      return;
    }

    animTime += dt;
    const rawT = animTime;
    const cycleIdx = LOOP ? Math.floor(rawT / CYCLE_SECONDS) : 0;
    if (LOOP && cycleIdx !== lastCycleIndex) {
      lastCycleIndex = cycleIdx;
      if (cycleIdx > 0) resetPetals(false);
    }

    const t = LOOP ? rawT % CYCLE_SECONDS : Math.min(rawT, CYCLE_SECONDS);
    const fadeIn = smooth(0, 0.9, t);
    const fadeOut = LOOP ? 1 - smooth(CYCLE_SECONDS - 2.4, CYCLE_SECONDS - 0.15, t) : 1;
    const cycleFade = fadeIn * fadeOut;

    const dark = isDarkTheme();
    const themeSprites = ensureSprites();

    ctx.clearRect(0, 0, W, H);

    // 1. Faint dark-red atmospheric haze behind corner branches (dark theme only).
    if (dark && themeSprites.haze) {
      ctx.save();
      ctx.globalAlpha = cycleFade * 0.85;
      const hz = Math.min(W, H) * 0.55;
      ctx.drawImage(themeSprites.haze, W - hz * 0.72, -hz * 0.28, hz, hz);
      ctx.drawImage(themeSprites.haze, W - hz * 0.72, H - hz * 0.72, hz, hz);
      ctx.globalAlpha = cycleFade * 0.42;
      ctx.drawImage(themeSprites.haze, -hz * 0.35, -hz * 0.35, hz * 0.85, hz * 0.85);
      ctx.restore();
    }

    // 2. Bare brown branches grow from corners/edges.
    for (const seg of branches) {
      const prog = smooth(seg.startTime, seg.startTime + seg.growDur, t);
      drawPartialBranch(seg, prog, cycleFade, dark);
    }

    // 3. Tiny glowing white dust motes floating near branches.
    ctx.save();
    for (const d of dust) {
      const pulse = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(rawT * d.speed + d.phase));
      const leftDim = d.sideZone === "left" ? 0.45 : 1;
      ctx.globalAlpha = cycleFade * pulse * (dark ? 0.55 : 0.25) * leftDim;
      ctx.fillStyle = dark ? "#fff8fa" : "#b86b82";
      const x = d.x + Math.sin(rawT * 0.5 + d.phase) * 8 * SWAY_SCALE;
      const y = d.y + Math.cos(rawT * 0.45 + d.phase) * 8 * SWAY_SCALE;
      ctx.beginPath();
      ctx.arc(x, y, d.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // 4. Buds -> Half-open -> Full 5-petal blossoms (strictly after their twig reaches u).
    for (const b of blooms) {
      if (t < b.appearTime) continue;
      const open = smooth(b.appearTime, b.appearTime + b.openDur, t);
      if (open <= 0.02) continue;

      const sway = Math.sin(animTime * b.seg.swaySpeed + b.seg.swayPhase) * b.seg.swayAmp * b.u;
      const x = b.x + sway;
      const y = b.y + sway * 0.45;
      const leftDim = b.sideZone === "left" ? (dark ? 0.48 : 0.6) : 1;

      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(b.rot + Math.sin(rawT * 0.8 + b.u * 4) * 0.06 * SWAY_SCALE);

      let sprite;
      let sc = b.scale;
      if (b.kind === "bud") {
        sprite = themeSprites.bud;
        sc *= 0.45 + 0.55 * open;
      } else if (b.kind === "half") {
        sprite = open < 0.45 ? themeSprites.bud : themeSprites.half;
        sc *= 0.4 + 0.6 * open;
      } else {
        if (open < 0.32) {
          sprite = themeSprites.bud;
          sc *= 0.5 + 0.5 * (open / 0.32);
        } else if (open < 0.68) {
          sprite = themeSprites.half;
          sc *= 0.65 + 0.35 * ((open - 0.32) / 0.36);
        } else {
          sprite = themeSprites.full[b.variant];
          sc *= 0.72 + 0.28 * ((open - 0.68) / 0.32);
        }
      }

      ctx.globalAlpha = cycleFade * smooth(0, 0.25, open) * leftDim;
      const drawW = sprite.width * sc;
      const drawH = sprite.height * sc;
      ctx.drawImage(sprite, -drawW / 2, -drawH / 2, drawW, drawH);
      ctx.restore();
    }

    // 5. Drifting, tumbling sakura petals (faded inside the portrait center & left lyrics zone).
    const safeLeft = W * 0.26, safeRight = W * 0.74, safeTop = H * 0.14, safeBottom = H * 0.84;
    const lyricLeftMax = W > 760 ? W * 0.33 : W;
    for (const p of petals) {
      if (t < p.bornAt) continue;
      p.x += (p.vx + Math.sin(rawT * 0.9 + p.flipPhase) * 14 * SWAY_SCALE) * dt;
      p.y += p.vy * dt;
      p.rot += p.vrot * dt;

      if (p.y > H + 20 || p.x < -24) {
        if (t < CYCLE_SECONDS - 4) {
          const fresh = spawnPetal(false);
          p.x = fresh.x;
          p.y = fresh.y;
          p.vx = fresh.vx;
          p.vy = fresh.vy;
          p.rot = fresh.rot;
        } else {
          continue;
        }
      }

      const inCenter = p.x > safeLeft && p.x < safeRight && p.y > safeTop && p.y < safeBottom;
      const inLeftLyrics = W > 760 && p.x < lyricLeftMax && p.y > H * 0.22 && p.y < H * 0.78;
      const zoneAlpha = inCenter ? 0.16 : inLeftLyrics ? 0.34 : 0.86;
      const lifeFade = smooth(p.bornAt, p.bornAt + 0.8, t) * cycleFade;
      const alpha = lifeFade * zoneAlpha;
      if (alpha <= 0.02) continue;

      const sp = themeSprites.petals[p.variant];
      const flip = 0.4 + 0.6 * Math.abs(Math.cos(rawT * p.flipSpeed + p.flipPhase));
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.scale(p.scale, p.scale * flip);
      ctx.globalAlpha = alpha;
      ctx.drawImage(sp, -sp.width / 2, -sp.height / 2);
      ctx.restore();
    }

    ctx.globalAlpha = 1;
  }

  let resizeTimer;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(buildLayout, 150);
  });

  function syncButton() {
    const btn = document.getElementById("flowersBtn");
    if (btn) btn.classList.toggle("active", enabled);
  }

  window.ASCIIFlowers = {
    replay() {
      animTime = 0;
      lastNow = performance.now();
      lastCycleIndex = -1;
      resetPetals(false);
    },
    toggle() {
      enabled = !enabled;
      syncButton();
      return enabled;
    },
    isEnabled() {
      return enabled;
    },
    getCanvas() {
      return canvas;
    },
  };

  buildLayout();
  syncButton();
  requestAnimationFrame(frame);
})();
