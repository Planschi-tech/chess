/*
 * retro-chess -- Cloudflare Worker + Durable Object
 *
 * Ein Durable Object = eine Partie. Er ist die einzige Wahrheit:
 * er validiert jeden Zug mit chess.js, fuehrt die Uhren und verteilt
 * den Zustand an beide Spieler. Die Clients koennen also nicht schummeln
 * und nicht auseinanderlaufen.
 */

import { Chess } from 'chess.js';

// Ohne I, O, 0, 1 -- damit man den Code am Telefon vorlesen kann.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function makeCode(len = 5) {
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  let out = '';
  for (const b of bytes) out += ALPHABET[b % ALPHABET.length];
  return out;
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400',
};

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS },
  });

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') return new Response(null, { headers: CORS });

    // --- Neue Partie anlegen -------------------------------------------
    if (url.pathname === '/api/new' && request.method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const code = makeCode();
      const stub = env.GAME.get(env.GAME.idFromName(code));
      const res = await stub.fetch('https://do/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code,
          minutes: body.minutes,
          increment: body.increment,
          hostColor: body.hostColor,
        }),
      });
      const data = await res.json();
      return json(data, res.status);
    }

    // --- Kurzer Blick in den Raum, ohne WebSocket -----------------------
    if (url.pathname === '/api/info') {
      const code = (url.searchParams.get('room') || '').toUpperCase();
      if (!/^[A-Z2-9]{5}$/.test(code)) return json({ error: 'bad_room' }, 400);
      const stub = env.GAME.get(env.GAME.idFromName(code));
      const res = await stub.fetch('https://do/info');
      return json(await res.json(), res.status);
    }

    // --- WebSocket in den Raum ------------------------------------------
    if (url.pathname === '/api/ws') {
      const code = (url.searchParams.get('room') || '').toUpperCase();
      if (!/^[A-Z2-9]{5}$/.test(code)) return json({ error: 'bad_room' }, 400);
      const stub = env.GAME.get(env.GAME.idFromName(code));
      return stub.fetch(new Request('https://do/ws' + url.search, request));
    }

    if (url.pathname === '/' || url.pathname === '/health') {
      return json({ ok: true, service: 'retro-chess', time: Date.now() });
    }

    return json({ error: 'not_found' }, 404);
  },
};

// =====================================================================
//  Durable Object: eine Partie
// =====================================================================

const DEFAULT_MINUTES = 5;
const DEFAULT_INCREMENT = 3;
const ROOM_TTL_MS = 1000 * 60 * 60 * 24; // Raum lebt maximal einen Tag

export class GameRoom {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.game = null; // chess.js Instanz, lazy aus dem Storage rekonstruiert
  }

  // --- Zustand laden / speichern --------------------------------------

  async load() {
    if (this.state) return this.state;
    this.state = await this.ctx.storage.get('state');
    return this.state;
  }

  async save() {
    await this.ctx.storage.put('state', this.state);
  }

  chess() {
    if (!this.game || this.game.fen() !== this.state.fen) {
      this.game = new Chess(this.state.fen);
    }
    return this.game;
  }

  // --- HTTP-Einstieg ---------------------------------------------------

  async fetch(request) {
    const url = new URL(request.url);

    if (url.pathname === '/create') {
      const body = await request.json();
      const existing = await this.load();
      if (existing) return json({ error: 'exists' }, 409);

      const minutes = clamp(Number(body.minutes) || DEFAULT_MINUTES, 0, 180);
      const increment = clamp(Number(body.increment) ?? DEFAULT_INCREMENT, 0, 60);
      const hostColor = body.hostColor === 'b' ? 'b' : body.hostColor === 'random'
        ? (Math.random() < 0.5 ? 'w' : 'b')
        : 'w';

      this.state = {
        code: body.code,
        createdAt: Date.now(),
        fen: new Chess().fen(),
        moves: [],          // { san, from, to, ms } je Halbzug
        status: 'waiting',  // waiting | playing | over
        result: null,       // '1-0' | '0-1' | '1/2-1/2'
        reason: null,       // mate | resign | time | stalemate | ...
        hostColor,
        seats: { w: null, b: null },   // playerId je Farbe
        untimed: minutes === 0,
        clock: {
          initial: minutes * 60_000,   // fuer den Revanche-Reset
          w: minutes * 60_000,
          b: minutes * 60_000,
          inc: increment * 1000,
          turnStart: null,             // null = Uhr laeuft nicht
        },
        drawOfferBy: null,
        rematchBy: null,
      };
      await this.save();
      await this.ctx.storage.setAlarm(Date.now() + ROOM_TTL_MS);
      return json({ room: body.code, hostColor, minutes, increment });
    }

    if (url.pathname === '/info') {
      const s = await this.load();
      if (!s) return json({ error: 'no_room' }, 404);
      return json({
        room: s.code,
        status: s.status,
        seatsTaken: [s.seats.w, s.seats.b].filter(Boolean).length,
        minutes: Math.round((s.clock.initial || 0) / 60000),
      });
    }

    if (url.pathname === '/ws') {
      const s = await this.load();
      if (!s) return json({ error: 'no_room' }, 404);
      if (request.headers.get('Upgrade') !== 'websocket') {
        return json({ error: 'expected_websocket' }, 426);
      }
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      // Hibernation: der DO darf zwischen den Zuegen schlafen und kostet nichts.
      this.ctx.acceptWebSocket(server);
      return new Response(null, { status: 101, webSocket: client });
    }

    return json({ error: 'not_found' }, 404);
  }

  // --- WebSocket-Handler (Hibernation API) -----------------------------

  async webSocketMessage(ws, raw) {
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    const s = await this.load();
    if (!s) return this.send(ws, { t: 'error', error: 'no_room' });

    switch (msg.t) {
      case 'join':   return this.onJoin(ws, msg);
      case 'move':   return this.onMove(ws, msg);
      case 'resign': return this.onResign(ws);
      case 'draw':   return this.onDraw(ws, msg);
      case 'rematch':return this.onRematch(ws);
      case 'ping':   return this.send(ws, { t: 'pong', ts: msg.ts, now: Date.now() });
    }
  }

  async webSocketClose(ws) {
    await this.broadcastPresence();
  }

  async webSocketError(ws) {
    await this.broadcastPresence();
  }

  // --- Aktionen ---------------------------------------------------------

  async onJoin(ws, msg) {
    const s = this.state;
    const playerId = String(msg.playerId || '').slice(0, 64);
    if (!playerId) return this.send(ws, { t: 'error', error: 'bad_player' });

    // Kennen wir den Spieler schon? Dann bekommt er seinen Platz zurueck
    // (Reconnect nach Tab-Schliessen oder Funkloch).
    let color = null;
    if (s.seats.w === playerId) color = 'w';
    else if (s.seats.b === playerId) color = 'b';
    else if (!s.seats[s.hostColor]) color = s.hostColor;          // Host zuerst
    else if (!s.seats[other(s.hostColor)]) color = other(s.hostColor);

    if (!color) {
      this.send(ws, { t: 'full' });
      try { ws.close(4001, 'room full'); } catch {}
      return;
    }

    s.seats[color] = playerId;
    ws.serializeAttachment({ playerId, color });

    // Sobald beide sitzen, geht es los.
    if (s.status === 'waiting' && s.seats.w && s.seats.b) s.status = 'playing';
    await this.save();

    this.send(ws, { t: 'welcome', color, ...this.snapshot() });
    await this.broadcastPresence();
  }

  async onMove(ws, msg) {
    const s = this.state;
    const att = ws.deserializeAttachment() || {};
    if (s.status !== 'playing') return this.send(ws, { t: 'error', error: 'not_playing' });

    const game = this.chess();
    if (game.turn() !== att.color) {
      return this.send(ws, { t: 'reject', fen: s.fen, error: 'not_your_turn' });
    }

    let move;
    try {
      move = game.move({ from: msg.from, to: msg.to, promotion: msg.promotion || 'q' });
    } catch {
      move = null;
    }
    if (!move) return this.send(ws, { t: 'reject', fen: s.fen, error: 'illegal' });

    // Uhr: dem Ziehenden die verbrauchte Zeit abziehen, Inkrement gutschreiben.
    const now = Date.now();
    let spent = 0;
    if (!s.untimed) {
      if (s.clock.turnStart != null) {
        spent = now - s.clock.turnStart;
        s.clock[att.color] -= spent;
        if (s.clock[att.color] <= 0) {
          s.clock[att.color] = 0;
          return this.endGame(att.color === 'w' ? '0-1' : '1-0', 'time');
        }
      }
      s.clock[att.color] += s.clock.inc;
      s.clock.turnStart = now; // ab jetzt laeuft die Uhr des Gegners
    }

    s.fen = game.fen();
    s.moves.push({ san: move.san, from: move.from, to: move.to, ms: spent });
    s.drawOfferBy = null;

    // Partieende?
    if (game.isCheckmate()) {
      await this.save();
      return this.endGame(att.color === 'w' ? '1-0' : '0-1', 'mate');
    }
    if (game.isStalemate())            { await this.save(); return this.endGame('1/2-1/2', 'stalemate'); }
    if (game.isInsufficientMaterial()) { await this.save(); return this.endGame('1/2-1/2', 'material'); }
    if (game.isThreefoldRepetition())  { await this.save(); return this.endGame('1/2-1/2', 'repetition'); }
    if (game.isDraw())                 { await this.save(); return this.endGame('1/2-1/2', 'fifty'); }

    await this.save();
    await this.scheduleFlagAlarm();
    this.broadcast({ t: 'move', move: s.moves[s.moves.length - 1], ...this.snapshot() });
  }

  async onResign(ws) {
    const att = ws.deserializeAttachment() || {};
    if (!att.color || this.state.status !== 'playing') return;
    await this.endGame(att.color === 'w' ? '0-1' : '1-0', 'resign');
  }

  async onDraw(ws, msg) {
    const s = this.state;
    const att = ws.deserializeAttachment() || {};
    if (!att.color || s.status !== 'playing') return;

    if (msg.accept && s.drawOfferBy && s.drawOfferBy !== att.color) {
      return this.endGame('1/2-1/2', 'agreement');
    }
    if (msg.decline) {
      s.drawOfferBy = null;
      await this.save();
      return this.broadcast({ t: 'drawOffer', by: null });
    }
    s.drawOfferBy = att.color;
    await this.save();
    this.broadcast({ t: 'drawOffer', by: att.color });
  }

  async onRematch(ws) {
    const s = this.state;
    const att = ws.deserializeAttachment() || {};
    if (!att.color || s.status !== 'over') return;

    if (s.rematchBy && s.rematchBy !== att.color) {
      // Beide wollen: Farben tauschen, Uhren zuruecksetzen.
      const perSide = s.clock.initial ?? 5 * 60_000;
      const seatW = s.seats.w, seatB = s.seats.b;
      s.seats.w = seatB;
      s.seats.b = seatW;
      s.fen = new Chess().fen();
      s.moves = [];
      s.status = 'playing';
      s.result = null;
      s.reason = null;
      s.rematchBy = null;
      s.drawOfferBy = null;
      s.clock.w = perSide;
      s.clock.b = perSide;
      s.clock.turnStart = null;
      this.game = null;
      await this.save();

      // Die offenen Verbindungen haengen noch an der alten Farbe --
      // jeder bekommt seine neue Farbe personalisiert zugestellt.
      const snap = this.snapshot();
      for (const sock of this.ctx.getWebSockets()) {
        const a = sock.deserializeAttachment();
        if (!a) continue;
        const newColor = s.seats.w === a.playerId ? 'w' : s.seats.b === a.playerId ? 'b' : null;
        if (!newColor) continue;
        sock.serializeAttachment({ playerId: a.playerId, color: newColor });
        this.send(sock, { t: 'restart', color: newColor, ...snap });
      }
      return;
    }
    s.rematchBy = att.color;
    await this.save();
    this.broadcast({ t: 'rematchOffer', by: att.color });
  }

  // --- Uhr / Alarm ------------------------------------------------------

  async scheduleFlagAlarm() {
    const s = this.state;
    if (s.untimed || s.status !== 'playing' || s.clock.turnStart == null) return;
    const turn = this.chess().turn();
    const fires = s.clock.turnStart + s.clock[turn] + 500;
    await this.ctx.storage.setAlarm(fires);
  }

  async alarm() {
    const s = await this.load();
    if (!s) return;

    // Raum abgelaufen -> aufraeumen
    if (Date.now() - s.createdAt > ROOM_TTL_MS) {
      await this.ctx.storage.deleteAll();
      return;
    }
    if (s.status !== 'playing' || s.untimed || s.clock.turnStart == null) return;

    const turn = this.chess().turn();
    const left = s.clock[turn] - (Date.now() - s.clock.turnStart);
    if (left <= 0) {
      s.clock[turn] = 0;
      await this.endGame(turn === 'w' ? '0-1' : '1-0', 'time');
    } else {
      await this.ctx.storage.setAlarm(Date.now() + left + 500);
    }
  }

  async endGame(result, reason) {
    const s = this.state;
    s.status = 'over';
    s.result = result;
    s.reason = reason;
    s.clock.turnStart = null;
    await this.save();
    await this.ctx.storage.setAlarm(Date.now() + ROOM_TTL_MS);
    this.broadcast({ t: 'over', result, reason, ...this.snapshot() });
  }

  // --- Versand ----------------------------------------------------------

  snapshot() {
    const s = this.state;
    const game = this.chess();
    return {
      room: s.code,
      fen: s.fen,
      turn: game.turn(),
      moves: s.moves,
      status: s.status,
      result: s.result,
      reason: s.reason,
      check: game.inCheck(),
      untimed: s.untimed,
      clock: {
        w: s.clock.w, b: s.clock.b, inc: s.clock.inc,
        initial: s.clock.initial, turnStart: s.clock.turnStart,
      },
      drawOfferBy: s.drawOfferBy,
      now: Date.now(),
      present: this.presence(),
    };
  }

  presence() {
    const out = { w: false, b: false };
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment();
      if (a && a.color) out[a.color] = true;
    }
    return out;
  }

  async broadcastPresence() {
    if (!this.state) await this.load();
    if (!this.state) return;
    this.broadcast({ t: 'presence', present: this.presence(), status: this.state.status });
  }

  send(ws, obj) {
    try { ws.send(JSON.stringify(obj)); } catch {}
  }

  broadcast(obj) {
    const payload = JSON.stringify(obj);
    for (const ws of this.ctx.getWebSockets()) {
      try { ws.send(payload); } catch {}
    }
  }
}

// --- kleine Helfer -------------------------------------------------------

function other(c) { return c === 'w' ? 'b' : 'w'; }
function clamp(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }
