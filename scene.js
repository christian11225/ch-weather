/* Dynamic sky scene: sun/moon at their real position, stars, clouds, rain, snow,
   thunderstorms, fog, rainbows and birds. Pure canvas, no dependencies.

   Performance modes (persisted in localStorage 'weather.anim'):
   - 'full'  60 fps, devicePixelRatio up to 2, all effects (default on desktop)
   - 'lite'  ~20 fps, dpr 1, fewer particles, pre-rendered cloud sprites and the
             animation paused while scrolling (default on mobile/coarse pointers)
   - 'off'   static image, redrawn only when the weather state changes
             (also the default when the user prefers reduced motion)
   'auto' picks 'lite' or 'full' based on the device. */

const TAU = Math.PI * 2;
const rnd = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
function mix(c1, c2, t) {
  return [Math.round(lerp(c1[0], c2[0], t)), Math.round(lerp(c1[1], c2[1], t)), Math.round(lerp(c1[2], c2[2], t))];
}
const rgb = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

/* Palettes per phase */
const PAL = {
  night:     { top: [8, 12, 30],   mid: [14, 22, 48],  low: [22, 34, 66] },
  astronomical: { top: [10, 14, 36], mid: [26, 24, 62], low: [54, 40, 82] },
  nautical:  { top: [22, 32, 70],  mid: [68, 56, 110], low: [150, 96, 116] },
  civil:     { top: [42, 66, 126], mid: [128, 102, 150], low: [246, 156, 108] },
  golden:    { top: [58, 120, 190], mid: [150, 172, 208], low: [252, 194, 132] },
  day:       { top: [36, 104, 182], mid: [96, 160, 218], low: [178, 214, 238] }
};

export class SkyScene {
  constructor(canvas) {
    this.cv = canvas;
    this.ctx = canvas.getContext('2d');
    this.pref = localStorage.getItem('weather.anim') || 'auto';
    this.mode = this.pref === 'auto' ? SkyScene.autoMode() : this.pref;
    this.dpr = this.mode === 'full' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
    this.t = 0;
    this.state = { kind: 'clear', isDay: 1, cloudCover: 0, sunAlt: 30, sunAz: 180, moonAlt: 20, moonAz: 90, moonIllum: 0.5, moonWaxing: true, intensity: 0 };
    this.flash = 0;
    this.nextBolt = 1.5;
    this.bolt = null;
    this.stars = [];
    this.clouds = [];
    this.drops = [];
    this.flakes = [];
    this.snowGround = [];
    this.birds = [];
    this.rainbowAlpha = 0;
    this.scrolling = false;
    this.running = false;
    this.skyKey = '';
    this.skyGrad = null;
    this.vignette = null;
    this.last = performance.now();
    this.lastDraw = 0;
    this.loop = this.loop.bind(this);
    this.resize();
    window.addEventListener('resize', () => this.resize());
    /* Pause while scrolling: the canvas is position:fixed, so repainting it
       during scroll forces the compositor to re-rasterize everything above it
       (glass cards, backdrop blurs) — a main cause of scroll jank on mobile. */
    let scrollTimer = null;
    window.addEventListener('scroll', () => {
      this.scrolling = true;
      clearTimeout(scrollTimer);
      scrollTimer = setTimeout(() => { this.scrolling = false; this.last = performance.now(); }, 150);
    }, { passive: true });
    if (this.mode === 'off') this.draw();
    else this.start();
  }

  static autoMode() {
    if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) return 'off';
    if (typeof matchMedia === 'function' && (matchMedia('(pointer: coarse)').matches || matchMedia('(max-width: 820px)').matches)) return 'lite';
    return 'full';
  }

  get lite() { return this.mode === 'lite'; }

  start() {
    if (this.running || this.mode === 'off') return;
    this.running = true;
    this.last = performance.now();
    requestAnimationFrame(this.loop);
  }

  setPreference(pref) {
    this.pref = pref;
    const mode = pref === 'auto' ? SkyScene.autoMode() : pref;
    if (mode === this.mode) return;
    this.mode = mode;
    this.dpr = this.mode === 'full' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
    this.running = false;
    this.resize();
    if (this.mode === 'off') this.draw();
    else this.start();
  }

  resize() {
    const r = this.cv.getBoundingClientRect();
    this.w = Math.max(320, r.width); this.h = Math.max(320, r.height);
    this.cv.width = Math.round(this.w * this.dpr);
    this.cv.height = Math.round(this.h * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.skyKey = ''; this.skyGrad = null; this.vignette = null;
    this.buildStars();
    this.buildClouds();
    this.buildSnowGround();
    const birdCount = this.mode === 'full' ? 5 : this.mode === 'lite' ? 2 : 0;
    this.birds = Array.from({ length: birdCount }, () => ({
      x: rnd(-80, this.w + 80), y: rnd(this.h * 0.18, this.h * 0.45),
      v: rnd(14, 30), ph: rnd(0, TAU), s: rnd(0.7, 1.3)
    }));
    /* Assigning canvas.width/height clears the canvas. On mobile, hiding/showing
       the browser URL bar fires resize events mid-scroll — exactly while the
       animation loop is paused — which left the canvas black until scrolling
       stopped. Always repaint immediately after a resize. */
    this.draw();
  }

  buildStars() {
    const divisor = this.lite ? 11000 : 5200;
    const n = Math.round((this.w * this.h) / divisor);
    this.stars = Array.from({ length: n }, () => ({
      x: Math.random() * this.w, y: Math.random() * this.h * 0.85,
      r: rnd(0.4, 1.6), ph: rnd(0, TAU), sp: rnd(0.6, 2.4), hue: Math.random() < 0.15 ? 'warm' : 'white'
    }));
  }

  buildClouds() {
    const cover = this.state.cloudCover;
    const n = Math.round(2 + cover / 12);
    this.clouds = Array.from({ length: Math.max(3, Math.min(11, n)) }, (_, i) => this.newCloud(i, true));
  }

  newCloud(i, initial) {
    const scale = rnd(0.65, 1.6);
    const puffs = [];
    const count = Math.round(rnd(5, 9));
    for (let p = 0; p < count; p++) {
      puffs.push({ dx: rnd(-70, 70) * scale, dy: rnd(-18, 14) * scale, r: rnd(22, 46) * scale });
    }
    const c = {
      x: initial ? Math.random() * this.w : -180 * scale,
      y: rnd(this.h * 0.06, this.h * 0.46),
      scale, puffs,
      v: rnd(4, 14) * (0.6 + this.state.cloudCover / 150),
      a: clamp(0.25 + this.state.cloudCover / 130, 0.25, 0.95) * rnd(0.8, 1),
      shade: rnd(-12, 12),
      sprite: null, ox: 0, oy: 0, sw: 0, sh: 0
    };
    this.renderCloudSprite(c);
    return c;
  }

  /* Cloud colour for the current state — same computation as the original
     per-frame drawing, so the scene keeps looking identical. */
  cloudColor(c) {
    const st = this.state;
    const stormy = st.kind === 'storm';
    const base = stormy ? [86, 92, 108] : mix([255, 255, 255], [226, 232, 244], 0.5);
    let col = st.isDay ? mix([252, 252, 255], [150, 158, 176], clamp(st.cloudCover / 100)) : mix([76, 86, 110], [46, 54, 74], clamp(st.cloudCover / 100));
    if (st.kind === 'fog') col = mix(col, [190, 196, 204], 0.5);
    if (stormy) col = mix(mix(col, base, 0.55), [40, 44, 58], 0.45);
    if (st.kind === 'rain' && st.cloudCover > 85) col = mix(col, [96, 104, 122], 0.35);
    return [clamp(col[0] + c.shade), clamp(col[1] + c.shade), clamp(col[2] + c.shade)];
  }

  /* Pre-render the cloud (gradient + blur) once into an offscreen sprite.
     The expensive ctx.filter blur used to run for every cloud on every frame. */
  renderCloudSprite(c) {
    const st = this.state;
    const col = this.cloudColor(c);
    const pad = 8 * c.scale + 18; // room for the blur
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of c.puffs) {
      minX = Math.min(minX, p.dx - p.r); maxX = Math.max(maxX, p.dx + p.r);
      minY = Math.min(minY, p.dy - p.r); maxY = Math.max(maxY, p.dy + p.r);
    }
    minX -= pad; minY -= pad; maxX += pad; maxY += pad;
    const w = Math.max(1, Math.ceil(maxX - minX));
    const h = Math.max(1, Math.ceil(maxY - minY));
    const cv = document.createElement('canvas');
    cv.width = Math.ceil(w * this.dpr);
    cv.height = Math.ceil(h * this.dpr);
    const ctx = cv.getContext('2d');
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.translate(-minX, -minY); // cloud centre (0,0) maps into the sprite
    ctx.filter = 'blur(' + (6 * c.scale).toFixed(1) + 'px)';
    const gr = ctx.createLinearGradient(0, -60 * c.scale, 0, 40 * c.scale);
    gr.addColorStop(0, rgb(mix(col, [255, 255, 255], st.isDay ? 0.28 : 0.12)));
    gr.addColorStop(0.6, rgb(col));
    gr.addColorStop(1, rgb(mix(col, [60, 70, 88], st.isDay ? 0.35 : 0.15)));
    ctx.fillStyle = gr;
    ctx.beginPath();
    for (const p of c.puffs) {
      ctx.moveTo(p.dx + p.r, p.dy);
      ctx.arc(p.dx, p.dy, p.r, 0, TAU);
    }
    ctx.fill();
    c.sprite = cv;
    c.ox = minX; c.oy = minY; c.sw = w; c.sh = h;
  }

  buildSnowGround() {
    this.snowGround = Array.from({ length: 60 }, () => ({
      x: Math.random() * this.w, r: rnd(1.5, 4), a: rnd(0.3, 0.9)
    }));
  }

  setState(s) {
    const prev = this.state;
    const prevCover = prev.cloudCover;
    const rebuild = Math.abs((s.cloudCover ?? prevCover) - prevCover) > 10 || s.forceClouds ||
      (s.kind != null && s.kind !== prev.kind) || (s.isDay != null && s.isDay !== prev.isDay);
    Object.assign(this.state, s);
    if (rebuild) this.buildClouds();
    if (this.mode === 'off') {
      this.seedStatic();
      this.draw();
    }
  }

  /* In 'off' mode there is no animation loop: seed precipitation particles once
     at random positions so the static image still shows rain/snow. */
  seedStatic() {
    const st = this.state;
    const isRain = ['rain', 'drizzle', 'storm', 'sleet'].includes(st.kind);
    const isSnow = st.kind === 'snow';
    const targetDrops = isRain ? Math.round(clamp(st.intensity, 0.15, 1) * (st.kind === 'drizzle' ? 130 : 340)) : 0;
    const targetFlakes = isSnow ? Math.round(clamp(st.intensity, 0.2, 1) * 220) : 0;
    this.drops = Array.from({ length: targetDrops }, () => this.newDrop(false));
    this.flakes = Array.from({ length: targetFlakes }, () => this.newFlake(false));
    const wantBow = ['drizzle', 'rain'].includes(st.kind) && st.isDay && st.sunAlt > 2 && st.sunAlt < 32 && st.cloudCover < 92;
    this.rainbowAlpha = wantBow ? 0.5 : 0;
  }

  /* phase of the day for the palette */
  phase() {
    const a = this.state.sunAlt;
    if (a > 8) return 'day';
    if (a > 0) return 'golden';
    if (a > -6) return 'civil';
    if (a > -12) return 'nautical';
    if (a > -18) return 'astronomical';
    return 'night';
  }

  skyColors() {
    const st = this.state;
    const ph = this.phase();
    let base = PAL[ph];
    const t = clamp((st.sunAlt + 4) / 12); // smooth golden↔day transition
    if (ph === 'golden') base = { top: mix(PAL.golden.top, PAL.day.top, t), mid: mix(PAL.golden.mid, PAL.day.mid, t), low: mix(PAL.golden.low, PAL.day.low, t) };
    // cloud cover greys the sky out
    const gray = clamp((st.cloudCover - 25) / 70) * (st.kind === 'storm' || st.kind === 'rain' || st.kind === 'snow' ? 1 : 0.78);
    const greyCol = st.isDay ? [118, 128, 142] : [26, 32, 44];
    const out = {
      top: mix(base.top, mix(base.top, greyCol, 0.55), gray),
      mid: mix(base.mid, greyCol, gray * 0.9),
      low: mix(base.low, mix(greyCol, [160, 168, 178], 0.3 * (st.isDay)), gray)
    };
    if (st.kind === 'storm') { out.top = mix(out.top, [16, 18, 30], 0.6); out.mid = mix(out.mid, [30, 34, 48], 0.6); }
    if (st.kind === 'fog') { out.mid = mix(out.mid, st.isDay ? [176, 182, 190] : [60, 66, 78], 0.6); out.low = mix(out.low, st.isDay ? [196, 200, 206] : [74, 80, 92], 0.6); }
    return out;
  }

  /* sky coordinates → screen: az 90=E, 180=S, 270=W ; alt -5..90 */
  project(az, alt) {
    const spanAz = 150; // degrees visible
    let d = ((az - this.centerAz + 540) % 360) - 180;
    const x = this.w / 2 + (d / spanAz) * this.w * 1.15;
    const y = this.h * 0.78 - (alt / 62) * this.h * 0.68;
    return { x, y, visible: Math.abs(d) < spanAz * 0.75 && alt > -8 };
  }

  get centerAz() { return 180; }

  loop(now) {
    if (!this.running) return;
    requestAnimationFrame(this.loop);
    if (document.hidden) { this.last = now; return; }
    const minFrame = this.lite ? 45 : 0; // ~22 fps in lite mode
    if (now - this.last < minFrame) return;
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (this.scrolling) {
      /* While scrolling, skip animation updates and draw only occasionally:
         little enough to keep scrolling smooth, often enough that the canvas
         never stays blank (browsers may evict an undrawn canvas under memory
         pressure; mobile URL-bar resize events clear it too — resize()
         repaints immediately). */
      if (now - this.lastDraw < 400) return;
      this.lastDraw = now;
      this.draw();
      return;
    }
    this.lastDraw = now;
    this.t += dt;
    this.update(dt);
    this.draw();
  }

  update(dt) {
    const st = this.state;
    // clouds drift
    for (const c of this.clouds) {
      c.x += c.v * dt;
      if (c.x - 180 * c.scale > this.w) Object.assign(c, this.newCloud(0, false));
    }
    // precipitation
    const isRain = ['rain', 'drizzle', 'storm', 'sleet'].includes(st.kind);
    const isSnow = st.kind === 'snow';
    const targetDrops = isRain ? Math.round(clamp(st.intensity, 0.15, 1) * (st.kind === 'drizzle' ? (this.lite ? 45 : 130) : (this.lite ? 110 : 340))) : 0;
    const targetFlakes = isSnow ? Math.round(clamp(st.intensity, 0.2, 1) * (this.lite ? 70 : 220)) : 0;
    while (this.drops.length < targetDrops) this.drops.push(this.newDrop());
    while (this.drops.length > targetDrops) this.drops.pop();
    while (this.flakes.length < targetFlakes) this.flakes.push(this.newFlake());
    while (this.flakes.length > targetFlakes) this.flakes.pop();
    const slant = clamp(st.wind / 60, 0, 0.7);
    for (const d of this.drops) {
      d.y += d.v * dt; d.x += d.v * slant * 0.55 * dt;
      if (d.y > this.h + 10) Object.assign(d, this.newDrop(true));
    }
    for (const f of this.flakes) {
      f.ph += dt * f.sp;
      f.y += f.v * dt; f.x += Math.sin(f.ph) * 12 * dt + st.wind * 0.12 * dt;
      if (f.y > this.h + 6) Object.assign(f, this.newFlake(true));
    }
    // thunderstorm
    if (st.kind === 'storm') {
      this.nextBolt -= dt;
      if (this.nextBolt <= 0) {
        this.flash = 1;
        this.nextBolt = rnd(2.5, 8);
        if (Math.random() < 0.75) this.bolt = this.makeBolt();
      }
      if (this.flash > 0) this.flash = Math.max(0, this.flash - dt * 3.2);
      if (this.bolt && (this.bolt.life -= dt) < 0) this.bolt = null;
    }
    // rainbow appears with drizzle/light rain and a low sun
    const wantBow = ['drizzle', 'rain'].includes(st.kind) && st.isDay && st.sunAlt > 2 && st.sunAlt < 32 && st.cloudCover < 92;
    this.rainbowAlpha = lerp(this.rainbowAlpha, wantBow ? 0.5 : 0, dt * 0.8);
    // birds in clear daylight
    for (const b of this.birds) {
      b.x += b.v * dt; b.ph += dt * 9;
      if (b.x > this.w + 100) { b.x = -100; b.y = rnd(this.h * 0.18, this.h * 0.45); }
    }
  }

  newDrop(top = false) {
    const st = this.state;
    const speed = st.kind === 'drizzle' ? rnd(280, 420) : rnd(650, 1100);
    return { x: Math.random() * this.w, y: top ? rnd(-this.h * 0.5, -10) : Math.random() * this.h, v: speed, len: speed * rnd(0.012, 0.022), a: rnd(0.25, 0.7) };
  }
  newFlake(top = false) {
    const depth = Math.random();               // 0 = far, 1 = close
    return {
      x: Math.random() * this.w, y: top ? rnd(-40, -4) : Math.random() * this.h,
      v: 18 + depth * 90, r: 0.9 + depth * 3.6, ph: rnd(0, TAU), sp: rnd(0.6, 2.2),
      a: 0.35 + depth * 0.6, depth
    };
  }
  makeBolt() {
    const pts = [];
    let x = rnd(this.w * 0.15, this.w * 0.85), y = -10;
    while (y < this.h * rnd(0.45, 0.72)) {
      pts.push([x, y]);
      y += rnd(18, 46);
      x += rnd(-26, 26);
    }
    return { pts, life: rnd(0.18, 0.42), alpha: rnd(0.6, 1) };
  }

  draw() {
    const { ctx, w, h } = this;
    const st = this.state;
    const sky = this.skyColors();

    // sky — gradient cached; the colours only change slowly with the sun
    const key = sky.top.join() + '|' + sky.mid.join() + '|' + sky.low.join() + '|' + w + 'x' + h;
    if (key !== this.skyKey) {
      this.skyKey = key;
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, rgb(sky.top));
      g.addColorStop(0.42, rgb(sky.mid));
      g.addColorStop(0.82, rgb(sky.low));
      g.addColorStop(1, rgb(mix(sky.low, [0, 0, 0], 0.25)));
      this.skyGrad = g;
    }
    ctx.fillStyle = this.skyGrad; ctx.fillRect(0, 0, w, h);

    const nightness = clamp((-st.sunAlt + 2) / 14);
    if (nightness > 0.02) this.drawStars(nightness);

    if (st.isDay || st.sunAlt > -6) this.drawSunScape();
    if (!st.isDay) this.drawMoon();
    this.drawClouds();
    if (!st.isDay && st.kind !== 'storm' && st.kind !== 'fog' && (st.cloudCover < 60 || st.moonIllum > 0.85)) this.drawMoonTop();
    if (this.rainbowAlpha > 0.01) this.drawRainbow();
    this.drawWeatherFx();
    this.drawLand();
    if (st.kind === 'fog') this.drawFog();
    if (this.birds.length && st.isDay && st.cloudCover < 70 && !['rain', 'snow', 'storm'].includes(st.kind)) this.drawBirds();
    if (this.flash > 0) { ctx.fillStyle = `rgba(226,232,255,${this.flash * 0.55})`; ctx.fillRect(0, 0, w, h); }
    if (this.bolt) this.drawBolt();
    // vignette — cached per canvas size
    if (!this.vignette) {
      const v = ctx.createRadialGradient(w / 2, h * 0.55, h * 0.2, w / 2, h * 0.6, h * 1.1);
      v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.35)');
      this.vignette = v;
    }
    ctx.fillStyle = this.vignette; ctx.fillRect(0, 0, w, h);
  }

  drawStars(nightness) {
    const { ctx } = this;
    for (const s of this.stars) {
      const tw = 0.6 + 0.4 * Math.sin(this.t * s.sp + s.ph);
      const a = nightness * tw * (s.y < this.h * 0.55 ? 1 : 0.55) * 0.85;
      if (a < 0.03) continue;
      ctx.fillStyle = s.hue === 'warm' ? `rgba(255,226,200,${a})` : `rgba(226,236,255,${a})`;
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r * 0.85, 0, TAU); ctx.fill();
      if (s.r > 1.3 && !this.lite) {
        ctx.fillStyle = `rgba(255,255,255,${a * 0.07})`;
        ctx.beginPath(); ctx.arc(s.x, s.y, s.r * 2.6, 0, TAU); ctx.fill();
      }
    }
    // every now and then a shooting star
    const tw = this.t % 23;
    if (nightness > 0.5 && tw < 0.5) {
      const p = tw / 0.5;
      const x = this.w * 0.72 - p * 160, y = this.h * 0.18 + p * 90;
      const gr = ctx.createLinearGradient(x, y, x + 70, y - 40);
      gr.addColorStop(0, `rgba(255,255,255,${(1 - p) * 0.9})`); gr.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.strokeStyle = gr; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 70, y - 40); ctx.stroke();
    }
  }

  drawSunScape() {
    const { ctx } = this;
    const st = this.state;
    const p = this.project(st.sunAz, Math.max(st.sunAlt, -6));
    const sx = p.x, sy = p.y;
    const warm = clamp(1 - st.sunAlt / 18); // low = warm orange
    const core = mix([255, 250, 226], [255, 150, 70], warm);
    const rainy = ['rain', 'snow', 'fog'].includes(st.kind) ? 0.5 : (st.kind === 'storm' ? 0.18 : 1);
    const overcast = st.kind === 'cloudy' ? Math.max(0.12, 1 - (st.cloudCover - 40) / 55) : 1;

    // glow + rays
    const glowR = Math.max(this.h * 0.55, 320);
    const gg = ctx.createRadialGradient(sx, sy, 0, sx, sy, glowR);
    gg.addColorStop(0, rgb(core, 0.55 * rainy * overcast));
    gg.addColorStop(0.12, rgb(core, 0.22 * rainy * overcast));
    gg.addColorStop(0.45, rgb(mix(core, [255, 190, 120], 0.5), 0.07 * rainy * overcast));
    gg.addColorStop(1, rgb(core, 0));
    ctx.fillStyle = gg; ctx.fillRect(0, 0, this.w, this.h);

    if (st.cloudCover < 90 && !['storm', 'rain', 'snow', 'fog'].includes(st.kind)) {
      ctx.save();
      ctx.translate(sx, sy);
      ctx.globalCompositeOperation = 'lighter';
      const n = this.lite ? 7 : 14;
      for (let i = 0; i < n; i++) {
        const ang = (i / n) * TAU + this.t * 0.05;
        const len = this.h * (0.5 + 0.35 * Math.sin(i * 2.3 + this.t * 0.3));
        const grd = ctx.createLinearGradient(0, 0, Math.cos(ang) * len, Math.sin(ang) * len);
        grd.addColorStop(0, rgb(core, 0.12 * rainy));
        grd.addColorStop(1, rgb(core, 0));
        ctx.strokeStyle = grd; ctx.lineWidth = 10 + (i % 3) * 8;
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(ang) * len, Math.sin(ang) * len); ctx.stroke();
      }
      ctx.restore();
    }

    // sun disc (weaker/hidden with heavy cloud cover)
    const sunVis = st.kind === 'cloudy' ? Math.max(0, 1 - (st.cloudCover - 45) / 40) : 1;
    if (sunVis <= 0.02) return;
    const R = this.h * 0.045 * (0.65 + 0.35 * sunVis);
    ctx.save();
    ctx.globalAlpha = sunVis;
    const dg = ctx.createRadialGradient(sx, sy, 0, sx, sy, R);
    dg.addColorStop(0, rgb([255, 255, 250], 0.98 * rainy + 0.15));
    dg.addColorStop(0.7, rgb(core, 0.95 * rainy + 0.1));
    dg.addColorStop(1, rgb(core, 0.6 * rainy));
    ctx.fillStyle = dg;
    ctx.beginPath(); ctx.arc(sx, sy, R, 0, TAU); ctx.fill();
    ctx.restore();
  }

  drawMoon() {
    const { ctx } = this;
    const st = this.state;
    if (st.isDay) return;
    this.drawMoonLight();
    const p = this.project(st.moonAz, Math.max(st.moonAlt, -4));
    const mx = p.x, my = p.y;
    const R = this.h * 0.05;
    const vis = clamp((st.moonAlt + 6) / 10);
    if (vis <= 0.01) return;
    // halo
    const hg = ctx.createRadialGradient(mx, my, R * 0.8, mx, my, R * 6);
    hg.addColorStop(0, `rgba(200,215,245,${0.18 * vis})`);
    hg.addColorStop(1, 'rgba(200,215,245,0)');
    ctx.fillStyle = hg; ctx.fillRect(0, 0, this.w, this.h);

    ctx.save();
    ctx.globalAlpha = vis;
    // dark side (earthshine)
    ctx.fillStyle = 'rgba(26,32,52,0.85)';
    ctx.beginPath(); ctx.arc(mx, my, R, 0, TAU); ctx.fill();
    // lit disc via phase angle
    const ang = st.moonPhaseAngle ?? 0;
    // terminator: ellipse width = |cos(phase)| * R, side depends on waxing
    const term = Math.cos((ang * Math.PI) / 180);
    ctx.save();
    ctx.beginPath();
    ctx.arc(mx, my, R, -Math.PI / 2, Math.PI / 2, false);
    if (term >= 0) {
      // waxing: dark left, lit right
      ctx.ellipse(mx, my, Math.abs(term) * R, R, 0, Math.PI / 2, -Math.PI / 2, st.moonWaxing ? false : true);
    } else {
      ctx.ellipse(mx, my, Math.abs(term) * R, R, 0, Math.PI / 2, -Math.PI / 2, st.moonWaxing ? true : false);
    }
    ctx.closePath();
    const mg = ctx.createRadialGradient(mx - R * 0.25, my - R * 0.25, R * 0.1, mx, my, R);
    mg.addColorStop(0, '#fdfdf5'); mg.addColorStop(1, '#d7dbe8');
    ctx.fillStyle = mg; ctx.fill();
    // craters
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = 'rgba(150,156,176,0.35)';
    for (const [dx, dy, r] of [[-0.28, -0.2, 0.18], [0.16, 0.1, 0.24], [0.3, -0.32, 0.12], [-0.1, 0.34, 0.15], [0.02, -0.05, 0.09]]) {
      ctx.beginPath(); ctx.arc(mx + dx * R, my + dy * R, r * R, 0, TAU); ctx.fill();
    }
    ctx.restore();
    ctx.restore();
  }

  /* moon above the clouds (with little cloud cover the moon stays visible) */
  drawMoonTop() {
    const { ctx } = this;
    const st = this.state;
    const p = this.project(st.moonAz, Math.max(st.moonAlt, -4));
    if (!p.visible || st.moonAlt < -2) return;
    const vis = clamp((st.moonAlt + 4) / 8);
    const R = this.h * 0.05;
    ctx.save();
    ctx.globalAlpha = vis * 0.9;
    const ang = st.moonPhaseAngle ?? 0;
    const term = Math.cos((ang * Math.PI) / 180);
    const cx = p.x, cy = p.y;
    ctx.beginPath(); ctx.arc(cx, cy, R * 0.98, 0, TAU);
    ctx.save();
    ctx.clip();
    ctx.fillStyle = '#f6f7fb';
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(28,34,52,0.88)';
    ctx.beginPath();
    const rx = Math.abs(term) * R;
    const dir = (term >= 0 ? 1 : -1) * (st.moonWaxing ? 1 : -1);
    ctx.ellipse(cx, cy, rx, R, 0, dir > 0 ? -Math.PI / 2 : Math.PI / 2, dir > 0 ? Math.PI / 2 : -Math.PI / 2, dir > 0);
    ctx.fill();
    ctx.restore();
    ctx.restore();
  }

  /* moonlight effect: soft glow on the sky + gentle reflection, at night only */
  drawMoonLight() {
    const { ctx } = this;
    const st = this.state;
    const p = this.project(st.moonAz, Math.max(st.moonAlt, -6));
    if (!p.visible || st.moonAlt < -5) return;
    const amount = clamp((st.moonAlt + 5) / 12) * (0.25 + st.moonIllum * 0.75) * (1 - st.cloudCover / 170);
    const R = Math.max(this.h * 0.6, 340);
    const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, R);
    g.addColorStop(0, `rgba(190,208,240,${0.13 * amount})`);
    g.addColorStop(0.25, `rgba(150,175,220,${0.06 * amount})`);
    g.addColorStop(1, 'rgba(120,150,210,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, this.w, this.h);
  }

  /* heavy, layered cloud ceiling during thunderstorms / heavy showers */
  drawStormCeiling() {
    const { ctx, w, h } = this;
    for (let i = 0; i < 3; i++) {
      const y = h * (0.02 + i * 0.09);
      const g = ctx.createLinearGradient(0, y, 0, y + h * 0.3);
      const dark = i === 0 ? 'rgba(20,22,34,0.92)' : i === 1 ? 'rgba(32,36,52,0.82)' : 'rgba(46,52,70,0.62)';
      g.addColorStop(0, dark);
      g.addColorStop(0.55, dark.replace(/[0-9.]+\)$/, '0.45)'));
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      for (let x = 0; x <= w; x += 40) {
        const yy = y + Math.sin(x / 130 + i * 1.7 + this.t * 0.05) * 16 + Math.sin(x / 47 + i) * 7;
        ctx.lineTo(x, yy);
      }
      ctx.lineTo(w, 0); ctx.closePath(); ctx.fill();
    }
    // lighter storm patches
    const flick = 0.05 + 0.05 * Math.sin(this.t * 0.7);
    const gg = ctx.createRadialGradient(w * 0.5, h * 0.22, 0, w * 0.5, h * 0.22, w * 0.5);
    gg.addColorStop(0, `rgba(120,132,168,${flick})`);
    gg.addColorStop(1, 'rgba(120,132,168,0)');
    ctx.fillStyle = gg; ctx.fillRect(0, 0, w, h);
  }

  drawClouds() {
    const { ctx } = this;
    const st = this.state;
    const nightness = clamp((-st.sunAlt + 2) / 14);
    const stormy = st.kind === 'storm';
    if (stormy) this.drawStormCeiling();
    for (const c of this.clouds) {
      if (!c.sprite) this.renderCloudSprite(c);
      ctx.save();
      ctx.globalAlpha = c.a * (1 - nightness * 0.3) * (st.kind === 'cloudy' ? 0.9 : 0.78);
      ctx.drawImage(c.sprite, c.x + c.ox, c.y + c.oy, c.sw, c.sh);
      ctx.restore();
    }
  }

  drawRainbow() {
    const { ctx } = this;
    const cx = this.w / 2, cy = this.h * 1.05, rOut = this.h * 0.85;
    const colors = [[255, 0, 0], [255, 127, 0], [255, 255, 0], [0, 220, 80], [0, 150, 255], [75, 0, 180], [160, 0, 200]];
    ctx.save();
    ctx.globalAlpha = this.rainbowAlpha * 0.5;
    for (let i = 0; i < colors.length; i++) {
      ctx.strokeStyle = rgb(colors[i], 0.55);
      ctx.lineWidth = this.h * 0.022;
      ctx.beginPath(); ctx.arc(cx, cy, rOut - i * this.h * 0.022, Math.PI * 1.12, Math.PI * 1.88); ctx.stroke();
    }
    ctx.restore();
  }

  drawWeatherFx() {
    const { ctx } = this;
    const st = this.state;
    if (this.drops.length) {
      ctx.save();
      ctx.lineCap = 'round';
      const slant = clamp(st.wind / 60, 0, 0.7);
      for (const d of this.drops) {
        ctx.strokeStyle = `rgba(186,214,248,${d.a * 0.85})`;
        ctx.lineWidth = st.kind === 'drizzle' ? 1 : 1.6;
        ctx.beginPath();
        ctx.moveTo(d.x, d.y); ctx.lineTo(d.x - d.len * slant, d.y - d.len); ctx.stroke();
      }
      ctx.restore();
    }
    if (this.flakes.length) {
      ctx.save();
      const sorted = [...this.flakes].sort((a, b) => a.depth - b.depth);
      for (const f of sorted) {
        ctx.fillStyle = `rgba(246,250,255,${f.a})`;
        if (f.depth > 0.75) {
          const gr = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r * 1.6);
          gr.addColorStop(0, `rgba(255,255,255,${f.a})`);
          gr.addColorStop(1, 'rgba(255,255,255,0)');
          ctx.fillStyle = gr;
          ctx.beginPath(); ctx.arc(f.x, f.y, f.r * 1.6, 0, TAU); ctx.fill();
        } else {
          ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, TAU); ctx.fill();
        }
      }
      ctx.restore();
    }
    if (st.kind === 'sleet') {
      ctx.save();
      for (const d of this.drops.slice(0, this.lite ? 40 : 120)) {
        ctx.fillStyle = `rgba(220,235,255,${d.a * 0.7})`;
        ctx.fillRect(d.x, d.y, 2, 2);
      }
      ctx.restore();
    }
  }

  drawLand() {
    const { ctx, w, h } = this;
    const st = this.state;
    const groundY = h * 0.86;
    const nightness = clamp((-st.sunAlt + 2) / 14);
    let col = mix([28, 48, 66], [8, 12, 22], nightness);
    if (st.kind === 'snow') col = mix(col, [226, 234, 246], 0.55);
    if (st.kind === 'storm') col = mix(col, [16, 18, 26], 0.5);
    // hills
    ctx.fillStyle = rgb(mix(col, [40, 60, 60], 0.5));
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let x = 0; x <= w; x += 24) {
      const y = groundY - 26 - Math.sin(x / 180) * 18 - Math.sin(x / 61) * 9;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(w, h); ctx.closePath(); ctx.fill();
    // foreground
    ctx.fillStyle = rgb(col);
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let x = 0; x <= w; x += 20) {
      const y = groundY + 14 - Math.sin(x / 260 + 1.4) * 14 - Math.sin(x / 83) * 6;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(w, h); ctx.closePath(); ctx.fill();
    // snow cover + sparkle
    if (st.kind === 'snow') {
      ctx.save();
      const sg = ctx.createLinearGradient(0, groundY - 4, 0, h);
      const bright = st.isDay ? [244, 248, 255] : [150, 165, 192];
      sg.addColorStop(0, rgb(bright, 0.15));
      sg.addColorStop(0.45, rgb(bright, 0.62));
      sg.addColorStop(1, rgb(bright, 0.82));
      ctx.fillStyle = sg;
      ctx.beginPath(); ctx.moveTo(0, h);
      for (let x = 0; x <= w; x += 20) {
        ctx.lineTo(x, groundY + 6 - Math.sin(x / 260 + 1.4) * 10 - Math.sin(x / 83) * 4);
      }
      ctx.lineTo(w, h); ctx.closePath(); ctx.fill();
      const t = this.t;
      for (const sp of this.snowGround) {
        const tw = 0.35 + 0.65 * Math.abs(Math.sin(t * 1.4 + sp.x));
        ctx.fillStyle = `rgba(255,255,255,${0.18 + tw * 0.5})`;
        ctx.beginPath(); ctx.arc(sp.x, groundY + 20 + Math.sin(sp.x / 40) * 8, sp.r * 0.8, 0, TAU); ctx.fill();
      }
      ctx.restore();
    }
    // water reflection during rain
    if (['rain', 'drizzle', 'storm'].includes(st.kind)) {
      const wy = h * 0.965;
      const grd = ctx.createLinearGradient(0, wy - 30, 0, h);
      grd.addColorStop(0, 'rgba(140,170,200,0)'); grd.addColorStop(1, 'rgba(140,170,200,0.16)');
      ctx.fillStyle = grd; ctx.fillRect(0, wy - 30, w, 34);
    }
  }

  drawFog() {
    const { ctx, w, h } = this;
    ctx.save();
    for (let i = 0; i < 3; i++) {
      const y = h * (0.6 + i * 0.12);
      const x = ((this.t * (8 + i * 6)) % (w + 400)) - 200;
      const g = ctx.createLinearGradient(x - 200, y, x + 420, y);
      g.addColorStop(0, 'rgba(220,226,232,0)');
      g.addColorStop(0.5, `rgba(220,226,232,${0.10 + i * 0.03})`);
      g.addColorStop(1, 'rgba(220,226,232,0)');
      ctx.fillStyle = g; ctx.fillRect(x - 200, y - 60, 620, 120);
    }
    ctx.restore();
  }

  drawBirds() {
    const { ctx } = this;
    ctx.save();
    ctx.strokeStyle = 'rgba(20,26,36,0.55)';
    ctx.lineWidth = 1.8; ctx.lineCap = 'round';
    for (const b of this.birds) {
      const flap = Math.sin(b.ph) * 5 * b.s;
      ctx.beginPath();
      ctx.moveTo(b.x - 9 * b.s, b.y + flap);
      ctx.quadraticCurveTo(b.x - 4 * b.s, b.y - 3 * b.s, b.x, b.y);
      ctx.quadraticCurveTo(b.x + 4 * b.s, b.y - 3 * b.s, b.x + 9 * b.s, b.y + flap);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawBolt() {
    const { ctx } = this;
    ctx.save();
    ctx.globalAlpha = this.bolt.alpha * clamp(this.bolt.life / 0.4);
    ctx.strokeStyle = '#eaf0ff'; ctx.lineWidth = 2.6; ctx.shadowColor = '#9fb6ff'; ctx.shadowBlur = 18;
    ctx.beginPath();
    this.bolt.pts.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
    ctx.stroke();
    ctx.restore();
  }
}
