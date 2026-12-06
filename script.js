(() => {
  const MIN_AGE = 13;
  const MAX_AGE = 99;
  const START_AGE = 30;

  // Wheel geometry
  const RADIUS = 215;          // virtual cylinder radius in px
  const RAD_PER_YEAR = 0.082;  // angular spacing between ticks
  const MAX_ANGLE = 1.38;      // ticks past this are hidden
  const CURVE_DROP = 14;       // how far the edges sag, in px

  let age = START_AGE;         // continuous position, e.g. 30.24
  let shownAge = START_AGE;    // last whole number displayed
  let velocity = 0;            // years per frame
  let dragging = false;
  let lastX = 0;
  let lastMoveTime = 0;
  let scrolling = false;
  let scrollTimer = null;
  let pulseTimer = null;

  const wheel = document.getElementById('wheel');
  const ticksEl = document.getElementById('ticks');
  const tensEl = document.getElementById('tens');
  const onesEl = document.getElementById('ones');
  const needle = document.querySelector('.needle');
  const soundBtn = document.getElementById('sound-toggle');
  const soundLabel = document.getElementById('sound-label');
  const themeBtn = document.getElementById('theme-toggle');
  const themeLabel = document.getElementById('theme-label');

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  /* Sound */

  let audioCtx = null;
  let soundOn = true;

  function getAudio() {
    if (!soundOn) return null;
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) audioCtx = new Ctx();
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playTick(value, intensity = 1) {
    const ctx = getAudio();
    if (!ctx) return;

    const t = ctx.currentTime;
    const tenth = value % 10 === 0;
    const fifth = value % 5 === 0;
    const level = clamp(intensity, 0.35, 1);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime((tenth ? 0.24 : 0.16) * level, t);
    gain.gain.exponentialRampToValueAtTime(0.0008, t + 0.028);
    gain.connect(ctx.destination);

    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(tenth ? 1350 : fifth ? 1650 : 1950, t);
    osc.frequency.exponentialRampToValueAtTime(tenth ? 260 : 340, t + 0.022);
    osc.connect(gain);
    osc.start(t);
    osc.stop(t + 0.03);

    const len = Math.floor(ctx.sampleRate * 0.014);
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      samples[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.35));
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(tenth ? 2100 : 2800, t);
    filter.Q.setValueAtTime(2.2, t);

    noise.connect(filter);
    filter.connect(gain);
    noise.start(t);
  }

  /* Number readout */

  function rollDigit(col, char, dir) {
    const glyphs = col.querySelectorAll('.glyph');
    glyphs.forEach((g, i) => {
      if (i < glyphs.length - 1) {
        g.remove();
        return;
      }
      g.classList.remove('roll-in-up', 'roll-in-down');
      g.classList.add(dir === 'up' ? 'roll-out-up' : 'roll-out-down');
      g.addEventListener('animationend', () => g.remove(), { once: true });
    });

    const next = document.createElement('span');
    next.className = 'glyph ' + (dir === 'up' ? 'roll-in-up' : 'roll-in-down');
    next.textContent = char;
    col.appendChild(next);
  }

  function updateReadout(next, prev) {
    const dir = next > prev ? 'up' : 'down';
    const from = String(prev).padStart(2, '0');
    const to = String(next).padStart(2, '0');

    if (from[0] !== to[0]) rollDigit(tensEl, to[0], dir);
    if (from[1] !== to[1]) rollDigit(onesEl, to[1], dir);

    needle.classList.add('pulse');
    clearTimeout(pulseTimer);
    pulseTimer = setTimeout(() => needle.classList.remove('pulse'), 120);

    wheel.setAttribute('aria-valuenow', String(next));
  }

  /* Ticks */

  const ticks = new Map();

  function buildTicks() {
    const frag = document.createDocumentFragment();

    for (let n = MIN_AGE; n <= MAX_AGE; n++) {
      const ten = n % 10 === 0;
      const five = !ten && n % 5 === 0;

      const tick = document.createElement('div');
      tick.className = 'tick' + (ten ? ' ten' : five ? ' five' : '');

      const bar = document.createElement('div');
      bar.className = 'tick-bar';
      tick.appendChild(bar);

      if (ten) {
        const label = document.createElement('span');
        label.className = 'tick-label';
        label.textContent = n;
        tick.appendChild(label);
      }

      frag.appendChild(tick);
      ticks.set(n, tick);
    }

    ticksEl.appendChild(frag);
  }

  function render() {
    const nearest = Math.round(clamp(age, MIN_AGE, MAX_AGE));

    if (nearest !== shownAge) {
      playTick(nearest, Math.abs(velocity) * 2.2 + 0.45);
      updateReadout(nearest, shownAge);
      shownAge = nearest;
    }

    for (let n = MIN_AGE; n <= MAX_AGE; n++) {
      const tick = ticks.get(n);
      const offset = n - age;
      const theta = offset * RAD_PER_YEAR;

      if (Math.abs(theta) > MAX_ANGLE) {
        tick.style.display = 'none';
        continue;
      }

      const cos = Math.cos(theta);
      const x = Math.sin(theta) * RADIUS;
      const y = (1 - cos) * CURVE_DROP;
      const sx = 0.58 + 0.42 * cos;
      const sy = 0.78 + 0.22 * cos;

      tick.style.display = 'flex';
      tick.style.transform =
        `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) translateX(-50%) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`;
      tick.style.opacity = Math.pow(Math.max(0, cos), 1.45).toFixed(3);
      tick.classList.toggle('active', Math.abs(offset) < 0.38);
    }
  }

  /* Physics */

  function step() {
    if (!dragging) {
      if (Math.abs(velocity) > 0.0005) {
        age += velocity;
        velocity *= 0.915;
      } else {
        velocity = 0;
      }

      if (age < MIN_AGE) {
        age += (MIN_AGE - age) * 0.26;
        velocity *= 0.55;
      } else if (age > MAX_AGE) {
        age -= (age - MAX_AGE) * 0.26;
        velocity *= 0.55;
      }

      if (!scrolling && Math.abs(velocity) < 0.045) {
        const target = Math.round(clamp(age, MIN_AGE, MAX_AGE));
        const diff = target - age;
        age = Math.abs(diff) > 0.0008 ? age + diff * 0.19 : target;
      }
    }

    render();
    requestAnimationFrame(step);
  }

  function pxToYears(dx) {
    return dx / (RADIUS * RAD_PER_YEAR);
  }

  function rubberBand(value) {
    if (value < MIN_AGE) return MIN_AGE - Math.tanh((MIN_AGE - value) * 0.25) * 1.4;
    if (value > MAX_AGE) return MAX_AGE + Math.tanh((value - MAX_AGE) * 0.25) * 1.4;
    return value;
  }

  /* Input */

  wheel.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    getAudio();
    dragging = true;
    velocity = 0;
    lastX = e.clientX;
    lastMoveTime = performance.now();
    wheel.setPointerCapture(e.pointerId);
  });

  wheel.addEventListener('pointermove', (e) => {
    if (!dragging) return;

    const now = performance.now();
    const dt = Math.max(1, now - lastMoveTime);
    const delta = -pxToYears(e.clientX - lastX);

    age = rubberBand(age + delta);
    velocity = velocity * 0.35 + (delta / dt) * 16.67 * 0.65;

    lastX = e.clientX;
    lastMoveTime = now;
  });

  function endDrag(e) {
    if (!dragging) return;
    dragging = false;

    try {
      wheel.releasePointerCapture(e.pointerId);
    } catch (_) {}

    // Held still before letting go: no flick
    if (performance.now() - lastMoveTime > 65) velocity = 0;
  }

  wheel.addEventListener('pointerup', endDrag);
  wheel.addEventListener('pointercancel', endDrag);

  wheel.addEventListener('wheel', (e) => {
    e.preventDefault();
    getAudio();
    scrolling = true;

    const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    const years = delta * 0.016;

    age = rubberBand(age + years);
    velocity = years * 0.35;

    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => { scrolling = false; }, 95);
  }, { passive: false });

  wheel.addEventListener('keydown', (e) => {
    let dir = 0;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') dir = 1;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') dir = -1;
    if (!dir) return;

    e.preventDefault();
    getAudio();
    const target = clamp(Math.round(age) + dir, MIN_AGE, MAX_AGE);
    velocity = (target - age) * 0.28;
    age = target;
  });

  /* Toggles */

  soundBtn.addEventListener('click', () => {
    soundOn = !soundOn;
    soundBtn.classList.toggle('muted', !soundOn);
    soundLabel.textContent = soundOn ? 'Sound on' : 'Muted';
    if (soundOn) playTick(shownAge, 0.8);
  });

  themeBtn.addEventListener('click', () => {
    const dark = document.body.dataset.theme !== 'dark';
    document.body.dataset.theme = dark ? 'dark' : 'light';
    themeLabel.textContent = dark ? 'Light background' : 'Dark background';
  });

  buildTicks();
  render();
  requestAnimationFrame(step);
})();
