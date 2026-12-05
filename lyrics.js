/*
 * Song Clip Playback + Synced Typewriter Lyrics
 * Plays START..END (0:17 to 1:16) with a ~1.5s fade-out at END.
 * Loads lines from media/lyrics.txt and optional timings from media/lyrics-times.json.
 */
(() => {
  "use strict";

  const START = 17;
  const END = 76;
  const FADE_OUT_SECONDS = 1.5;
  const PANEL_SIDE = "LEFT";  // "LEFT" | "RIGHT"
  const TYPE_FRACTION = 0.75; // finish typing at 75% of the way to the next line
  const MAX_CPS = 22;         // never type faster than 22 graphemes per second
  const CURSOR = true;        // show thin blinking cursor while typing
  const EXPECTED_LINES = 11;
  const TIMES_STORAGE_KEY = "ascii-lyrics-times";

  // Editable array of line start times (seconds on the song's own timeline, between START and END).
  let LINE_TIMES = Array.from({ length: EXPECTED_LINES }, (_, i) =>
    Number((START + (i * (END - START)) / EXPECTED_LINES).toFixed(2))
  );

  const panel = document.getElementById("lyricPanel");
  const prevEl = document.getElementById("lyricPrev");
  const currEl = document.getElementById("lyricCurr");
  const nextEl = document.getElementById("lyricNext");
  const playHint = document.getElementById("playHint");
  const syncBadge = document.getElementById("syncBadge");
  const playBtn = document.getElementById("playBtn");
  const muteBtn = document.getElementById("muteBtn");
  const volumeInput = document.getElementById("volumeInput");
  const toast = document.getElementById("toast");

  if (!panel || !prevEl || !currEl || !nextEl) return;

  panel.dataset.side = PANEL_SIDE.toLowerCase() === "left" ? "left" : "right";

  const audio = new Audio("media/song.mp3");
  audio.preload = "auto";

  let lines = [];
  let userVolume = volumeInput ? parseFloat(volumeInput.value) : 0.85;
  let muted = false;
  let activeIdx = -1;
  let currGraphemes = [];
  let lastVisibleChars = -1;
  let lastCursorVisible = null;
  let syncMode = false;
  let syncMarks = [];
  let hasStartedOnce = false;
  let endedClip = false;
  let readySeek = false;
  let pendingSeek = false;

  const typedSpan = document.createElement("span");
  typedSpan.className = "lyric-typed";
  const cursorSpan = document.createElement("span");
  cursorSpan.className = "lyric-cursor";
  cursorSpan.setAttribute("aria-hidden", "true");
  const cursorBar = document.createElement("span");
  cursorBar.className = "lyric-cursor-bar";
  cursorSpan.appendChild(cursorBar);
  cursorSpan.hidden = true;
  const untypedSpan = document.createElement("span");
  untypedSpan.className = "lyric-untyped";
  untypedSpan.setAttribute("aria-hidden", "true");

  const segmenter = typeof Intl !== "undefined" && Intl.Segmenter
    ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
    : null;
  const splitGraphemes = (str) => (!str ? [] : segmenter ? Array.from(segmenter.segment(str), (s) => s.segment) : Array.from(str));
  const isReducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const showToast = (html) => {
    if (!toast) return;
    toast.innerHTML = html;
    toast.hidden = !html;
  };

  // Strip [text](url) -> text and standalone [section label] -> ""
  function cleanLyricLine(raw) {
    return raw
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/\[[^\]]*\]/g, "")
      .trim();
  }

  function applyVolume(currentTime) {
    if (muted) {
      audio.volume = 0;
      return;
    }
    if (currentTime >= END - FADE_OUT_SECONDS) {
      const fade = clamp((END - currentTime) / FADE_OUT_SECONDS, 0, 1);
      audio.volume = userVolume * fade;
    } else {
      audio.volume = userVolume;
    }
  }

  function seekToStart() {
    try {
      if (audio.readyState >= 1 && audio.seekable.length && audio.seekable.end(0) >= START) {
        audio.currentTime = START;
        readySeek = true;
        pendingSeek = false;
      } else {
        readySeek = false;
        pendingSeek = true;
        audio.addEventListener("loadedmetadata", () => {
          if (audio.seekable.length && audio.seekable.end(0) >= START) {
            audio.currentTime = START;
            readySeek = true;
            pendingSeek = false;
          }
        }, { once: true });
      }
    } catch (_) {}
  }

  function syncButtons() {
    if (playBtn) {
      const playing = !audio.paused && !audio.ended;
      playBtn.textContent = playing ? "Pause" : "Play";
      playBtn.classList.toggle("active", playing);
    }
    if (muteBtn) {
      muteBtn.textContent = muted ? "Unmute" : "Mute";
      muteBtn.classList.toggle("active", muted);
    }
  }

  function layoutLyrics() {
    const W = window.innerWidth;
    const H = window.innerHeight;
    const narrow = W <= 760;
    const fScale = W < 680 ? 0.68 : clamp(Math.min(W, H) / 960, 0.72, 1.15);
    const margins = {
      left: W < 680 ? 32 : Math.round(78 * fScale),
      right: W < 680 ? 32 : Math.round(84 * fScale),
      top: W < 680 ? 44 : Math.round(78 * fScale),
      bottom: W < 680 ? 44 : Math.round(78 * fScale),
    };
    const bounds = window.ASCIIPortrait?.getBounds?.();
    const controlsEl = document.getElementById("controls");
    const controlsRect = controlsEl && !controlsEl.hidden ? controlsEl.getBoundingClientRect() : null;

    let availW, maxAvailH, safeTop, safeBottom;

    if (narrow) {
      const bottomClear = controlsRect ? (H - controlsRect.top) + 20 : margins.bottom + 20;
      const sidePad = Math.max(24, margins.left);
      availW = Math.max(180, Math.min(Math.floor(W - sidePad * 2), 370));
      maxAvailH = Math.max(110, Math.floor(H * 0.25));
      panel.style.left = "50%";
      panel.style.right = "auto";
      panel.style.top = "auto";
      panel.style.bottom = `${Math.round(bottomClear)}px`;
      panel.style.transform = "translateX(-50%)";
      panel.style.width = `${availW}px`;
      panel.style.maxWidth = `${availW}px`;
    } else {
      const side = PANEL_SIDE.toLowerCase() === "right" ? "right" : "left";
      panel.dataset.side = side;
      const xStart = side === "left"
        ? margins.left + 24
        : (bounds ? bounds.right : W * 0.68) + 24;
      const xEnd = side === "left"
        ? (bounds ? bounds.left : W * 0.32) - 24
        : W - margins.right - 24;

      availW = Math.max(160, Math.floor(xEnd - xStart));
      safeTop = margins.top + 24;
      safeBottom = Math.min(H - margins.bottom - 24, (controlsRect ? controlsRect.top : H) - 24);
      maxAvailH = Math.max(140, Math.floor(safeBottom - safeTop));

      panel.style.left = `${Math.round(xStart)}px`;
      panel.style.right = "auto";
      panel.style.bottom = "auto";
      panel.style.top = "50%";
      panel.style.transform = "translateY(-50%)";
      panel.style.width = `${availW}px`;
      panel.style.maxWidth = `${availW}px`;
    }

    let size = narrow ? Math.round(clamp(W * 0.065, 22, 30)) : Math.round(clamp(W * 0.032, 26, 52));
    const applySize = (s) => {
      panel.style.setProperty("--lyric-size", `${s}px`);
      panel.style.setProperty("--lyric-sub-size", `${Math.round(s * 0.6)}px`);
    };
    applySize(size);

    if (!panel.hidden) {
      const tooTallOrWrapped = () => {
        const lineH = size * 1.25;
        const currLines = Math.round(currEl.getBoundingClientRect().height / lineH);
        return currEl.scrollWidth > availW + 1 || panel.scrollHeight > maxAvailH || currLines > 3;
      };
      while (size > 20 && tooTallOrWrapped()) {
        size -= 1;
        applySize(size);
      }
      if (!narrow) {
        const pr = panel.getBoundingClientRect();
        if (pr.top < safeTop) {
          panel.style.top = `${Math.round(safeTop + pr.height / 2)}px`;
        } else if (pr.bottom > safeBottom) {
          panel.style.top = `${Math.round(safeBottom - pr.height / 2)}px`;
        }
      }
    }
  }

  function updateTypewriter(t, showFull = false) {
    if (activeIdx < 0 || !currGraphemes.length) return;
    const total = currGraphemes.length;
    const reduced = isReducedMotion();
    let visibleChars = total;

    if (!showFull && !reduced && !syncMode) {
      const lineStart = LINE_TIMES[activeIdx];
      const nextStart = activeIdx + 1 < LINE_TIMES.length ? LINE_TIMES[activeIdx + 1] : END;
      const span = Math.max(0.2, nextStart - lineStart);
      const typeDuration = Math.max(span * TYPE_FRACTION, total / MAX_CPS);
      visibleChars = Math.floor(clamp((t - lineStart) / Math.max(0.05, typeDuration), 0, 1) * total);
    }

    const showCursor = CURSOR && !reduced && !showFull && !syncMode && visibleChars < total && (!audio.paused || (previewOffset !== null && !hasStartedOnce));
    if (visibleChars !== lastVisibleChars) {
      typedSpan.textContent = currGraphemes.slice(0, visibleChars).join("");
      untypedSpan.textContent = currGraphemes.slice(visibleChars).join("");
      lastVisibleChars = visibleChars;
    }
    if (showCursor !== lastCursorVisible) {
      cursorSpan.hidden = !showCursor;
      lastCursorVisible = showCursor;
    }
  }

  function renderLines(idx, animate, t = START, showFull = false) {
    if (!lines.length || idx < 0) {
      prevEl.textContent = "";
      typedSpan.textContent = "";
      untypedSpan.textContent = "";
      currEl.textContent = "";
      nextEl.textContent = "";
      currGraphemes = [];
      lastVisibleChars = -1;
      lastCursorVisible = false;
      cursorSpan.hidden = true;
      panel.hidden = true;
      return;
    }
    const safeIdx = clamp(idx, 0, lines.length - 1);
    panel.hidden = false;
    prevEl.textContent = safeIdx > 0 ? lines[safeIdx - 1] : "";
    nextEl.textContent = "";
    currGraphemes = splitGraphemes(lines[safeIdx]);
    lastVisibleChars = -1;
    lastCursorVisible = null;
    if (!typedSpan.parentNode) {
      currEl.textContent = "";
      currEl.append(typedSpan, cursorSpan, untypedSpan);
    }
    updateTypewriter(t, showFull);
    layoutLyrics();

    if (animate && isReducedMotion()) {
      currEl.classList.add("entering");
      requestAnimationFrame(() => currEl.classList.remove("entering"));
    }
  }

  function findLineIndex(t) {
    if (!lines.length || t < LINE_TIMES[0] || t >= END) return -1;
    let idx = 0;
    for (let i = 0; i < LINE_TIMES.length && i < lines.length; i++) {
      if (t >= LINE_TIMES[i]) idx = i;
      else break;
    }
    return idx;
  }

  function startClip(restart = false) {
    const needSeek = restart || audio.currentTime < START - 0.5 || audio.currentTime >= END - 0.15;
    hasStartedOnce = true;
    endedClip = false;
    if (playHint) playHint.hidden = true;

    if (needSeek) {
      if (audio.readyState >= 1 && audio.seekable.length && audio.seekable.end(0) >= START) {
        audio.currentTime = START;
        pendingSeek = false;
        applyVolume(START);
      } else {
        // Silence briefly until metadata/seekable arrives so 0:00..0:16 is never heard,
        // while calling audio.play() synchronously inside the user gesture.
        pendingSeek = true;
        audio.volume = 0;
        const onReady = () => {
          if (!pendingSeek) return;
          if (audio.seekable.length && audio.seekable.end(0) >= START) {
            audio.currentTime = START;
            pendingSeek = false;
            readySeek = true;
            applyVolume(START);
          }
        };
        audio.addEventListener("loadedmetadata", onReady, { once: true });
        audio.addEventListener("canplay", onReady, { once: true });
      }
    } else {
      pendingSeek = false;
      applyVolume(audio.currentTime);
    }

    const p = audio.play();
    if (p && typeof p.then === "function") {
      p.then(() => {
        syncButtons();
      }).catch((err) => {
        syncButtons();
        if (audio.error || (err && err.name === "NotSupportedError")) {
          showToast("Could not load <b>media/song.mp3</b>. Make sure <b>media/song.mp3</b> exists and open via a local server (e.g. <code>http://127.0.0.1:8765/</code>).");
        } else if (err && err.name === "NotAllowedError") {
          showToast("Browser blocked audio playback. Click <b>Play</b> or press <b>Space</b> to start the song.");
        }
      });
    }
    syncButtons();
  }

  function togglePlay() {
    if (audio.paused || audio.ended) {
      startClip(audio.currentTime < START || audio.currentTime >= END - 0.15);
    } else {
      audio.pause();
      updateTypewriter(audio.currentTime);
      syncButtons();
    }
  }

  function toggleMute() {
    muted = !muted;
    applyVolume(audio.currentTime);
    syncButtons();
  }

  function updateSyncBadge() {
    if (!syncBadge) return;
    syncBadge.hidden = !syncMode;
    if (syncMode) {
      syncBadge.textContent = `Sync ${syncMarks.length}/${lines.length || EXPECTED_LINES} · Enter`;
    }
  }

  function downloadTimesJson(times) {
    const json = JSON.stringify(times, null, 2) + "\n";
    try {
      localStorage.setItem(TIMES_STORAGE_KEY, json);
    } catch (_) {}

    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "lyrics-times.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);

    showToast(
      `Sync saved! Place <b>lyrics-times.json</b> inside <b>media/</b> (or copy below):<pre>${json.trim()}</pre><i>Click anywhere to dismiss.</i>`
    );
  }

  function toggleSyncMode() {
    if (!lines.length) return;
    syncMode = !syncMode;
    if (syncMode) {
      syncMarks = [];
      activeIdx = 0;
      renderLines(0, true, START, true);
      updateSyncBadge();
      startClip(true);
    } else {
      updateSyncBadge();
      showToast("");
    }
  }

  function markNextLine() {
    if (!syncMode || !lines.length) return;
    const t = Number(clamp(audio.currentTime, START, END).toFixed(2));
    syncMarks.push(t);
    window.ASCIIPortrait?.pulse();

    if (syncMarks.length >= lines.length) {
      LINE_TIMES = syncMarks.slice();
      syncMode = false;
      updateSyncBadge();
      downloadTimesJson(LINE_TIMES);
      return;
    }

    activeIdx = syncMarks.length;
    renderLines(activeIdx, true, t, true);
    updateSyncBadge();
  }

  async function loadMediaData() {
    // 1. Load media/lyrics.txt
    try {
      const res = await fetch("media/lyrics.txt", { cache: "no-store" });
      if (res.ok) {
        const text = await res.text();
        const cleaned = text.split(/\r?\n/).map(cleanLyricLine).filter(Boolean);
        if (cleaned.length !== EXPECTED_LINES) {
          showToast(
            `Found <b>${cleaned.length}</b> lyric lines in <b>media/lyrics.txt</b> (expected ${EXPECTED_LINES}). Please check the file.`
          );
          console.warn(`Expected ${EXPECTED_LINES} lyric lines in media/lyrics.txt, found ${cleaned.length}.`);
        }
        lines = cleaned;
      }
    } catch (err) {
      console.warn("Could not load media/lyrics.txt:", err);
    }

    // 2. Load media/lyrics-times.json if it exists (else localStorage fallback)
    let loadedTimes = null;
    try {
      const tres = await fetch("media/lyrics-times.json", { cache: "no-store" });
      if (tres.ok) {
        const parsed = await tres.json();
        if (Array.isArray(parsed) && parsed.every((n) => typeof n === "number" && !Number.isNaN(n))) {
          loadedTimes = parsed;
        }
      }
    } catch (_) {}

    if (!loadedTimes) {
      try {
        const saved = localStorage.getItem(TIMES_STORAGE_KEY);
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed) && parsed.every((n) => typeof n === "number" && !Number.isNaN(n))) {
            loadedTimes = parsed;
          }
        }
      } catch (_) {}
    }

    if (loadedTimes && loadedTimes.length) {
      LINE_TIMES = loadedTimes;
    }

    // Keep lyrics hidden before the first line starts.
    activeIdx = -1;
    renderLines(-1, false);

    // 3. Preload media/song.mp3 as a Blob URL so seeking to START (0:17) works
    // reliably even on simple local servers (like python -m http.server) without HTTP Range support.
    try {
      const ares = await fetch("media/song.mp3");
      if (ares.ok) {
        const blob = await ares.blob();
        const blobUrl = URL.createObjectURL(blob);
        const wasPaused = audio.paused;
        audio.src = blobUrl;
        audio.addEventListener("loadedmetadata", () => {
          audio.currentTime = START;
          readySeek = true;
          pendingSeek = false;
          if (!wasPaused) {
            applyVolume(START);
            audio.play().catch(() => {});
          }
        }, { once: true });
      }
    } catch (_) {}
  }

  const previewT = new URLSearchParams(location.search).get("t");
  const previewOffset = previewT !== null ? Math.max(0, parseFloat(previewT) || 0) : null;

  function tick() {
    requestAnimationFrame(tick);

    if (audio.paused && previewOffset !== null && !hasStartedOnce && lines.length) {
      const clampedT = clamp(START + previewOffset, START, END);
      const idx = findLineIndex(clampedT);
      if (idx !== activeIdx) {
        activeIdx = idx;
        renderLines(idx, false, clampedT);
      } else if (activeIdx >= 0) {
        updateTypewriter(clampedT);
      }
      return;
    }

    if (!audio.paused) {
      if (pendingSeek) {
        if (audio.readyState >= 1 && audio.seekable.length && audio.seekable.end(0) >= START) {
          audio.currentTime = START;
          pendingSeek = false;
          readySeek = true;
          applyVolume(START);
        } else {
          audio.volume = 0;
          return;
        }
      }
      applyVolume(audio.currentTime);

      if (audio.currentTime >= END) {
        audio.pause();
        audio.currentTime = START;
        applyVolume(START);
        endedClip = true;
        activeIdx = -1;
        renderLines(-1, false);
        syncButtons();
        if (syncMode && syncMarks.length > 0 && syncMarks.length < lines.length) {
          // Fill remaining lines if clip ended during sync mode.
          while (syncMarks.length < lines.length) syncMarks.push(END);
          LINE_TIMES = syncMarks.slice();
          syncMode = false;
          updateSyncBadge();
          downloadTimesJson(LINE_TIMES);
        }
        return;
      }

      if (!syncMode && !endedClip && lines.length) {
        const idx = findLineIndex(audio.currentTime);
        if (idx !== activeIdx) {
          const changed = activeIdx !== -1 && idx !== -1;
          activeIdx = idx;
          renderLines(idx, changed, audio.currentTime);
          if (changed) window.ASCIIPortrait?.pulse();
        } else if (activeIdx >= 0) {
          updateTypewriter(audio.currentTime);
        }
      }
    }
  }

  // Event listeners
  playBtn?.addEventListener("click", () => {
    togglePlay();
    playBtn.blur();
  });
  muteBtn?.addEventListener("click", () => {
    toggleMute();
    muteBtn.blur();
  });
  volumeInput?.addEventListener("input", () => {
    userVolume = parseFloat(volumeInput.value);
    if (muted && userVolume > 0) muted = false;
    applyVolume(audio.currentTime);
    syncButtons();
  });

  window.addEventListener("keydown", (e) => {
    if (e.target && (e.target.tagName === "INPUT" && e.target.type !== "range")) return;
    const k = e.key.toLowerCase();

    if (e.code === "Space") {
      e.preventDefault();
      togglePlay();
      return;
    }
    if (k === "m") {
      toggleMute();
      return;
    }
    if (k === "l") {
      toggleSyncMode();
      return;
    }
    if (e.key === "Enter" && syncMode) {
      e.preventDefault();
      markNextLine();
      return;
    }
    if (e.key === "Escape" && syncMode) {
      syncMode = false;
      updateSyncBadge();
      showToast("");
    }
  });

  window.ASCIILyrics = {
    replay(restartAudio = true) {
      endedClip = false;
      activeIdx = -1;
      renderLines(-1, false);
      if (restartAudio && (hasStartedOnce || !audio.paused)) {
        startClip(true);
      } else {
        seekToStart();
      }
    },
    togglePlay,
    toggleMute,
    toggleSync: toggleSyncMode,
    seek(sec) {
      const t = clamp(sec, START, END);
      audio.currentTime = t;
      applyVolume(t);
      if (hasStartedOnce && !syncMode && lines.length) {
        endedClip = t >= END;
        const idx = endedClip ? -1 : findLineIndex(t);
        if (idx !== activeIdx) {
          activeIdx = idx;
          renderLines(idx, false, t);
        } else if (activeIdx >= 0) {
          updateTypewriter(t);
        }
      }
    },
    getState() {
      return {
        START,
        END,
        PANEL_SIDE,
        TYPE_FRACTION,
        MAX_CPS,
        CURSOR,
        currentTime: audio.currentTime,
        paused: audio.paused,
        volume: audio.volume,
        muted,
        lineCount: lines.length,
        activeIdx,
        typedText: typedSpan.textContent,
        visibleChars: lastVisibleChars,
        totalChars: currGraphemes.length,
        cursorVisible: !cursorSpan.hidden,
        LINE_TIMES: LINE_TIMES.slice(),
        syncMode,
        syncCount: syncMarks.length,
      };
    },
  };

  window.addEventListener("resize", layoutLyrics);
  window.addEventListener("portrait-layout", layoutLyrics);

  seekToStart();
  syncButtons();
  loadMediaData();
  requestAnimationFrame(tick);
})();
