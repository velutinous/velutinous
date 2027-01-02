// Draws the scene as engraved lines. A hand lifts the lines like land under a cloth.

const BONES = [[0, 1, .2], [1, 2, .17], [2, 3, .125], [3, 4, .105], [0, 5, .24], [0, 9, .26], [0, 13, .26], [0, 17, .24], [5, 9, .2], [9, 13, .2], [13, 17, .19], [5, 6, .13], [6, 7, .115], [7, 8, .1], [9, 10, .135], [10, 11, .12], [11, 12, .1], [13, 14, .13], [14, 15, .115], [15, 16, .098], [17, 18, .115], [18, 19, .1], [19, 20, .088]];

export class Relief {
  constructor(canvas) { this.canvas = canvas; this.c = canvas.getContext("2d"); this.waves = []; this.turn = null; this.lift = 0; }
  /** A mark that travels through the lines. kind is "ring", "left", "right" or "drop". */
  wave(kind, x, y, t) { this.waves.push({ kind, x, y, t }); if (this.waves.length > 6) this.waves.shift(); }
  draw(t, hands, { pointer, held, level, still, box = [0, 0, 1, 1] } = {}) {
    const { canvas, c } = this, ratio = Math.min(2, devicePixelRatio || 1), W = canvas.clientWidth, H = canvas.clientHeight;
    if (!W || !H) return;
    if (canvas.width !== Math.round(W * ratio) || canvas.height !== Math.round(H * ratio)) { canvas.width = Math.round(W * ratio); canvas.height = Math.round(H * ratio); }
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    c.fillStyle = "#000"; c.fillRect(0, 0, W, H);
    // Hands live in a box of the canvas, so words can sit beside them.
    const bx = box[0] * W, by = box[1] * H, bw = box[2] * W, bh = box[3] * H, scale = Math.min(bw / (4 / 3), bh), ox = bx + (bw - scale * 4 / 3) / 2, oy = by + (bh - scale) / 2;
    const toX = (x) => ox + x * scale, toY = (y) => oy + y * scale;
    this.lift += ((hands.length ? 1 : 0) - this.lift) * 0.12;
    if (hands.length) this.hands = hands;
    const parts = [];
    for (const h of this.hands ?? []) {
      const palm = Math.hypot(h[0][0] - h[9][0], h[0][1] - h[9][1]) * scale;
      for (const [a, b, r] of BONES) {
        const x1 = toX(h[a][0]), y1 = toY(h[a][1]), x2 = toX(h[b][0]), y2 = toY(h[b][1]), R = r * palm * 1.25;
        parts.push({ x1, y1, dx: x2 - x1, dy: y2 - y1, l: (x2 - x1) ** 2 + (y2 - y1) ** 2 || 1, R, top: Math.min(y1, y2) - R, end: Math.max(y1, y2) + R, left: Math.min(x1, x2) - R, right: Math.max(x1, x2) + R, tall: R * 1.05 });
      }
    }
    this.waves = this.waves.filter((w) => t - w.t < 1100);
    const gap = Math.max(5.5, H / 120), step = Math.max(3, W / 360), cols = Math.ceil(W / step) + 1, slow = still ? 0 : t / 5200;
    for (let y = gap; y < H + 60; y += gap) {
      const near = parts.filter((p) => p.top < y && p.end > y), hi = new Float32Array(cols);
      const path = new Path2D();
      for (let i = 0; i < cols; i++) {
        const x = i * step;
        let h = (Math.sin(x / 210 + slow + y / 95) + Math.sin(x / 83 - slow * 1.7 + y / 140)) * 2.6;
        let up = 0;
        for (const p of near) {
          if (x < p.left || x > p.right) continue;
          const k = Math.max(0, Math.min(1, ((x - p.x1) * p.dx + (y - p.y1) * p.dy) / p.l)), q = ((x - p.x1 - k * p.dx) ** 2 + (y - p.y1 - k * p.dy) ** 2) / (p.R * p.R);
          if (q < 1) up = Math.max(up, p.tall * (1 - q) ** 0.62);
        }
        up *= this.lift;
        for (const w of this.waves) {
          const a = (t - w.t) / 1100, fade = (1 - a) ** 2;
          if (w.kind === "left" || w.kind === "right") { const at = (w.kind === "left" ? 1 - a * 1.35 : a * 1.35) * W, u = (x - at) / (W * 0.07); h += 34 * fade * Math.exp(-u * u); }
          else { const u = (Math.hypot(x - toX(w.x), (y - toY(w.y)) * 1.15) - a * (w.kind === "drop" ? 520 : 240)) / 20; h += (w.kind === "drop" ? 26 : 13) * fade * Math.exp(-u * u); }
        }
        hi[i] = up; const yy = y - h - up;
        if (i) path.lineTo(x, yy); else path.moveTo(x, yy);
      }
      // Each line hides what is behind it.
      const fill = new Path2D(path); fill.lineTo(W + 9, y + 60); fill.lineTo(-9, y + 60); fill.closePath();
      c.fillStyle = "#000"; c.fill(fill);
      c.lineWidth = 1; c.strokeStyle = "#45494f"; c.stroke(path);
      if (near.length && this.lift > 0.02) {
        // Bright where the land is high.
        c.beginPath(); let on = false;
        for (let i = 0; i < cols; i++) {
          if (hi[i] > 1.5) { const x = i * step; let h = (Math.sin(x / 210 + slow + y / 95) + Math.sin(x / 83 - slow * 1.7 + y / 140)) * 2.6 + hi[i]; if (on) c.lineTo(x, y - h); else c.moveTo(x, y - h); on = true; } else on = false;
        }
        c.globalAlpha = this.lift; c.strokeStyle = "#fff"; c.lineWidth = 1.35; c.stroke(); c.globalAlpha = 1;
      }
    }
    if (pointer) {
      const x = pointer.x * W, y = pointer.y * H;
      c.beginPath(); c.arc(x, y, held ? 7 : 13, 0, 7); c.fillStyle = "#000"; c.fill(); c.lineWidth = 3; c.strokeStyle = "#fff"; c.stroke();
      if (held) { c.fillStyle = "#fff"; c.fill(); }
    }
    if (level != null && hands.length) {
      const h = hands[0], x = toX((h[9][0] + h[0][0]) / 2), y = toY((h[9][1] + h[0][1]) / 2), r = Math.hypot(h[0][0] - h[9][0], h[0][1] - h[9][1]) * scale * 1.75;
      const a = Math.PI * 0.75, full = Math.PI * 1.5;
      for (let i = 0; i <= 50; i++) { const on = i / 50 <= level, q = a + full * (i / 50), l = on ? 20 : 11; c.beginPath(); c.moveTo(x + Math.cos(q) * r, y + Math.sin(q) * r); c.lineTo(x + Math.cos(q) * (r + l), y + Math.sin(q) * (r + l)); c.lineWidth = on ? 3.5 : 2; c.strokeStyle = on ? "#fff" : "#70757d"; c.stroke(); }
    }
  }
}
