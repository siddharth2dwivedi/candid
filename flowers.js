/*
 * ASCII Flowers & Drifting Petals Layer
 * Draws pure character-based flowers framing all four edges and corners,
 * blooming from bud to full blossom during the reveal, swaying gently,
 * with soft pink, white, and gold petals drifting slowly behind the glass panel.
 */
(() => {
  "use strict";

  const canvas = document.getElementById("flowers");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");

  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const MAX_PETALS = reduceMotion ? 10 : 26;
  const BLOOM_SECONDS = 3.8;
  const FONT = "'Courier New', ui-monospace, Menlo, monospace";

  const DARK_PALETTE = {
    stems: ["#5e8c6a", "#71a17d", "#4c7557"],
    pink: ["#f7b2c4", "#f28ca8", "#ffd1dc"],
    white: ["#fff8f2", "#f5ebe0", "#ffece6"],
    gold: ["#f4d06f", "#e8b85b", "#fae19c"],
  };
  const PAPER_PALETTE = {
    stems: ["#396645", "#4a7a56", "#2e5438"],
    pink: ["#c95374", "#b53f60", "#d96b89"],
    white: ["#7d6f66", "#96877e", "#63564e"],
    gold: ["#b3831e", "#9c6e12", "#c7962c"],
  };

  let enabled = true;
  let clusters = [];
  let petals = [];
  let W = 0, H = 0;
  const previewT = new URLSearchParams(location.search).get("t");
  let animTime = previewT !== null ? parseFloat(previewT) || 0 : 0;
  let lastNow = performance.now();

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const hash = (a, b, c = 0) => {
    const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453;
    return s - Math.floor(s);
  };

  const isDarkTheme = () => document.body.dataset.theme !== "paper";
  const getPalette = () => (isDarkTheme() ? DARK_PALETTE : PAPER_PALETTE);

  function pickPetalColor(idx, pal) {
    const bucket = idx % 5;
    if (bucket <= 1) return pal.pink[idx % pal.pink.length];
    if (bucket <= 3) return pal.white[idx % pal.white.length];
    return pal.gold[idx % pal.gold.length];
  }

  // Build an ASCII blossom cluster anchored at (rx, ry), growing in direction (dx, dy).
  function makeCluster(rx, ry, dx, dy, scale, seed, corner, narrow = false) {
    const stemLen = (corner ? (narrow ? 56 : 74) : (narrow ? 32 : 50)) * scale;
    const steps = corner ? 7 : 5;
    const stem = [];
    const perpX = -dy, perpY = dx;
    const curve = (hash(seed, 1) - 0.5) * 24 * scale;

    for (let i = 1; i <= steps; i++) {
      const u = i / steps;
      const bend = Math.sin(u * Math.PI) * curve;
      const x = rx + dx * stemLen * u + perpX * bend;
      const y = ry + dy * stemLen * u + perpY * bend;
      const ch = Math.abs(dx) > Math.abs(dy) ? (bend > 3 ? "/" : bend < -3 ? "\\" : "~") : (bend > 3 ? "\\" : bend < -3 ? "/" : "|");
      stem.push({ x, y, u, ch, leaf: i === Math.floor(steps * 0.55) || (corner && i === Math.floor(steps * 0.35)) });
    }

    const headX = stem[stem.length - 1].x;
    const headY = stem[stem.length - 1].y;
    const bloomChars = ["*", "o", "+", ".", ":", "@", "%"];
    const petalsLocal = [];
    const ringCount = corner ? 8 : 6;
    const r1 = (corner ? 14 : 11) * scale;
    const r2 = (corner ? 24 : 18) * scale;

    // Inner & outer ASCII flower petals around the bloom head.
    for (let i = 0; i < ringCount; i++) {
      const a = (i / ringCount) * Math.PI * 2 + seed * 0.4;
      petalsLocal.push({
        ox: Math.cos(a) * r1,
        oy: Math.sin(a) * r1 * 0.85,
        ch: bloomChars[(i + seed) % 3],
        ring: 1,
      });
      if (corner || i % 2 === 0) {
        const a2 = a + Math.PI / ringCount;
        petalsLocal.push({
          ox: Math.cos(a2) * r2,
          oy: Math.sin(a2) * r2 * 0.85,
          ch: bloomChars[3 + ((i + seed) % 2)],
          ring: 2,
        });
      }
    }

    // Secondary smaller bud on corner clusters.
    let subHead = null;
    if (corner) {
      const s = stem[Math.floor(steps * 0.6)];
      const side = hash(seed, 9) > 0.5 ? 1 : -1;
      subHead = {
        ox: perpX * side * 22 * scale + dx * 12 * scale,
        oy: perpY * side * 22 * scale + dy * 12 * scale,
        baseX: s.x,
        baseY: s.y,
      };
    }

    return {
      rx, ry, headX, headY, stem, petalsLocal, subHead, scale, seed, corner,
      delay: 0.25 + hash(seed, 3) * 1.1,
      swayPhase: hash(seed, 5) * 6.283,
      swaySpeed: (reduceMotion ? 0.25 : 0.7) + hash(seed, 6) * (reduceMotion ? 0.15 : 0.45),
      colorIdx: seed,
    };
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

    clusters = [];
    const narrow = W < 680;
    const scale = narrow ? 0.72 : clamp(Math.min(W, H) / 920, 0.78, 1.15);
    let seed = 1;

    // 1. Four corners: lush blooming clusters angled inward.
    const edgePad = narrow ? 6 : 14;
    const corners = [
      [edgePad, edgePad, 0.74, 0.67],
      [W - edgePad, edgePad, -0.74, 0.67],
      [edgePad, H - edgePad, 0.74, -0.67],
      [W - edgePad, H - edgePad, -0.74, -0.67],
    ];
    for (const [cx, cy, dx, dy] of corners) {
      clusters.push(makeCluster(cx, cy, dx, dy, scale * 1.08, seed++, true, narrow));
      clusters.push(makeCluster(cx + (dx > 0 ? 42 * scale : -42 * scale), cy, dx * 0.45, dy * 0.9, scale * 0.85, seed++, false, narrow));
      clusters.push(makeCluster(cx, cy + (dy > 0 ? 40 * scale : -40 * scale), dx * 0.9, dy * 0.45, scale * 0.85, seed++, false, narrow));
    }

    // 2. Top & bottom edge clusters (kept outside center face zone).
    const hCount = narrow ? 3 : 6;
    for (let i = 1; i <= hCount; i++) {
      const u = i / (hCount + 1);
      const x = W * (0.14 + u * 0.72);
      const tilt = (u - 0.5) * 0.35;
      clusters.push(makeCluster(x, 8, tilt, 1, scale * (0.72 + hash(seed, 2) * 0.2), seed++, false, narrow));
      clusters.push(makeCluster(x + (hash(seed, 4) - 0.5) * 26, H - 8, -tilt, -1, scale * (0.72 + hash(seed, 7) * 0.2), seed++, false, narrow));
    }

    // 3. Left & right edge clusters along the full height.
    const vCount = narrow ? 4 : 5;
    for (let i = 1; i <= vCount; i++) {
      const u = i / (vCount + 1);
      const y = H * (0.14 + u * 0.72);
      const tilt = (u - 0.5) * 0.35;
      clusters.push(makeCluster(6, y, 1, tilt, scale * (0.72 + hash(seed, 2) * 0.2), seed++, false, narrow));
      clusters.push(makeCluster(W - 6, y + (hash(seed, 4) - 0.5) * 24, -1, -tilt, scale * (0.72 + hash(seed, 7) * 0.2), seed++, false, narrow));
    }

    // 4. Drifting petal pool.
    const chars = ["*", ".", ",", "~", "'", "o"];
    petals = Array.from({ length: MAX_PETALS }, (_, i) => ({
      x: Math.random() * W,
      y: Math.random() * H,
      vy: (reduceMotion ? 10 : 20) + Math.random() * (reduceMotion ? 8 : 18),
      vx: (Math.random() - 0.5) * 8,
      amp: 10 + Math.random() * 18,
      freq: 0.6 + Math.random() * 0.8,
      phase: Math.random() * 6.283,
      size: 11 + Math.random() * 4,
      ch: chars[i % chars.length],
      idx: i,
    }));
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
    const t = animTime;
    const pal = getPalette();
    const dark = isDarkTheme();

    ctx.clearRect(0, 0, W, H);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    // Draw edge & corner ASCII flowers.
    const fontSize = clamp(Math.round(Math.min(W, H) * 0.016), 11, 15);
    ctx.font = `bold ${fontSize}px ${FONT}`;

    for (const cl of clusters) {
      const prog = clamp((t - cl.delay) / (BLOOM_SECONDS - 1.0), 0, 1);
      if (prog <= 0) continue;

      const sway = Math.sin(t * cl.swaySpeed + cl.swayPhase) * (reduceMotion ? 2.5 : 6.5) * cl.scale;
      const swayX = sway * (Math.abs(cl.headY - cl.ry) > Math.abs(cl.headX - cl.rx) ? 1 : 0.45);
      const swayY = sway * (Math.abs(cl.headX - cl.rx) > Math.abs(cl.headY - cl.ry) ? 1 : 0.45);

      // Stems and leaves grow first (prog 0 .. 0.55).
      ctx.fillStyle = pal.stems[cl.colorIdx % pal.stems.length];
      for (const s of cl.stem) {
        const sp = smooth(s.u * 0.45, s.u * 0.45 + 0.25, prog);
        if (sp <= 0.02) continue;
        const sx = s.x + swayX * s.u;
        const sy = s.y + swayY * s.u;
        ctx.globalAlpha = sp * (dark ? 0.72 : 0.65);
        ctx.fillText(s.ch, sx, sy);
        if (s.leaf && prog > 0.35) {
          const lp = smooth(0.35, 0.65, prog);
          ctx.globalAlpha = lp * (dark ? 0.68 : 0.6);
          ctx.fillText(s.u < 0.5 ? "(" : "~", sx - 9 * cl.scale, sy + 3);
          ctx.fillText(s.u < 0.5 ? ")" : "~", sx + 9 * cl.scale, sy - 3);
        }
      }

      // Bud -> Bloom (prog 0.45 .. 1.0).
      if (prog > 0.42) {
        const bp = smooth(0.42, 0.98, prog);
        const hx = cl.headX + swayX;
        const hy = cl.headY + swayY;
        const petalColor = pickPetalColor(cl.colorIdx, pal);

        // Center bud/core.
        ctx.fillStyle = pal.gold[cl.colorIdx % pal.gold.length];
        ctx.globalAlpha = bp * (dark ? 0.92 : 0.85);
        ctx.fillText(bp < 0.5 ? "•" : "@", hx, hy);

        // Blooming petal rings.
        if (bp > 0.25) {
          const open = smooth(0.25, 1.0, bp);
          ctx.fillStyle = petalColor;
          for (const p of cl.petalsLocal) {
            if (p.ring === 2 && open < 0.35) continue;
            const ringScale = p.ring === 1 ? (0.35 + 0.65 * open) : smooth(0.35, 1.0, open);
            ctx.globalAlpha = ringScale * (dark ? (p.ring === 1 ? 0.88 : 0.68) : (p.ring === 1 ? 0.8 : 0.6));
            ctx.fillText(p.ch, hx + p.ox * ringScale, hy + p.oy * ringScale);
          }
        }

        // Secondary corner bud.
        if (cl.subHead && bp > 0.4) {
          const sp2 = smooth(0.4, 1.0, bp);
          const bx = cl.subHead.baseX + swayX * 0.6 + cl.subHead.ox * sp2;
          const by = cl.subHead.baseY + swayY * 0.6 + cl.subHead.oy * sp2;
          ctx.fillStyle = pal.pink[(cl.colorIdx + 1) % pal.pink.length];
          ctx.globalAlpha = sp2 * (dark ? 0.8 : 0.72);
          ctx.fillText("*", bx, by);
          ctx.fillText(".", bx - 7 * sp2, by - 4 * sp2);
          ctx.fillText(".", bx + 7 * sp2, by + 4 * sp2);
        }
      }
    }

    // Drifting ASCII petals — softly fade in the central face region so the portrait stays clear.
    const safeLeft = W * 0.26, safeRight = W * 0.74, safeTop = H * 0.14, safeBottom = H * 0.84;
    for (const p of petals) {
      p.y += p.vy * dt;
      p.x += (p.vx + Math.sin(t * p.freq + p.phase) * p.amp * 0.35) * dt;
      if (p.y > H + 18) { p.y = -18; p.x = Math.random() * W; }
      if (p.x < -20) p.x = W + 20;
      if (p.x > W + 20) p.x = -20;

      const inCenter = p.x > safeLeft && p.x < safeRight && p.y > safeTop && p.y < safeBottom;
      const alpha = (inCenter ? 0.16 : 0.58) * smooth(0.6, 2.8, t);
      if (alpha <= 0.02) continue;

      ctx.font = `bold ${p.size}px ${FONT}`;
      ctx.fillStyle = pickPetalColor(p.idx, pal);
      ctx.globalAlpha = alpha;
      ctx.fillText(p.ch, p.x, p.y);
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
