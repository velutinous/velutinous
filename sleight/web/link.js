// Talks to the Windows half. Keeps one request going at a time, so commands stay
// in order, and drops pointer moves that are already out of date.
export class Link {
  constructor(token) { this.token = token; this.queue = []; this.busy = false; this.on = false; this.lost = null; this.mouse = null; this.held = false; this.sent = 0; }
  async open() { if (!/^[0-9a-f]{48}$/.test(this.token)) return false; try { await this.post(""); this.on = true; } catch { this.on = false; } return this.on; }
  async post(body) {
    const r = await fetch("/do", { method: "POST", headers: { "X-Sleight": this.token }, body });
    if (!r.ok) throw new Error(`The Windows half refused a command (${r.status})`);
    return r.text();
  }
  send(line) {
    if (!this.on || !line) return;
    if (line === "down") this.held = true; if (line === "up") this.held = false;
    if (line.startsWith("move") && this.queue.at(-1)?.startsWith("move")) this.queue.pop();
    this.queue.push(line);
    if (this.queue.length > 60) this.queue.splice(0, this.queue.length - 60);
    this.flush();
  }
  /** Keep saying hello while a button is held, or the Windows half lets go. */
  beat(now) { if (this.on && this.held && !this.busy && now - this.sent > 200) { this.sent = now; this.queue.push(""); this.flush(); } }
  async flush() {
    if (this.busy) return;
    this.busy = true;
    try {
      while (this.queue.length && this.on) {
        const now = this.queue.splice(0, 24).join("\n"); this.sent = performance.now();
        const answer = await this.post(now);
        if (answer === "mouse") this.mouse?.();
      }
    } catch (e) { this.on = false; this.queue = []; this.lost?.(e); }
    this.busy = false;
  }
}
