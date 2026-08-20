// Zwei simulierte Spieler gegen den lokalen Worker: Narrenmatt + Uhr + Reconnect.
const BASE = process.env.BASE || 'http://127.0.0.1:8787';
const WS = BASE.replace(/^http/, 'ws');
const log = (...a) => console.log(...a);
let fails = 0;
const check = (cond, name) => { log((cond ? '  ok  ' : ' FAIL ') + name); if (!cond) fails++; };

const res = await fetch(BASE + '/api/new', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ minutes: 1, increment: 2, hostColor: 'w' }),
});
const room = await res.json();
check(!!room.room && room.room.length === 5, 'Raum angelegt: ' + JSON.stringify(room));

function connect(playerId) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${WS}/api/ws?room=${room.room}`);
    const inbox = []; const waiters = [];
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      const w = waiters.findIndex(x => x.pred(m));
      if (w >= 0) { const [x] = waiters.splice(w, 1); x.resolve(m); } else inbox.push(m);
    };
    ws.onerror = reject;
    ws.onopen = () => resolve({
      ws,
      send: (o) => ws.send(JSON.stringify(o)),
      drain: () => { inbox.length = 0; },
      wait: (pred, ms = 4000) => new Promise((rs, rj) => {
        const hit = inbox.findIndex(pred);
        if (hit >= 0) return rs(inbox.splice(hit, 1)[0]);
        const entry = { pred, resolve: rs };
        waiters.push(entry);
        setTimeout(() => rj(new Error('timeout auf ' + pred.toString())), ms);
      }),
    });
  });
}

const A = await connect('spieler-A');
const B = await connect('spieler-B');
A.send({ t: 'join', playerId: 'spieler-A' });
const wA = await A.wait(m => m.t === 'welcome');
B.send({ t: 'join', playerId: 'spieler-B' });
const wB = await B.wait(m => m.t === 'welcome');
check(wA.color === 'w' && wB.color === 'b', `Farben vergeben: A=${wA.color} B=${wB.color}`);
check(wB.status === 'playing', 'Partie startet sobald beide da sind');

// Dritter Verbinder muss abgewiesen werden
const C = await connect('spieler-C');
C.send({ t: 'join', playerId: 'spieler-C' });
check((await C.wait(m => m.t === 'full')).t === 'full', 'Dritter Spieler wird abgewiesen');

// Zug ausserhalb der Reihe
B.send({ t: 'move', from: 'e7', to: 'e5' });
check((await B.wait(m => m.t === 'reject')).error === 'not_your_turn', 'Zug ausserhalb der Reihe abgelehnt');

// Illegaler Zug
A.send({ t: 'move', from: 'e2', to: 'e5' });
check((await A.wait(m => m.t === 'reject')).error === 'illegal', 'Illegaler Zug abgelehnt');

// Narrenmatt: 1.f3 e5 2.g4 Dh4#
const line = [[A,'f2','f3'], [B,'e7','e5'], [A,'g2','g4'], [B,'d8','h4']];
for (const [who, from, to] of line) {
  who.send({ t: 'move', from, to });
  await who.wait(m => m.t === 'move' || m.t === 'over');
}
const over = await A.wait(m => m.t === 'over', 4000).catch(() => null)
          || await B.wait(m => m.t === 'over', 1000).catch(() => null);
check(over && over.result === '0-1' && over.reason === 'mate', 'Narrenmatt erkannt: ' + JSON.stringify(over && [over.result, over.reason]));

// Uhr muss Zeit abgezogen haben
const snap = over;
check(snap.clock.w < snap.clock.initial + snap.clock.inc * 3, 'Uhr laeuft: w=' + snap.clock.w);
check(snap.moves.length === 4, 'Vier Halbzuege protokolliert');

// Reconnect: A schliesst und kommt mit derselben playerId zurueck
A.ws.close();
await new Promise(r => setTimeout(r, 300));
const A2 = await connect('spieler-A');
A2.send({ t: 'join', playerId: 'spieler-A' });
const back = await A2.wait(m => m.t === 'welcome');
check(back.color === 'w' && back.moves.length === 4, 'Reconnect stellt Farbe und Partie wieder her');

// Revanche  (alte Nachrichten wegwerfen, sonst matcht der Test alte Zuege)
A2.drain(); B.drain();
A2.send({ t: 'rematch' }); await new Promise(r => setTimeout(r, 200));
B.send({ t: 'rematch' });
const rs = await B.wait(m => m.t === 'restart');
check(rs.moves.length === 0 && rs.status === 'playing', 'Revanche setzt das Brett zurueck');
const wB2 = rs; // Farben getauscht -> B ist jetzt weiss
check(rs.color === 'w', 'B bekommt nach Revanche Weiss (Farbtausch), rs.color=' + rs.color);
B.send({ t: 'move', from: 'e2', to: 'e4' });
const mv = await B.wait(m => m.t === 'move' || m.t === 'reject' || m.t === 'error', 3000).catch(e => ({ t: 'timeout' }));
check(mv.t === 'move' && mv.move.san === 'e4', 'Nach Revanche hat B Weiss -> ' + JSON.stringify(mv).slice(0, 160));

log(fails === 0 ? '\nALLE TESTS BESTANDEN' : `\n${fails} TEST(S) FEHLGESCHLAGEN`);
process.exit(fails === 0 ? 0 : 1);
