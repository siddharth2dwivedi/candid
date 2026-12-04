/*
 * Song Clip Playback + Synced Frosted-Glass Lyrics Panel
 * Plays START..END (0:17 to 1:16) with a ~1.5s fade-out at END.
 * Loads lines from media/lyrics.txt and optional timings from media/lyrics-times.json.
 */
(() => {
  "use strict";

  const START = 17;
  const END = 76;
  const FADE_OUT_SECONDS = 1.5;
  const PANEL_SIDE = "RIGHT"; // "LEFT" | "RIGHT"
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
  const timeEl = document.getElementById("lyricTime");
  const hintEl = document.getElementById("lyricHint");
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
  let syncMode = false;
  let syncMarks = [];
  let hasStartedOnce = false;
  let readySeek = false;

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

  function formatTime(sec) {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    const r = String(s % 60).padStart(2, "0");
    return `${m}:${r}`;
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
      if (audio.readyState >= 1) {
        audio.currentTime = START;
        readySeek = true;
      } else {
        readySeek = false;
        audio.addEventListener("loadedmetadata", () => {
          audio.currentTime = START;
          readySeek = true;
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

  function renderLines(idx, animate) {
    if (!lines.length) {
      prevEl.textContent = "";
      currEl.textContent = "";
      nextEl.textContent = "";
      return;
    }
    const safeIdx = clamp(idx, 0, lines.length - 1);
    prevEl.textContent = safeIdx > 0 ? lines[safeIdx - 1] : "";
    currEl.textContent = lines[safeIdx];
    nextEl.textContent = safeIdx < lines.length - 1 ? lines[safeIdx + 1] : "";

    if (animate) {
      currEl.classList.add("entering");
      requestAnimationFrame(() => currEl.classList.remove("entering"));
    }
  }

  function findLineIndex(t) {
    if (!lines.length) return -1;
    let idx = 0;
    for (let i = 0; i < LINE_TIMES.length && i < lines.length; i++) {
      if (t >= LINE_TIMES[i]) idx = i;
      else break;
    }
    return idx;
  }

  async function startClip(restart = false) {
    if (restart || audio.currentTime < START || audio.currentTime >= END - 0.15) {
      if (audio.readyState >= 1) {
        audio.currentTime = START;
      } else {
        await new Promise((resolve) => {
          audio.addEventListener("loadedmetadata", () => {
            audio.currentTime = START;
            resolve();
          }, { once: true });
          audio.load();
        });
      }
    }
    hasStartedOnce = true;
    if (hintEl) hintEl.hidden = true;
    applyVolume(audio.currentTime);
    try {
      await audio.play();
    } catch (_) {
      // Autoplay blocked or file missing; UI state stays clean.
    }
    syncButtons();
  }

  function togglePlay() {
    if (audio.paused || audio.ended) {
      startClip(audio.currentTime < START || audio.currentTime >= END - 0.15);
    } else {
      audio.pause();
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
      renderLines(0, true);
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
    renderLines(activeIdx, true);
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

    if (lines.length) {
      panel.hidden = false;
      activeIdx = 0;
      renderLines(0, false);
    }
  }

  const previewT = new URLSearchParams(location.search).get("t");
  const previewOffset = previewT !== null ? Math.max(0, parseFloat(previewT) || 0) : null;

  function tick() {
    requestAnimationFrame(tick);
    const t = !audio.paused
      ? audio.currentTime
      : previewOffset !== null && !hasStartedOnce
        ? START + previewOffset
        : readySeek
          ? audio.currentTime
          : START;
    const clampedT = clamp(t, START, END);

    if (timeEl) {
      timeEl.textContent = `${formatTime(clampedT)} / ${formatTime(END)}`;
    }

    if (audio.paused && previewOffset !== null && !hasStartedOnce && lines.length) {
      const idx = findLineIndex(clampedT);
      if (idx !== activeIdx) {
        activeIdx = idx;
        renderLines(idx, false);
      }
    }

    if (!audio.paused) {
      if (audio.currentTime < START - 0.5) {
        audio.currentTime = START;
      }
      applyVolume(audio.currentTime);

      if (audio.currentTime >= END) {
        audio.pause();
        audio.currentTime = START;
        applyVolume(START);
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

      if (!syncMode && lines.length) {
        const idx = findLineIndex(audio.currentTime);
        if (idx !== activeIdx) {
          const changed = activeIdx !== -1;
          activeIdx = idx;
          renderLines(idx, changed);
          if (changed) window.ASCIIPortrait?.pulse();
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
      activeIdx = 0;
      renderLines(0, false);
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
      audio.currentTime = clamp(sec, START, END);
      applyVolume(audio.currentTime);
    },
    getState() {
      return {
        START,
        END,
        PANEL_SIDE,
        currentTime: audio.currentTime,
        paused: audio.paused,
        volume: audio.volume,
        muted,
        lineCount: lines.length,
        activeIdx,
        LINE_TIMES: LINE_TIMES.slice(),
        syncMode,
        syncCount: syncMarks.length,
      };
    },
  };

  seekToStart();
  syncButtons();
  loadMediaData();
  requestAnimationFrame(tick);
})();
