// HTTP (client via Vite middleware in dev / static dist in prod) + WebSocket game server on a single port.

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { PROTOCOL_VERSION, ROOM_CODE_ALPHABET, TICK_HZ } from '../shared/constants';
import type { C2S } from '../shared/protocol';
import { Room } from './room';
import type { SPlayer } from './types';

const PROD = process.env.NODE_ENV === 'production';
const PORT = Number(process.env.PORT) || (PROD ? 3000 : 5173);
const HOST = process.env.HOST || '0.0.0.0';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const rooms = new Map<string, Room>();

function makeCode(): string {
  for (;;) {
    let c = '';
    for (let i = 0; i < 4; i++) c += ROOM_CODE_ALPHABET[Math.floor(Math.random() * ROOM_CODE_ALPHABET.length)];
    if (!rooms.has(c)) return c;
  }
}
const normCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);

function api(req: http.IncomingMessage, res: http.ServerResponse): void {
  const url = new URL(req.url || '/', 'http://x');
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  if (url.pathname === '/api/health') {
    let players = 0;
    for (const r of rooms.values()) players += r.humans().length;
    res.end(JSON.stringify({ ok: true, rooms: rooms.size, players, uptime: process.uptime() }));
    return;
  }
  if (url.pathname === '/api/room') {
    const r = rooms.get(normCode(url.searchParams.get('code') || ''));
    res.end(JSON.stringify(r ? { exists: true, players: r.players.size, humans: r.humans().length, phase: r.show.phase } : { exists: false }));
    return;
  }
  res.statusCode = 404;
  res.end('{"error":"not found"}');
}

const server = http.createServer();

if (!PROD) {
  const { createServer } = await import('vite');
  const vite = await createServer({ root: ROOT, server: { middlewareMode: true, hmr: { server } }, appType: 'spa' });
  server.on('request', (req, res) => {
    if (req.url?.startsWith('/api/')) return api(req, res);
    vite.middlewares(req, res);
  });
} else {
  const dist = path.join(ROOT, 'dist/client');
  if (!fs.existsSync(path.join(dist, 'index.html'))) {
    console.error('dist/client not found — run `npm run build` first');
    process.exit(1);
  }
  const sirv = (await import('sirv')).default;
  const serve = sirv(dist, { single: true, etag: true, maxAge: 600 });
  server.on('request', (req, res) => {
    if (req.url?.startsWith('/api/')) return api(req, res);
    serve(req, res);
  });
}

const wss = new WebSocketServer({ noServer: true, maxPayload: 32 * 1024, perMessageDeflate: false });
server.on('upgrade', (req, socket, head) => {
  if (req.url && req.url.startsWith('/ws')) wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
});

wss.on('connection', (ws) => {
  let room: Room | null = null;
  let player: SPlayer | null = null;
  let alive = true;
  ws.on('pong', () => (alive = true));
  const hb = setInterval(() => {
    if (!alive) return ws.terminate();
    alive = false;
    ws.ping();
  }, 15000);
  ws.on('message', (data) => {
    let msg: C2S;
    try {
      msg = JSON.parse(String(data));
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object' || typeof (msg as { t?: unknown }).t !== 'string') return;
    if (!player) {
      if (msg.t !== 'hello') return;
      if (msg.v !== PROTOCOL_VERSION) {
        ws.send(JSON.stringify({ t: 'err', m: 'Версия игры обновилась — перезагрузите страницу' }));
        return;
      }
      const code = msg.room ? normCode(msg.room) || makeCode() : makeCode();
      room = rooms.get(code) || null;
      if (!room) {
        room = new Room(code);
        rooms.set(code, room);
        console.log(`[room ${code}] created`);
      }
      player = room.join(ws, String(msg.name || ''), msg.look, Number(msg.level) || 1);
      console.log(`[room ${code}] + ${player.name} (${room.humans().length} humans)`);
      return;
    }
    try {
      room!.onMessage(player, msg);
    } catch (e) {
      console.error('message error', e);
    }
  });
  ws.on('close', () => {
    clearInterval(hb);
    if (room && player) {
      room.removePlayer(player.id);
      console.log(`[room ${room.code}] - ${player.name}`);
    }
  });
  ws.on('error', () => {});
});

setInterval(() => {
  const now = Date.now();
  for (const [code, r] of rooms) {
    try {
      r.tick();
    } catch (e) {
      console.error(`[room ${code}] tick error`, e);
    }
    if (r.emptySince && now - r.emptySince > 90_000) {
      rooms.delete(code);
      console.log(`[room ${code}] closed (empty)`);
    }
  }
}, 1000 / TICK_HZ);

server.listen(PORT, HOST, () => {
  console.log(`КОСМОБАЛАГАН ${PROD ? 'prod' : 'dev'} server → http://localhost:${PORT}`);
});
