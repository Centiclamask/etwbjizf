// WebSocket client with server clock sync (ping/pong, min-RTT filtered offset).

import type { C2S, S2C } from '../shared/protocol';

export class Net {
  ws: WebSocket | null = null;
  offset = 0;
  rtt = 0;
  private bestRtt = Infinity;
  private handlers: ((m: S2C) => void)[] = [];
  private pingTimer = 0;
  onClose?: (code: number, reason: string) => void;

  on(fn: (m: S2C) => void): void {
    this.handlers.push(fn);
  }

  connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      const url = `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/ws`;
      const ws = new WebSocket(url);
      this.ws = ws;
      let opened = false;
      ws.onopen = () => {
        opened = true;
        this.pingTimer = window.setInterval(() => this.send({ t: 'ping', c: Date.now() }), 2000);
        this.send({ t: 'ping', c: Date.now() });
        resolve();
      };
      ws.onerror = () => {
        if (!opened) reject(new Error('Не удалось подключиться к серверу'));
      };
      ws.onclose = (e) => {
        clearInterval(this.pingTimer);
        if (opened) this.onClose?.(e.code, e.reason);
      };
      ws.onmessage = (e) => {
        let m: S2C;
        try {
          m = JSON.parse(e.data);
        } catch {
          return;
        }
        if (m.t === 'pong') {
          const now = Date.now();
          const rtt = now - m.c;
          this.rtt = this.rtt ? this.rtt * 0.8 + rtt * 0.2 : rtt;
          const off = m.now + rtt / 2 - now;
          if (rtt <= this.bestRtt * 1.25 || this.bestRtt === Infinity) {
            this.bestRtt = Math.min(this.bestRtt, rtt);
            this.offset = this.offset === 0 ? off : this.offset * 0.7 + off * 0.3;
          }
          return;
        }
        if (m.t === 'welcome') this.offset = m.now - Date.now();
        for (const h of this.handlers) h(m);
      };
    });
  }

  send(m: C2S): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }

  /** Estimated server clock (ms). */
  now(): number {
    return Date.now() + this.offset;
  }

  close(): void {
    this.ws?.close();
    this.ws = null;
  }
}
