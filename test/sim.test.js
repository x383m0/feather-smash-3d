// Run: node test/sim.test.js
const assert = require('assert');
const { Sim } = require('../js/sim.js'), { AI } = require('../js/ai.js');
const { HIT, SMASH } = Sim.IN, { C } = Sim;

// 1. Every aim point gives the promised shot, clears the net and lands where it was aimed
let n = 0;
for (const side of [-1, 1]) for (const [px, pz] of [[1.5, 0], [4.5, 2], [6.9, -2.5]]) for (const ax of [0.1, 0.3, 0.6, 0.8, 1]) for (const az of [0, 0.5, 1])
  for (const [kind, y] of [['over', 2.1], ['under', 0.8], ['smash', 2.3], ['smash', 1.15], ['lift', 0.45]]) {
    const b = { x: side * (px - 0.4), y, z: pz }, v = Sim.shot({ side, x: side * px, y: 0 }, b, kind, ax, az, false), t = Sim.trace({ ...b, ...v, x: b.x, z: b.z });
    const d = ax * 6.7, want = kind === 'smash' ? 'smash' : kind === 'lift' ? 'lift' : kind === 'under' ? (d < 2.7 ? 'net' : 'lift') : d < 2.7 ? 'drop' : d < 4.5 ? 'drive' : 'clear';
    assert.equal(v.shot, want); assert(t.net > C.NET, `${want} into net ${JSON.stringify({ px, pz, ax, az, y, t })}`);
    assert(!Sim.isOut(t) && t.x * side < 0, `${want} out ${JSON.stringify({ px, pz, ax, az, y, t })}`);
    if (kind !== 'smash') assert(Math.hypot(t.x - v.x, t.z - v.z) < 0.35, `${want} off target ${JSON.stringify({ v, t })}`); n++;
  }
console.log('aim ok', n);
// 2. Serves land in the diagonal box
for (const sc of [0, 1]) for (const ax of [0.1, 0.5, 1]) for (const az of [0, 0.5, 1]) { const s = Sim.create({ seed: 4 }); s.score[0] = sc; const z = -Sim.serveZ(s), b = { x: -2.38, y: 0.88, z: -z * 0.8 }, v = Sim.shot(s.p[0], b, 'under', ax, az, z), t = Sim.trace({ ...b, vx: v.vx, vy: v.vy, vz: v.vz }); assert(t.z * z > 0 && t.x > C.SERVICE && !Sim.isOut(t) && t.net > C.NET, JSON.stringify(t)); }
console.log('serves ok');
// 3. Whole matches between computer players
function play(a, b, seed, log) {
  const s = Sim.create({ seed }), A = AI.create(0, a), B = AI.create(1, b), st = { shots: {}, why: {}, r: [] };
  while (s.phase !== 'over' && s.tick < 200000) {
    const inp = [A(s), B(s)]; log && log.push(inp); Sim.step(s, inp);
    for (const e of s.events) { if (e.type === 'hit') { st.shots[e.shot] = (st.shots[e.shot] || 0) + 1; if (e.dive) st.shots.SAVES = (st.shots.SAVES || 0) + 1; } if (e.type === 'dive') st.shots.DIVES = (st.shots.DIVES || 0) + 1; if (e.type === 'hit' && e.shot === 'smash') { const k = e.miss || 'good'; st.why[k] = (st.why[k] || 0) + 1; } if (e.type === 'point') { st.why[e.reason] = (st.why[e.reason] || 0) + 1; st.r.push(s.rally); } }
    assert(Number.isFinite(s.b.x + s.b.y + s.b.z + s.p[0].x + s.p[1].z));
  }
  assert.equal(s.phase, 'over'); return { s, st };
}
for (const [a, b] of [['easy', 'easy'], ['medium', 'medium'], ['hard', 'hard'], ['hard', 'easy'], ['medium', 'easy'], ['hard', 'medium']]) {
  let w = 0, r = [], shots = {}, why = {}, t = 0;
  for (let k = 0; k < 10; k++) { const { s, st } = play(a, b, k + 1); w += s.winner === 0; t += s.tick; r.push(...st.r); for (const q in st.shots) shots[q] = (shots[q] || 0) + st.shots[q]; for (const q in st.why) why[q] = (why[q] || 0) + st.why[q]; }
  console.log(`${a} v ${b}: ${w}/10, rally ${(r.reduce((x, y) => x + y) / r.length).toFixed(1)} max ${Math.max(...r)}, ${(t / 36000).toFixed(1)} min`, JSON.stringify(shots), JSON.stringify(why));
}
// 3b. A dive saves a shuttle that a normal swing cannot reach, in every direction, and costs recovery time
for (const [dx, dz] of [[1, 0], [0, 1], [0, -1], [-1, 0], [0.7, 0.7]]) {
  const run = btn => { const s = Sim.create({ seed: 5 }), p = s.p[0]; s.phase = 'rally'; s.lastHit = 1; s.rally = 2; Object.assign(p, { x: -4.5, z: 0 }); s.b = { x: -4.5 + dx * 2.8, y: 1.7, z: dz * 2.8, vx: 0, vy: -2, vz: 0, dead: false }; let hit = null, stuck = 0; for (let t = 0; t < 90; t++) { Sim.step(s, [t === 0 ? Sim.pack(btn, 0.9, 0.5) : Sim.pack(0, 0.9, 0.5), 0]); hit = s.events.find(e => e.type === 'hit') || hit; if (p.dive) stuck++; } return { hit, stuck }; };
  assert.equal(run(HIT).hit, null); const d = run(Sim.IN.DIVE); assert(d.hit && d.hit.dive && d.hit.shot === 'lift', JSON.stringify([dx, dz, d])); assert(d.stuck > 50);
}
console.log('dives ok');
// 3c. A running jump stays short
{ const s = Sim.create({ seed: 1 }), p = s.p[0]; s.phase = 'rally'; s.lastHit = 0; Object.assign(p, { x: -7, z: 0 }); s.b = { x: 3, y: 9, z: 0, vx: 0, vy: 15, vz: 0, dead: false }; const F = Sim.IN.FORWARD; for (let t = 0; t < 20; t++) Sim.step(s, [F, 0]); const x0 = p.x; Sim.step(s, [F | Sim.IN.JUMP, 0]); while (p.y > 0) Sim.step(s, [F, 0]); const d = p.x - x0; assert(d > 1 && d < 2.2, 'jump ' + d); console.log('jump travels', d.toFixed(1), 'm'); }
// 3d. Smash timing: full speed only inside a window, slower the further outside it
{ const speed = at => { const s = Sim.create({ seed: 5 }), p = s.p[0]; s.phase = 'rally'; s.lastHit = 1; s.rally = 2; Object.assign(p, { x: -4, z: 0 }); s.b = { x: -3.8, y: 5.2, z: 0.1, vx: 0, vy: -4, vz: 0, k: 1, dead: false }; for (let t = 0; t < 60; t++) { Sim.step(s, [t >= at && t < at + 3 ? Sim.pack(SMASH, 0.8, 0.5) : Sim.pack(0, 0.8, 0.5), 0]); const e = s.events.find(e => e.type === 'hit'); if (e) return e; } return null; };
  const row = []; for (let t = 0; t < 34; t++) { const e = speed(t); if (e && e.shot === 'smash') row.push([t, Math.round(e.speed * 3.6), e.miss]); } const best = Math.max(...row.map(r => r[1])), good = row.filter(r => !r[2]);
  console.log('smash timing', row.map(r => r[1] + (r[2] ? r[2][0] : '*')).join(' '), '| window', Math.round(good.length / 60 * 1000), 'ms'); assert(good.length >= 5 && good.length <= 13 && row[0][1] < best * 0.65 && row[row.length - 1][1] < best * 0.65, JSON.stringify(row)); }
// 4. Replaying the same inputs, even through JSON, gives the same match
const log = [], { s } = play('medium', 'hard', 7, log); let r = Sim.create({ seed: 7 });
log.forEach((x, k) => { Sim.step(r, x); if (k % 500 === 0) r = JSON.parse(JSON.stringify(r)); });
assert.deepEqual(JSON.parse(JSON.stringify(r)), JSON.parse(JSON.stringify(s))); console.log('replay identical');
// 5. Clears stay flat: how high they climb and how long they fly
for (const ax of [0.75, 0.95]) { const b = { x: -5.6, y: 2.1, z: 0 }, v = Sim.shot({ side: -1, x: -6, y: 0 }, b, 'over', ax, 0.5, false), q = { ...b, vx: v.vx, vy: v.vy, vz: v.vz }; let top = 0, t = 0; while (q.y > 0) { Sim.fly(q, Sim.DT); top = Math.max(top, q.y); t++; } console.log('clear', ax, 'peak', top.toFixed(1) + ' m', (t / 60).toFixed(2) + ' s'); }
