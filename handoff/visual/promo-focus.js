(() => {
  const promo = document.querySelector('#promo');
  const player = promo.closest('.player');
  let frame = 0;

  function update() {
    frame = 0;
    const bounds = player.getBoundingClientRect();
    // Fade as the promo leaves, even if a tall phone cannot scroll it fully away.
    const top = bounds.top + scrollY;
    const limit = document.documentElement.scrollHeight - innerHeight;
    const end = Math.min(top + bounds.height, limit);
    const start = Math.min(top, end * .55);
    const progress = Math.min(1, Math.max(0, (scrollY - start) / Math.max(1, end - start)));
    const shade = 1 - progress * progress * (3 - 2 * progress);
    document.body.style.setProperty('--promo-shade', shade.toFixed(5));
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(update);
  }

  addEventListener('scroll', schedule, { passive: true });
  addEventListener('resize', schedule);
  addEventListener('pageshow', schedule);
  new ResizeObserver(schedule).observe(document.body);
  schedule();
})();

// Mirrored beams and drifting haze share a clock. The player paints above them.
(() => {
  const canvas = document.querySelector('.promo-haze');
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const fog = document.createElement('canvas');
  fog.width = 1400;
  fog.height = 180;
  const paint = fog.getContext('2d');
  const pixels = paint.createImageData(1400, 180);
  // Smooth noise at several scales gives the mist soft, irregular edges.
  const grid = Float32Array.from({ length: 65536 }, () => Math.random());
  const mix = (a, b, t) => a + (b - a) * t;
  const smooth = t => t * t * (3 - 2 * t);
  function noise(x, y) {
    const i = Math.floor(x) + Math.floor(y) * 512;
    const u = smooth(x % 1), v = smooth(y % 1);
    return mix(mix(grid[i], grid[i+1], u), mix(grid[i+512], grid[i+513], u), v);
  }
  for (let y = 0; y < 180; y++) {
    for (let x = 0; x < 1400; x++) {
      const i = (y * 1400 + x) * 4;
      const h = y + 42 * noise(x/95, y/60) + 14 * noise(x/32, y/23);
      const density = .48 * noise(x/113, h/41) + .3 * noise(x/45, h/20)
        + .16 * noise(x/16, h/9) + .06 * noise(x/5, h/3);
      pixels.data[i] = 248;
      pixels.data[i+1] = 203;
      pixels.data[i+2] = 140;
      pixels.data[i+3] = 235 * Math.max(0, density - .29) ** 1.45;
    }
  }
  paint.putImageData(pixels, 0, 0);

  function glow(x, y, w, h, color) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(w, h);
    const light = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    light.addColorStop(0, color);
    light.addColorStop(1, 'transparent');
    ctx.fillStyle = light;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }

  function draw(t) {
    ctx.clearRect(0, 0, 1000, 180);
    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(fog, -195 + 165 * Math.sin(t/12), 0);
    ctx.globalAlpha = .6;
    ctx.drawImage(fog, -190 - 180 * Math.sin(t/9), 26, 1400, 154);
    ctx.globalAlpha = 1;
    for (const side of [1, -1]) {
      ctx.save();
      if (side < 0) { ctx.translate(1000, 0); ctx.scale(-1, 1); }
      ctx.translate(95, 142);
      ctx.save();
      ctx.transform(1, -.098 + .028 * Math.sin(t * .72), 0, 1, 0, 0);
      // Soft cones widen and fade with distance from each light.
      for (let j = 1; j <= 16; j++) {
        const beam = ctx.createLinearGradient(0, 0, 810, 0);
        beam.addColorStop(0, 'rgba(255,207,110,.069)');
        beam.addColorStop(.54, 'rgba(255,184,72,.023)');
        beam.addColorStop(.78, 'rgba(255,191,73,.015)');
        beam.addColorStop(1, 'transparent');
        ctx.fillStyle = beam;
        ctx.beginPath();
        ctx.moveTo(0, -2);
        ctx.lineTo(810, -j*1.45);
        ctx.lineTo(810, j*1.45);
        ctx.lineTo(0, 2);
        ctx.fill();
      }
      ctx.restore();
      glow(0, 0, 86, 42, '#ff9b28a6');
      glow(0, 0, 38, 9, '#ffca61');
      glow(0, 0, 13, 5, '#fff9da');
      ctx.restore();
    }
    ctx.globalCompositeOperation = 'destination-in';
    const fade = ctx.createLinearGradient(0, 0, 0, 180);
    fade.addColorStop(0, 'transparent');
    fade.addColorStop(.5, 'black');
    fade.addColorStop(.8, 'black');
    fade.addColorStop(1, 'transparent');
    ctx.fillStyle = fade;
    ctx.fillRect(0, 0, 1000, 180);
    const edges = ctx.createLinearGradient(0, 0, 1000, 0);
    edges.addColorStop(0, 'transparent');
    edges.addColorStop(.1, 'black');
    edges.addColorStop(.9, 'black');
    edges.addColorStop(1, 'transparent');
    ctx.fillStyle = edges;
    ctx.fillRect(0, 0, 1000, 180);
  }

  let timer, visible = false;
  function refresh() {
    clearInterval(timer);
    if (!visible || document.hidden) return;
    draw(0);
    if (!reduced.matches) {
      const start = performance.now();
      timer = setInterval(() => draw((performance.now() - start) / 1000), 40);
    }
  }
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    refresh();
  }).observe(canvas);
  reduced.addEventListener('change', refresh);
  document.addEventListener('visibilitychange', refresh);
  refresh();
})();
