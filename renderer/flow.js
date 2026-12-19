/* ─────────────────────────────────────────────────────────────
   FLOW.JS — Flow Studio: Offline Focus Timer & Procedural
   Ambient Soundscapes (100% Web Audio API, zero external files)
   ───────────────────────────────────────────────────────────── */

'use strict';

const FlowModule = (() => {
  const PRESETS = {
    focus: { label: 'Focus', minutes: 25, isFocus: true },
    deep:  { label: 'Deep',  minutes: 50, isFocus: true },
    break: { label: 'Break', minutes: 5,  isFocus: false },
    rest:  { label: 'Rest',  minutes: 15, isFocus: false },
  };
  const RING_CIRCUMFERENCE = 2 * Math.PI * 58; // r = 58

  let currentPreset = 'focus';
  let totalSeconds = 25 * 60;
  let remainingSeconds = 25 * 60;
  let isRunning = false;
  let tickTimer = null;

  // Web Audio state
  let audioCtx = null;
  let masterGain = null;
  let activeSound = null; // null | 'rain' | 'ocean' | 'wind' | 'drone'
  let activeCleanup = null;
  let volume = 0.45;
  let muted = false;

  function ensureFlowStats() {
    if (!App.state.settings.flowStats) {
      App.state.settings.flowStats = { totalSessions: 0, totalMinutes: 0, byDate: {} };
    }
    if (!App.state.settings.flowStats.byDate) {
      App.state.settings.flowStats.byDate = {};
    }
    return App.state.settings.flowStats;
  }

  function formatMMSS(sec) {
    const safe = Math.max(0, Math.floor(sec));
    const m = Math.floor(safe / 60);
    const s = safe % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function updateUI() {
    const timeEl = document.getElementById('flow-time-display');
    const modeEl = document.getElementById('flow-mode-label');
    const ringEl = document.getElementById('flow-ring-progress');
    const startBtn = document.getElementById('btn-flow-toggle');
    const startLabel = document.getElementById('flow-toggle-label');
    const startIcon = document.getElementById('flow-toggle-icon');
    const pillBtn = document.getElementById('btn-topbar-flow');
    const pillLabel = document.getElementById('flow-pill-label');
    const pillEq = document.getElementById('flow-pill-eq');
    const badgeEl = document.getElementById('flow-sessions-count');

    if (timeEl) timeEl.textContent = formatMMSS(remainingSeconds);
    if (modeEl) modeEl.textContent = isRunning ? `${PRESETS[currentPreset].label} · Active` : PRESETS[currentPreset].label;

    if (ringEl) {
      const ratio = totalSeconds > 0 ? remainingSeconds / totalSeconds : 0;
      ringEl.style.strokeDasharray = `${RING_CIRCUMFERENCE}`;
      ringEl.style.strokeDashoffset = `${RING_CIRCUMFERENCE * (1 - ratio)}`;
    }

    if (startLabel) startLabel.textContent = isRunning ? 'Pause' : (remainingSeconds < totalSeconds && remainingSeconds > 0 ? 'Resume' : 'Start Session');
    if (startIcon) {
      startIcon.setAttribute('data-lucide', isRunning ? 'pause' : 'play');
    }
    if (startBtn) startBtn.classList.toggle('is-running', isRunning);

    if (pillBtn) {
      pillBtn.classList.toggle('is-running', isRunning);
      pillBtn.classList.toggle('is-sound-on', Boolean(activeSound));
    }
    if (pillLabel) {
      pillLabel.textContent = isRunning ? formatMMSS(remainingSeconds) : 'Flow';
    }
    if (pillEq) {
      pillEq.classList.toggle('hidden', !activeSound);
    }

    if (badgeEl) {
      const stats = ensureFlowStats();
      badgeEl.textContent = String(stats.totalSessions || 0);
    }

    document.querySelectorAll('.flow-preset-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset && btn.dataset.preset === currentPreset);
    });

    document.querySelectorAll('.flow-sound-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset && btn.dataset.sound === activeSound);
    });

    const volSlider = document.getElementById('flow-volume-slider');
    const volPct = document.getElementById('flow-volume-pct');
    const volIcon = document.getElementById('flow-volume-icon');
    if (volSlider) volSlider.value = String(Math.round((muted ? 0 : volume) * 100));
    if (volPct) volPct.textContent = `${Math.round((muted ? 0 : volume) * 100)}%`;
    if (volIcon) volIcon.setAttribute('data-lucide', muted || volume === 0 ? 'volume-x' : 'volume-2');

    if (window.App && App.refreshIcons) App.refreshIcons();
  }

  function setPreset(key) {
    if (!PRESETS[key]) return;
    stopTimer();
    currentPreset = key;
    totalSeconds = PRESETS[key].minutes * 60;
    remainingSeconds = totalSeconds;
    updateUI();
  }

  function adjustMinutes(deltaMin) {
    if (isRunning) return;
    const curMin = Math.round(totalSeconds / 60);
    const nextMin = Math.min(120, Math.max(1, curMin + deltaMin));
    totalSeconds = nextMin * 60;
    remainingSeconds = totalSeconds;
    updateUI();
  }

  function stopTimer() {
    isRunning = false;
    if (tickTimer) {
      clearInterval(tickTimer);
      tickTimer = null;
    }
  }

  function resetTimer() {
    stopTimer();
    remainingSeconds = totalSeconds;
    updateUI();
  }

  function completeSession() {
    stopTimer();
    remainingSeconds = 0;
    const preset = PRESETS[currentPreset];
    playChime();

    if (preset.isFocus) {
      const stats = ensureFlowStats();
      const mins = Math.max(1, Math.round(totalSeconds / 60));
      const today = App.getLocalDateString();
      stats.totalSessions = (stats.totalSessions || 0) + 1;
      stats.totalMinutes = (stats.totalMinutes || 0) + mins;
      stats.byDate[today] = (stats.byDate[today] || 0) + 1;
      App.persistSettings();
      if (App.showToast) App.showToast(`Focus session complete! +${mins} min logged in Cairn.`);
      if (App.state.activeView === 'empty' && App.renderHomeDashboard) {
        App.renderHomeDashboard();
      }
    } else if (App.showToast) {
      App.showToast('Break complete — ready to jump back into flow!');
    }

    // Reset timer back to preset length so user can start next session immediately
    remainingSeconds = totalSeconds;
    updateUI();
  }

  function toggleTimer() {
    if (isRunning) {
      stopTimer();
      updateUI();
      return;
    }
    if (remainingSeconds <= 0) remainingSeconds = totalSeconds;
    isRunning = true;
    tickTimer = setInterval(() => {
      remainingSeconds -= 1;
      if (remainingSeconds <= 0) {
        completeSession();
      } else {
        // Lightweight update during ticks (avoid refreshing lucide SVGs every second)
        const timeEl = document.getElementById('flow-time-display');
        const ringEl = document.getElementById('flow-ring-progress');
        const pillLabel = document.getElementById('flow-pill-label');
        const formatted = formatMMSS(remainingSeconds);
        if (timeEl) timeEl.textContent = formatted;
        if (pillLabel) pillLabel.textContent = formatted;
        if (ringEl) {
          const ratio = totalSeconds > 0 ? remainingSeconds / totalSeconds : 0;
          ringEl.style.strokeDashoffset = `${RING_CIRCUMFERENCE * (1 - ratio)}`;
        }
      }
    }, 1000);
    updateUI();
  }

  // ── Procedural Offline Web Audio Engine ─────────────────────
  function getAudioContext() {
    if (audioCtx) {
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
      return audioCtx;
    }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    audioCtx = new Ctx();
    masterGain = audioCtx.createGain();
    masterGain.gain.value = muted ? 0 : volume;
    masterGain.connect(audioCtx.destination);
    return audioCtx;
  }

  function createNoiseBuffer(ctx, type = 'pink', durationSec = 4) {
    const length = ctx.sampleRate * durationSec;
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const out = buffer.getChannelData(ch);
      if (type === 'brown') {
        let last = 0;
        for (let i = 0; i < length; i++) {
          const white = Math.random() * 2 - 1;
          last = (last + 0.02 * white) / 1.02;
          out[i] = last * 3.2;
        }
      } else {
        // Pink noise (Paul Kellet's refined filter)
        let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
        for (let i = 0; i < length; i++) {
          const white = Math.random() * 2 - 1;
          b0 = 0.99886 * b0 + white * 0.0555179;
          b1 = 0.99332 * b1 + white * 0.0750759;
          b2 = 0.96900 * b2 + white * 0.1538520;
          b3 = 0.86650 * b3 + white * 0.3104856;
          b4 = 0.55000 * b4 + white * 0.5329522;
          b5 = -0.7616 * b5 - white * 0.0168980;
          out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.08;
          b6 = white * 0.115926;
        }
      }
    }
    return buffer;
  }

  function stopSound() {
    if (activeCleanup) {
      try { activeCleanup(); } catch (_) {}
      activeCleanup = null;
    }
    activeSound = null;
  }

  function startSound(kind) {
    const ctx = getAudioContext();
    if (!ctx || !masterGain) {
      if (App.showToast) App.showToast('Audio engine unavailable in this environment.');
      return;
    }

    stopSound();

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, ctx.currentTime);
    env.gain.setTargetAtTime(0.85, ctx.currentTime, 0.25);
    env.connect(masterGain);

    const nodes = [env];

    if (kind === 'rain') {
      const src = ctx.createBufferSource();
      src.buffer = createNoiseBuffer(ctx, 'pink', 5);
      src.loop = true;

      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 380;

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 2600;

      src.connect(hp);
      hp.connect(lp);
      lp.connect(env);
      src.start();
      nodes.push(src, hp, lp);
    } else if (kind === 'ocean') {
      const src = ctx.createBufferSource();
      src.buffer = createNoiseBuffer(ctx, 'brown', 6);
      src.loop = true;

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 420;

      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      lfo.frequency.value = 0.11;
      lfoGain.gain.value = 260;
      lfo.connect(lfoGain);
      lfoGain.connect(lp.frequency);

      src.connect(lp);
      lp.connect(env);
      src.start();
      lfo.start();
      nodes.push(src, lp, lfo, lfoGain);
    } else if (kind === 'wind') {
      const src = ctx.createBufferSource();
      src.buffer = createNoiseBuffer(ctx, 'pink', 5);
      src.loop = true;

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 540;
      bp.Q.value = 1.6;

      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      lfo.frequency.value = 0.16;
      lfoGain.gain.value = 220;
      lfo.connect(lfoGain);
      lfoGain.connect(bp.frequency);

      src.connect(bp);
      bp.connect(env);
      src.start();
      lfo.start();
      nodes.push(src, bp, lfo, lfoGain);
    } else if (kind === 'drone') {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 480;
      lp.connect(env);
      nodes.push(lp);

      const freqs = [110, 164.81, 220, 277.18];
      freqs.forEach((f, idx) => {
        const osc = ctx.createOscillator();
        const og = ctx.createGain();
        osc.type = idx % 2 === 0 ? 'sine' : 'triangle';
        osc.frequency.value = f + (idx % 2 === 0 ? -0.4 : 0.4);
        og.gain.value = idx === 0 ? 0.18 : 0.08;
        osc.connect(og);
        og.connect(lp);
        osc.start();
        nodes.push(osc, og);
      });
    }

    activeSound = kind;
    activeCleanup = () => {
      try {
        env.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.12);
      } catch (_) {}
      setTimeout(() => {
        nodes.forEach(n => {
          try { if (typeof n.stop === 'function') n.stop(); } catch (_) {}
          try { if (typeof n.disconnect === 'function') n.disconnect(); } catch (_) {}
        });
      }, 360);
    };
  }

  function toggleSound(kind) {
    if (activeSound === kind) {
      stopSound();
    } else {
      startSound(kind);
    }
    updateUI();
  }

  function setVolume(val) {
    volume = Math.max(0, Math.min(1, Number(val)));
    if (volume > 0) muted = false;
    if (masterGain && audioCtx) {
      try {
        masterGain.gain.setTargetAtTime(muted ? 0 : volume, audioCtx.currentTime, 0.05);
      } catch (_) {}
    }
    updateUI();
  }

  function toggleMute() {
    muted = !muted;
    if (masterGain && audioCtx) {
      try {
        masterGain.gain.setTargetAtTime(muted ? 0 : volume, audioCtx.currentTime, 0.05);
      } catch (_) {}
    }
    updateUI();
  }

  function playChime() {
    try {
      const ctx = getAudioContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      [523.25, 659.25, 783.99].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.0001, now + i * 0.16);
        gain.gain.exponentialRampToValueAtTime(0.16, now + i * 0.16 + 0.04);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.16 + 0.85);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + i * 0.16);
        osc.stop(now + i * 0.16 + 0.9);
      });
    } catch (_) {}
  }

  function togglePopover() {
    const pop = document.getElementById('flow-popover');
    if (!pop) return;
    pop.classList.toggle('hidden');
    if (!pop.classList.contains('hidden')) updateUI();
  }

  function init() {
    const btnTogglePop = document.getElementById('btn-topbar-flow');
    const pop = document.getElementById('flow-popover');
    if (btnTogglePop && pop) {
      btnTogglePop.addEventListener('click', (e) => {
        e.stopPropagation();
        togglePopover();
      });
      document.addEventListener('click', (e) => {
        if (!pop.classList.contains('hidden') &&
            !pop.contains(e.target) &&
            e.target !== btnTogglePop &&
            !btnTogglePop.contains(e.target)) {
          pop.classList.add('hidden');
        }
      });
    }

    document.querySelectorAll('.flow-preset-btn').forEach(btn => {
      btn.addEventListener('click', () => setPreset(btn.dataset.preset));
    });

    const btnMinus = document.getElementById('btn-flow-minus');
    const btnPlus = document.getElementById('btn-flow-plus');
    const btnToggle = document.getElementById('btn-flow-toggle');
    const btnReset = document.getElementById('btn-flow-reset');
    const volSlider = document.getElementById('flow-volume-slider');
    const volBtn = document.getElementById('btn-flow-mute');

    if (btnMinus) btnMinus.addEventListener('click', () => adjustMinutes(-5));
    if (btnPlus) btnPlus.addEventListener('click', () => adjustMinutes(5));
    if (btnToggle) btnToggle.addEventListener('click', toggleTimer);
    if (btnReset) btnReset.addEventListener('click', resetTimer);
    if (volSlider) volSlider.addEventListener('input', (e) => setVolume(Number(e.target.value) / 100));
    if (volBtn) volBtn.addEventListener('click', toggleMute);

    document.querySelectorAll('.flow-sound-btn').forEach(btn => {
      btn.addEventListener('click', () => toggleSound(btn.dataset.sound));
    });

    updateUI();
  }

  return {
    init,
    togglePopover,
    toggleTimer,
    resetTimer,
    setPreset,
    adjustMinutes,
    toggleSound,
    stopSound,
    setVolume,
    toggleMute,
    updateUI,
    getState: () => ({ currentPreset, totalSeconds, remainingSeconds, isRunning, activeSound }),
  };
})();

window.FlowModule = FlowModule;
