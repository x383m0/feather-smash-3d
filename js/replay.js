/* Slow-motion replays of the best points. The last seconds of play are always on
 * tape; the rules (js/sim.js) decide which points deserve a replay and leave time
 * for it before the next serve. Every screen plays its own tape, so online play
 * needs nothing extra. Two shots: close beside the hitter, then low by the landing. */
(function (root) {
  const { Sim } = root, KEEP = 330, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), copy = o => JSON.parse(JSON.stringify(o));
  // Slow around the hit, quicker elsewhere, in game ticks per real tick
  const LEAD = 38, NEAR = 18, AFTER = 7, TAIL = 40, PRE = 0.8, SLOW = 0.3, FALL = 0.45, FLIGHT = 80;

  function create(view, sound) {
    let tape = [], run = null;
    const api = {
      get on() { return !!run; },
      record(s, events) { tape.push({ s: copy({ ...s, events: [] }), ev: events.map(e => ({ ...e })) }); if (tape.length > KEEP) tape.shift(); },
      clear() { tape = []; api.stop(); },
      start() {
        let end = tape.length - 1; while (end >= 0 && !tape[end].ev.some(e => e.type === 'point')) end--; let hit = end; while (hit >= 0 && !tape[hit].ev.some(e => e.type === 'hit')) hit--;
        if (hit < 0) return false; const h = tape[hit].ev.find(e => e.type === 'hit'), land = tape[end].ev.find(e => e.type === 'land') || tape[end].s.b, who = h.i, side = Math.sign(h.x) || 1;
        // Beside the hitter, on the side with the most open floor and a little toward the net, so nothing stands in between. Never past the net
        const z = h.z > 0 ? -1 : 1, eye = [side * clamp(Math.abs(h.x) - 2.3, 0.9, 7), 1.0, h.z + z * 3.7], away = Math.sign(land.x) || -side;
        const near = tape[end].s.p[away < 0 ? 0 : 1].z, open = Math.abs(land.z - near) > 0.15 ? Math.sign(land.z - near) : land.z > 0 ? -1 : 1; // film the landing from the side the other player is not on
        run = { tape: tape.slice(), from: Math.max(1, hit - LEAD), hit, end, stop: Math.min(tape.length - 1, end + TAIL), pos: Math.max(1, hit - LEAD), done: Math.max(1, hit - LEAD) - 1, cut: hit + AFTER, who, fall: Math.max(FALL, (end - hit - AFTER) / FLIGHT), look: null, one: eye, two: [clamp(land.x + away * 2.5, -9, 9), 0.62, clamp(land.z + open * 2.2, -5, 5)], land: [land.x, 0.25, land.z] };
        view.replay(true); return true;
      },
      stop() { if (run) { run = null; view.replay(false); } },
      frame(dt, t) { // draws one frame of the replay; false when it is over
        const r = run, tape = r.tape, n = r.pos, speed = n < r.hit - NEAR ? PRE : n < r.cut ? SLOW : n < r.end ? r.fall : FALL; r.pos = Math.min(r.stop, n + dt * 60 * speed); const i = Math.min(r.stop, Math.ceil(r.pos));
        for (let k = r.done + 1; k <= i; k++) for (const e of tape[k].ev) if (e.type !== 'point' && e.type !== 'over') { view.onEvent(e, tape[k].s); if (e.type === 'hit' || e.type === 'land') sound(e); } r.done = Math.max(r.done, i);
        const s = tape[i].s, q = tape[i - 1].s, close = r.pos < r.cut, p = s.p[r.who], want = close ? [p.x - Math.sign(p.x) * 0.25, 1.45 + p.y * 0.8, p.z] : view.shuttle.map((v, k) => r.land[k] * 0.25 + v * 0.75);
        if (!r.look || r.close !== close) { r.look = want; r.close = close; } else { const k = 1 - Math.exp(-dt * (close ? 5 : 4)); r.look = r.look.map((v, j) => v + (want[j] - v) * k); }
        view.draw(s, q, 1 - (i - r.pos), dt * speed, t, { cam: { eye: close ? r.one : r.two, look: r.look, fov: close ? 40 : 46 } });
        if (r.pos >= r.stop) { api.stop(); return false; } return true;
      },
    };
    return api;
  }
  root.Replay = { create };
})(window);
