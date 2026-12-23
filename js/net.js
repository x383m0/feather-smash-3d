/* Online play between two pages. On claude.ai they meet in the artifact's `room`
 * (whoever has the page open right now); on any other site js/direct.js links them. The host runs the real match. Both sides keep re-sending their
 * latest full message, so a lost one never matters:
 *   guest -> host   the last inputs, numbered
 *   host -> guest   the whole match state, the number of the last input it used,
 *                   and the last few events (hits, points) for sound and effects
 * The guest plays ahead on its own copy and is corrected by every message. */
(function (root) {
  const { Sim } = root, KEEP = 26, LOG = 8, STALL = 1500;
  const round = v => typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : v, num = (v, d = 0) => Number.isFinite(v) ? v : d;
  const mark = s => s.rally + 1000 * (s.score[0] + s.score[1]); // names a hit the same way on both sides
  const pickCode = () => Array.from(crypto.getRandomValues(new Uint8Array(4)), n => 'BCDFGHJKLMNPQRSTVWXZ'[n % 20]).join('');

  // Everything received is untrusted: copy only known fields of the right type
  const shape = Sim.create();
  function clean(d, like) {
    if (Array.isArray(like)) return like.map((v, i) => clean(d && d[i], v));
    if (like && typeof like === 'object') { const o = {}; for (const k in like) if (k !== 'events') o[k] = clean(d && d[k], like[k]); return o; }
    return typeof like === 'number' ? num(d, like) : typeof like === 'boolean' ? !!d : like;
  }
  function cleanState(d) {
    const s = clean(d, shape); s.phase = Object.values(Sim.PHASE).includes(d && d.phase) ? d.phase : 'serve'; s.p[0].side = -1; s.p[1].side = 1; s.server = s.server ? 1 : 0; s.lastHit = clampInt(s.lastHit, -1, 1); s.winner = clampInt(s.winner, -1, 1); s.events = []; return s;
  }
  const clampInt = (v, a, b) => Math.max(a, Math.min(b, Math.round(num(v)))), oneOf = (v, L) => L.includes(v) ? v : '';
  const cleanEvent = e => ({ id: num(e.id), type: oneOf(e.type, ['hit', 'swing', 'jump', 'thud', 'dive', 'net', 'land', 'point', 'over']), i: clampInt(e.i, 0, 1), winner: clampInt(e.winner, 0, 1), shot: oneOf(e.shot, ['serve', 'clear', 'lift', 'drive', 'drop', 'net', 'smash']), miss: oneOf(e.miss, ['early', 'late']), reason: oneOf(e.reason, ['In', 'Out', 'Net']), air: !!e.air, dive: !!e.dive, x: num(e.x), y: num(e.y), z: num(e.z), vx: num(e.vx), vy: num(e.vy), vz: num(e.vz), sweet: num(e.sweet), timing: num(e.timing, 1), speed: num(e.speed), n: num(e.n) });

  const direct = !(root.claude && root.claude.use), roomReady = direct ? null : root.claude.use('room').catch(() => null);
  const getLobby = () => direct ? root.Direct.load().then(() => root.Direct, () => null) : roomReady;
  const WHY = { nobody: 'No match found with that code.', blocked: 'Found the match, but could not connect to it. Your friend needs to have the game open on screen. If they do, try another Wi-Fi or a phone hotspot.' };

  /* cb: status(text), ready(meta) when both players are here, ended(text) */
  async function open(role, code, me, cb) {
    const lobby = await getLobby(); if (!lobby) throw new Error('unavailable');
    const room = await lobby.join('fs3d-' + code.toLowerCase(), role), host = role === 'host', offs = [];
    let peer = null, closed = false, epoch = 0, meta = null, heard = 0, seq = 0, ack = 0, queue = [], lastIn = 0, log = [], evId = 0, seen = 0, pending = [], fresh = null, asked = 0, hostIn = 0, ticks = 0, own = new Set();
    const end = text => { if (closed) return; api.close(); cb.ended(text); };
    const say = o => { if (!closed) room.presence(o).catch(() => {}); };

    function read(q) { // newest message from the other player
      const d = q.presence; heard = performance.now();
      if (host) {
        if (d.again && d.again === epoch && asked !== epoch) { asked = epoch; cb.again(); return; } if (d.g !== epoch || !Array.isArray(d.i)) return; const top = num(d.q), L = d.i.slice(-KEEP);
        L.forEach((v, k) => { const n = top - L.length + 1 + k; if (n > seq) { queue.push([n, num(v) & 0x3fffff]); seq = n; } }); if (queue.length > 90) queue.splice(0, queue.length - 10);
      } else {
        if (!d.s || !d.m) return;
        if (d.g !== epoch) { epoch = num(d.g); meta = { arena: String(d.m.arena), points: clampInt(d.m.points, 1, 21), p1: clampInt(d.m.p1, 0, 5), p2: clampInt(d.m.p2, 0, 5) }; seq = 0; pending = []; own.clear(); fresh = null; seen = 0; cb.ready(meta, cleanState(d.s)); }
        fresh = { s: cleanState(d.s), a: num(d.a), h: num(d.h) & 0x3fffff, e: (Array.isArray(d.e) ? d.e : []).slice(-LOG).map(e => cleanEvent(e || {})) };
      }
    }
    const api = {
      host, me: host ? 0 : 1,
      close() { if (closed) return; closed = true; offs.forEach(f => f()); room.leave().catch(() => {}); },
      stalled: () => peer !== null && performance.now() - heard > STALL,
      // ---- host
      begin(m) { epoch++; meta = m; seq = ack = 0; queue = []; lastIn = 0; log = []; evId = 0; },
      take() { // the guest's next input; repeats the last one if it is late, catches up if it is behind
        if (queue.length > 5 && queue[0][1] === queue[1][1]) queue.shift(); const q = queue.shift(); if (q) { ack = q[0]; lastIn = q[1]; } return lastIn;
      },
      push(s, input) {
        for (const e of s.events) { const o = { id: ++evId, n: mark(s) }; for (const k in e) o[k] = round(e[k]); log.push(o); } if (log.length > LOG) log = log.slice(-LOG);
        if (++ticks % 2 && !s.events.length) return; const { events, ...rest } = s; say({ g: epoch, a: ack, h: input, m: meta, e: log, s: JSON.parse(JSON.stringify(rest, (k, v) => round(v))) });
      },
      // ---- guest: correct with the newest message, then replay what the host has not seen yet
      correct(s) {
        const f = fresh; if (!f) return null; fresh = null; hostIn = f.h; pending = pending.filter(q => q[0] > f.a); for (const q of pending) { Sim.step(f.s, [hostIn, q[1]]); } f.s.events = [];
        const ev = f.e.filter(e => e.id > seen && e.type); if (ev.length) seen = ev[ev.length - 1].id;
        return { s: f.s, events: ev.filter(e => e.type === 'hit' ? e.i === 0 || !own.delete(e.n) : e.type === 'swing' || e.type === 'jump' || e.type === 'thud' || e.type === 'dive' ? e.i === 0 : true) };
      },
      ahead(s, input) { // play one tick without waiting; returns the events that are ours to show now
        pending.push([++seq, input]); Sim.step(s, [hostIn, input]); if (seq % 2 === 0) say({ g: epoch, q: seq, i: pending.slice(-KEEP).map(q => q[1]) });
        const mine = s.events.filter(e => e.i === 1 && ['swing', 'jump', 'thud', 'dive', 'hit'].includes(e.type)); for (const e of mine) if (e.type === 'hit') own.add(mark(s)); return mine;
      },
      rematch() { say({ again: epoch }); }, // ask the host for another match after this one
      behind: () => pending.length > 90,
    };

    const others = c => c.peers.filter(p => !p.sameTab && p.kind === 'viewer');
    let checked = false;
    offs.push(room.onPeers(c => {
      if (closed) return; if (peer !== null) { if (c.left.some(p => p.peer === peer)) return end('Your opponent left the match.'); const q = c.updated.find(p => p.peer === peer) || c.joined.find(p => p.peer === peer); if (q) read(q); return; }
      const q = others(c).find(p => p.presence.r === (host ? 'guest' : 'host')); if (!q) return;
      if (host) { peer = q.peer; heard = performance.now(); say({ to: peer }); cb.ready(clampInt(q.presence.c, 0, 5)); }
      else if (q.presence.to) { checked = true; const self = c.peers.find(p => p.sameTab); if (self && q.presence.to !== self.peer) return end('That match already has two players.'); peer = q.peer; read(q); }
    }, e => end(WHY[e && e.code] || 'The connection was lost.')));
    if (closed) return api; say({ r: role, c: me });
    if (!host && !room.patient) setTimeout(() => { if (!closed && peer === null && !checked) end('No match found with that code.'); }, 9000);
    return api;
  }
  root.Net = { open, pickCode, direct, available: () => getLobby().then(r => !!r) };
})(window);
