/* Game simulation in 3D: rules, players, shuttle. No drawing, no DOM, no clock.
 *
 * Everything needed to resume a match lives in the plain-JSON `state`, and the
 * only way to advance it is step(state, [inputP0, inputP1]) at a fixed 60 Hz.
 * An input is one integer: button bits plus the point on the opponent's floor
 * the player aims at, built with pack(). A mouse, a keyboard, the AI, a touch
 * pad or a network peer can all drive a player in the same way.
 *
 * Units: metres and seconds. x runs along the court (net at 0), y is up, z runs
 * across it. Player 0 lives at x < 0, player 1 at x > 0. Directions in an input
 * are from the player's own point of view: FORWARD is toward the net.
 */
(function (root) {
  const DT = 1 / 60;
  const IN = { LEFT: 1, RIGHT: 2, JUMP: 4, HIT: 8, SMASH: 16, FORWARD: 32, BACK: 64, DIVE: 128 }, BUTTONS = 24, CHEST = 1.25, WAIST = 0.98;
  const C = {
    HALF: 7.6, WIDE: 2.95, OUTER: 3.45, LONG: 6.75, NET: 1.2, SERVICE: 2.25, MARK: 0.085, LINE: 0.05, FLOOR: 0.04, ENDWALL: 8.7, SIDEWALL: 4.4, // singles lines, doubles side line, long service line. MARK: radius of the landing dot, LINE: width of a painted line, FLOOR: shuttle height when it lands
    G: 9.8, DRAG: 0.12, PACE: 1.15, FAST: 1.28, DRIVE: 95 / 3.6, // PACE: shuttle flight speed; arcs keep their shape. FAST: extra for clears and lifts. DRIVE: top speed of a drive, m/s
    RUN: 7.9, ACCEL: 66, AIR_ACCEL: 14, JUMP: 4.9, AIR_RUN: 2.6, // AIR_RUN: top sideways speed while jumping
    PGRAV: 13.5,
    DIVE: 58, DIVE_SPEED: 10.5, // a dive lasts this many ticks, getting up included
    WINDUP: 4, ACTIVE: 14, SWING: 25, REACH: 1.32,
  };
  const PHASE = { SERVE: 'serve', RALLY: 'rally', POINT: 'point', OVER: 'over' };

  function rand(s) { // mulberry32, seeded inside the state
    s.seed = (s.seed + 0x6D2B79F5) | 0;
    let t = Math.imul(s.seed ^ (s.seed >>> 15), 1 | s.seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), q7 = v => Math.round(clamp(v, 0, 1) * 127);
  // depth: 0 = the net, 1 = far baseline. across: 0 = the player's left sideline, 1 = right.
  const pack = (buttons, depth = 0.85, across = 0.5) => buttons | q7(depth) << 8 | q7(across) << 15;

  const newPlayer = side => ({
    side, x: side * 3, y: 0, z: 0, vx: 0, vy: 0, vz: 0, swing: 0, kind: 0, buf: 0, want: 0, spare: false, hit: false, low: false, prev: 0, run: 0, skip: false, dive: 0, dx: 0, dz: 0, ax: 0.85, az: 0.5,
  });

  function create(opts = {}) {
    const s = {
      tick: 0, seed: (opts.seed ?? 1) | 0, target: opts.target ?? 11,
      phase: PHASE.SERVE, timer: 0, server: 0, winner: -1, score: [0, 0],
      rally: 0, bestRally: 0, lastHit: -1, reason: '',
      show: false, fine: 0, saves: 0, since: 9, // show: this point gets a replay. fine: how good the last smash was. saves: dive saves this rally. since: points since the last replay
      p: [newPlayer(-1), newPlayer(1)],
      b: { x: 0, y: 1, z: 0, vx: 0, vy: 0, vz: 0, k: 1, dead: false },
      events: [],
    };
    startServe(s);
    return s;
  }

  // z sign of the box the server stands in: right-hand box on an even score
  const serveZ = s => -s.p[s.server].side * (s.score[s.server] % 2 ? -1 : 1);

  function startServe(s) {
    s.phase = PHASE.SERVE; s.timer = 0; s.rally = 0; s.lastHit = -1; s.reason = ''; s.show = false; s.fine = s.saves = 0;
    s.p.forEach((p, i) => {
      Object.assign(p, newPlayer(p.side), { prev: p.prev });
      p.x = p.side * (i === s.server ? 2.9 : 4.3); p.z = serveZ(s) * (i === s.server ? 0.8 : -1.25); // receiver stands diagonally opposite
    });
    s.b.dead = false; holdShuttle(s);
  }
  function holdShuttle(s) {
    const p = s.p[s.server];
    Object.assign(s.b, { x: p.x - p.side * 0.52, y: 0.88, z: p.z + p.side * 0.12, vx: 0, vy: 0, vz: 0, k: 1 });
  }

  // One integration step of a free-flying shuttle (shared by play, aiming and AI)
  function fly(b, dt) {
    dt *= C.PACE * (b.k || 1);
    const k = C.DRAG * Math.hypot(b.vx, b.vy, b.vz) * dt;
    b.vx -= k * b.vx; b.vz -= k * b.vz; b.vy -= C.G * dt + k * b.vy;
    b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
  }

  // A tick can end below the floor: go back to where the shuttle met it, having come from px, py, pz
  function touchDown(b, px, py, pz) { const k = py > C.FLOOR ? (py - C.FLOOR) / (py - b.y) : 1; b.x = px + (b.x - px) * k; b.z = pz + (b.z - pz) * k; b.y = C.FLOOR; }

  // Full flight to the floor: landing point and height at the net
  function trace(b0) {
    const b = { ...b0 }; let net = null, t = 0;
    for (; t < 360 && b.y > C.FLOOR; t++) {
      const px = b.x, py = b.y, pz = b.z; fly(b, DT);
      if (net === null && px * b.x <= 0 && px !== b.x) net = py + (b.y - py) * (px / (px - b.x));
      if (b.y <= C.FLOOR) touchDown(b, px, py, pz);
    }
    return { x: b.x, z: b.z, net, t };
  }

  // A flight stays in one vertical plane, so aiming only needs distance and height.
  // rn is how far along that plane the net stands.
  function reachOf(y, vr, vy, rn) {
    let r = 0, net = null;
    for (let i = 0; i < 360 && y > 0; i++) {
      const dt = DT * C.PACE, k = C.DRAG * Math.hypot(vr, vy) * dt, pr = r, py = y;
      vr -= k * vr; vy -= C.G * dt + k * vy; r += vr * dt; y += vy * dt;
      if (net === null && r >= rn && r !== pr) net = py + (y - py) * ((rn - pr) / (r - pr));
    }
    return { r, net };
  }

  // Lowest launch angle (from `from` upward) that clears the net and lands at distance R
  function aim(y, R, rn, from, clear, max = 99) { // max: launch speed not to go over
    let best = null;
    for (let a = from; a < 1.45; a += 0.025) {
      const ca = Math.cos(a), sa = Math.sin(a); let lo = 1, hi = 60;
      for (let i = 0; i < 14; i++) { const v = (lo + hi) / 2; if (reachOf(y, ca * v, sa * v, rn).r < R) lo = v; else hi = v; }
      const v = (lo + hi) / 2, t = reachOf(y, ca * v, sa * v, rn); best = { vr: ca * v, vy: sa * v };
      if (t.net !== null && t.net > C.NET + clear && v <= max) break;
    }
    return best;
  }

  // Steepest angle that clears the net and reaches the target. A low shuttle
  // cannot be hit down that hard without going out, so then the speed drops.
  function aimSmash(y, R, rn, speed, limit) {
    for (let v = speed; v > 12; v *= 0.85) for (let a = -0.95; a < 0.4; a += 0.015) {
      const vr = Math.cos(a) * v, vy = Math.sin(a) * v, t = reachOf(y, vr, vy, rn);
      if (t.net === null || t.net < C.NET + 0.07 || t.r < R - 0.05) continue;
      if (t.r <= limit) return { vr, vy };
      break;
    }
    return aim(y, R, rn, 0.32, 0.1); // too slow or too low to go down: it loops over
  }

  // How fast a shot flies its path. Drives are slowed rather than lifted, so they stay flat
  const paceOf = v => v.shot === 'clear' || v.shot === 'lift' ? C.FAST : v.shot === 'drive' ? Math.min(0.85, C.DRIVE / (Math.hypot(v.vx, v.vy, v.vz) * C.PACE)) : 1;

  const isLow = (p, h) => h < (p.kind === IN.SMASH ? WAIST : CHEST); // h: shuttle height above the feet
  const strokeFor = (p, by) => isLow(p, by - p.y) ? (p.kind === IN.SMASH ? 'lift' : 'under') : p.kind === IN.SMASH ? 'smash' : 'over';

  /* Turn a stroke ('over', 'under', 'smash', 'lift') and an aim point into a launch
   * velocity. Aiming near the net plays it soft, mid-court flat, deep plays it high.
   * serve: false, or the z sign of the box the serve must land in. */
  function shot(p, b, kind, ax, az, serve, w1 = 0, w2 = 0, sweet = 1, timing = 1) {
    const dir = -p.side, U = C.HALF / 6.7, d = ax * 6.7; let tz = (az * 2 - 1) * C.WIDE * dir;
    tz = serve ? serve * clamp(tz * serve, 0.4, C.WIDE - 0.3) : clamp(tz, 0.21 - C.WIDE, C.WIDE - 0.21);
    const go = (name, depth, how) => {
      const x = dir * clamp(depth * U + w1, 0.45, name === 'clear' || name === 'lift' ? C.HALF - 0.05 : 99), z = tz + w2, dx = x - b.x, dz = z - b.z, R = Math.hypot(dx, dz), v = how(R, R * Math.abs(b.x) / Math.abs(dx), Math.min(R * (C.HALF - 0.2 + Math.abs(b.x)) / Math.abs(dx), Math.abs(dz) < 0.05 ? 99 : R * Math.max(1, (C.WIDE - 0.08 - Math.sign(dz) * b.z) / Math.abs(dz)))); // how far it may fly before a line
      return { shot: name, x, z, vx: dx / R * v.vr, vz: dz / R * v.vr, vy: v.vy };
    };
    const arc = (from, clear, max) => (R, rn) => aim(b.y, R, rn, from, clear, max);
    if (serve) return d < 3.6 ? go('serve', clamp(d, 2.2, 3.2), arc(0.35, 0.12)) : go('serve', clamp(d, 4.4, 6.35), arc(0.95, 0.15));
    if (kind === 'smash') { // the further back it is hit, the flatter it flies and the deeper it must land
      const air = p.y > 0.12, short = 2.4 + clamp((Math.abs(b.x) - 2.5) / 4.6, 0, 1) * 1.05; return { ...go('smash', clamp(d, short, 6.2), (R, rn, lim) => aimSmash(b.y, R, rn, ((air ? 35 : 28) + sweet * 10) * (0.4 + 0.6 * timing), lim)), air }; }
    if (kind === 'under' || kind === 'lift') {
      if (kind === 'under' && d < 2.7) return go('net', clamp(d, 0.6, 2.4), arc(0.4, 0.08));
      const t = 4.7 + clamp((Math.max(d, kind === 'lift' ? 5 : 0) - 2.7) / 3.8, 0, 1) * 1.85; return go('lift', t, arc(0.5 + (t - 4.7) * 0.18, 0.15));
    }
    if (d < 2.7) return go('drop', clamp(d, 1.35, 2.7), arc(-0.3, 0.06, 80 / 3.6 / C.PACE * clamp(Math.abs(b.x) / 6.5, 0.6, 1))); // never over 80 km/h, less from closer in
    if (d < 4.5) return go('drive', d, arc(-0.2, 0.06, 200 / 3.6 / C.PACE));
    { const t = 5.4 + clamp((d - 4.5) / 2, 0, 1) * 1.15; return go('clear', t, arc(0.24 + (t - 5.4) * 0.14, 0.3)); }
  }

  /* How well a smash is timed, 0..1. Early: the racket is already through and has to wait
   * for the shuttle. Late: the shuttle has dropped below full stretch. */
  function smashTiming(p, b) {
    const early = clamp((p.swing - windup(p) - 2) / 6, 0, 1), late = clamp((1.7 - (b.y - p.y)) / 0.85, 0, 1);
    return { q: 1 - Math.max(early, late), miss: Math.max(early, late) < 0.12 ? '' : early > late ? 'early' : 'late' };
  }

  function strike(s, i, serve) {
    const p = s.p[i], b = s.b, dir = -p.side, stroke = p.dive ? 'under' : strokeFor(p, b.y); p.low = serve || stroke === 'under' || stroke === 'lift';
    const sweet = serve ? 1 : p.dive ? 0.55 : Math.max(0, 1 - Math.hypot(b.x - (p.x + dir * (p.low ? 0.6 : 0.4)), b.y - (p.y + (p.low ? 0.8 : 1.9)), b.z - p.z) / 1.4);
    const w = serve ? 0.15 : 0.15 + (1 - sweet) * 1.3 + clamp((Math.hypot(b.vx, b.vy, b.vz) - 11) * 0.05, 0, 0.7);
    const tm = stroke === 'smash' ? smashTiming(p, b) : { q: 1, miss: '' };
    const v = shot(p, b, stroke, p.ax, p.az, serve && -serveZ(s), (rand(s) - 0.5) * w, (rand(s) - 0.5) * w * 0.6, sweet, tm.q);
    b.vx = v.vx; b.vy = v.vy; b.vz = v.vz; b.k = paceOf(v);
    s.fine = v.shot === 'smash' ? tm.q * (v.air ? 1 : 0.85) : 0; if (p.dive) s.saves++;
    s.lastHit = i; s.rally++; s.bestRally = Math.max(s.bestRally, s.rally);
    s.events.push({ type: 'hit', i, shot: v.shot, air: !!v.air, dive: p.dive > 0, timing: tm.q, miss: tm.miss, x: b.x, y: b.y, z: b.z, sweet, speed: Math.hypot(b.vx, b.vy, b.vz) * C.PACE * b.k });
  }

  const windup = p => p.kind === IN.SMASH ? C.WINDUP + 2 : C.WINDUP; // a smash takes a bigger backswing

  // How far outside this player's reach the shuttle is (0 or less = can be hit)
  function gap(p, x, y, z, b) {
    const h = b.y - y, low = isLow(p, h);
    const cy = y + (low ? clamp(h, 0.45, 0.95) : clamp(h, 1.15, 1.5));
    return Math.hypot(b.x - (x - p.side * (low ? 0.5 : 0.35)), b.y - cy, b.z - z) - C.REACH;
  }

  // Where and when the current swing will connect. `near` is the closest pass if it will not.
  function predict(s, i) {
    const p = s.p[i], b = { ...s.b }; let y = p.y, vy = p.vy, near = null;
    if (s.phase === PHASE.SERVE) return { t: Math.max(0, C.WINDUP + 1 - p.swing), x: b.x, y: b.y, z: b.z, gap: 0 };
    for (let t = 1; p.swing + t <= C.WINDUP + C.ACTIVE && b.y > 0; t++) {
      fly(b, DT); if (y > 0 || vy) { vy -= C.PGRAV * DT; y = Math.max(0, y + vy * DT); if (!y) vy = 0; }
      if (p.swing + t <= windup(p) || b.x * p.side <= 0) continue;
      const g = gap(p, p.x + p.vx * DT * t * 0.8, y, p.z + p.vz * DT * t * 0.8, b), c = { t, x: b.x, y: b.y, z: b.z, gap: g };
      if (g <= 0) return c; if (!near || g < near.gap) near = c;
    }
    return near;
  }

  // Reach while stretched out in a dive: a full body length ahead, close to the floor
  const diveGap = (p, b) => b.y > 1.7 ? 9 : Math.hypot(b.x - (p.x + p.dx * 0.95), (b.y - p.y - 0.5) * 0.9, b.z - (p.z + p.dz * 0.95)) - 1.0;

  /* Throw the body toward the shuttle. Finds the easiest point of its flight to get
   * to; if there is none, or the player clearly steers elsewhere, goes that way. */
  function startDive(s, i, wx, wz) {
    const p = s.p[i], b = { ...s.b }, held = Math.hypot(wx, wz); let best = null;
    if (s.phase === PHASE.RALLY && s.lastHit !== i) for (let t = 1; t <= 24 && b.y > 0.1; t++) {
      fly(b, DT); if (t < 4 || b.x * p.side < 0.2 || b.y > 1.5) continue;
      const x = b.x - p.x, z = b.z - p.z, d = Math.hypot(x, z) || 1, v = Math.max(0, d - 1) / (t * DT); if (held && (x * wx + z * wz) / d / held < -0.3) continue;
      if (!best || v < best.v) best = { v, x: x / d, z: z / d };
    }
    const dir = best || (held ? { x: wx / held, z: wz / held, v: 8.5 } : { x: -p.side, z: 0, v: 8 }), v = clamp(dir.v * 1.05, 5.5, C.DIVE_SPEED);
    Object.assign(p, { dive: 1, dx: dir.x, dz: dir.z, vx: dir.x * v, vz: dir.z * v, vy: 2.2, y: 0.001, swing: 0, hit: false, kind: IN.HIT, low: true });
    s.events.push({ type: 'dive', i, x: p.x, z: p.z });
  }

  function movePlayer(s, i, input) {
    const p = s.p[i], dir = -p.side, pressed = input & ~p.prev & 255, serving = s.phase === PHASE.SERVE && s.server === i;
    const canMove = s.phase === PHASE.RALLY || (s.phase === PHASE.SERVE && !serving), on = b => input & b ? 1 : 0;
    let wx = canMove ? (on(IN.FORWARD) - on(IN.BACK)) * dir : 0, wz = canMove ? (on(IN.RIGHT) - on(IN.LEFT)) * dir : 0;
    const l = Math.hypot(wx, wz) || 1, sp = (p.y > 0 ? C.AIR_RUN : C.RUN * (p.swing ? 0.6 : 1)) / l; wx *= sp; wz *= sp;
    if (p.dive && ++p.dive > C.DIVE) p.dive = 0;
    if (pressed & IN.DIVE && canMove && s.phase === PHASE.RALLY && !p.dive && p.y === 0 && (!p.swing || p.hit)) startDive(s, i, wx, wz);
    if (p.dive) wx = wz = 0;
    const a = (p.dive ? (p.y > 0 ? 0 : 30) : p.y > 0 ? C.AIR_ACCEL : C.ACCEL) * DT, ex = wx - p.vx, ez = wz - p.vz, e = Math.hypot(ex, ez), k = e > a ? a / e : 1;
    p.vx += ex * k; p.vz += ez * k;
    if (canMove && (pressed & IN.JUMP) && p.y === 0 && !p.dive) { const v = Math.hypot(p.vx, p.vz), k = v > C.AIR_RUN ? C.AIR_RUN / v : 1; p.vx *= k; p.vz *= k; p.vy = C.JUMP; s.events.push({ type: 'jump', i, x: p.x, z: p.z }); }
    p.x += p.vx * DT; p.z += p.vz * DT;
    if (p.vy || p.y > 0) {
      p.vy -= C.PGRAV * DT; p.y += p.vy * DT;
      if (p.y <= 0) { p.y = 0; p.vy = 0; s.events.push({ type: 'thud', i, x: p.x, z: p.z, dive: p.dive > 0 }); }
    }
    const d = p.x * p.side, dd = clamp(d, p.dive && p.dx * p.side < 0 ? Math.min(1.35, Math.max(0.45, (p.x - p.vx * DT) * p.side)) : 0.45, C.ENDWALL); if (d !== dd) { p.x = dd * p.side; p.vx = 0; }
    if (Math.abs(p.z) > C.SIDEWALL) { p.z = Math.sign(p.z) * C.SIDEWALL; p.vz = 0; }
    if (p.y === 0 && !p.dive) p.run += Math.hypot(p.vx, p.vz) * DT;

    if (p.swing && ++p.swing > C.SWING) p.swing = 0;
    p.ax = (input >> 8 & 127) / 127; p.az = (input >> 15 & 127) / 127;
    // A press is remembered for a moment, so one made just before the racket is free still counts.
    // The racket is free again once the last swing has done its job, or if that swing was a spare
    // one made while the shuttle was on its way to the opponent.
    if (pressed & BUTTONS) { p.buf = 11; p.want = pressed & IN.SMASH || IN.HIT; } else if (p.buf) p.buf--;
    const free = !p.swing || (p.hit ? p.swing > 13 : p.swing > windup(p) + C.ACTIVE) || (p.spare && s.lastHit !== i);
    if (p.buf && free && !p.dive && (s.phase === PHASE.RALLY || (serving && s.timer > 20))) {
      p.swing = 1; p.kind = p.want; p.buf = 0; p.hit = false; p.spare = s.phase === PHASE.RALLY && s.lastHit === i;
      const at = predict(s, i);
      p.low = serving || isLow(p, (at ? at.y : s.b.y) - p.y); // which stroke the body should prepare
      if (at && p.y === 0 && at.gap > 0 && at.gap < 0.85 && s.lastHit !== i) { // just out of reach: lunge for it
        const lx = at.x - p.x - dir * 0.4, lz = at.z - p.z, n = Math.hypot(lx, lz) || 1, v = Math.min(6.2, (at.gap + 0.25) / (at.t * DT));
        p.vx = lx / n * Math.max(v, Math.hypot(p.vx, p.vz) * 0.7); p.vz = lz / n * Math.max(v, Math.hypot(p.vx, p.vz) * 0.7);
      }
      s.events.push({ type: 'swing', i });
    }
    wantSkip(s, p, pressed); p.prev = input & 255;
  }

  function tryHit(s, i) {
    const p = s.p[i], b = s.b;
    if (p.dive > 2 && p.dive < 30 && !p.hit && s.phase === PHASE.RALLY && s.lastHit !== i && b.x * p.side > 0 && diveGap(p, b) <= 0) { p.hit = true; strike(s, i, false); return; }
    if (!p.swing || p.hit || p.swing <= windup(p)) return;
    if (s.phase === PHASE.SERVE) {
      if (i === s.server) { p.hit = true; s.phase = PHASE.RALLY; strike(s, i, true); }
      return;
    }
    if (s.phase !== PHASE.RALLY || p.swing > C.WINDUP + C.ACTIVE || s.lastHit === i || b.x * p.side < 0) return;
    if (gap(p, p.x, p.y, p.z, b) <= 0) { p.hit = true; strike(s, i, false); }
  }

  // A replay may be skipped, once both sides want to
  const POINT_TIME = 100, SHOW = { wait: 55, len: 310 }, wantSkip = (s, p, pressed) => { if (s.phase === PHASE.POINT && s.show && s.timer > SHOW.wait + 10 && pressed & (BUTTONS | IN.JUMP)) p.skip = true; };

  function endRally(s, winner, reason) {
    s.phase = PHASE.POINT; s.timer = 0; s.reason = reason; s.score[winner]++; s.server = winner;
    s.events.push({ type: 'point', winner, reason, x: s.b.x, z: s.b.z });
    const [a, b] = s.score, top = Math.max(a, b), cap = s.target + 9;
    if ((top >= s.target && Math.abs(a - b) >= 2) || top >= cap) s.winner = winner;
    // Worth seeing again: a clean smash or a dive in a real rally, a very long rally, or the last point. Not too often
    s.since++; s.show = s.winner >= 0 || (reason === 'In' && s.since > 3 && (s.rally >= 14 || (s.fine > 0.9 && s.rally >= 5) || (s.saves && s.rally >= 7))); if (s.show) s.since = 0;
  }

  const EDGE = C.LINE / 2 + C.MARK; // in as long as the landing dot touches the line, so the call always agrees with what is on screen
  const isOut = b => Math.abs(b.x) > C.HALF + EDGE || Math.abs(b.z) > C.WIDE + EDGE;

  function moveShuttle(s) {
    const b = s.b;
    if (s.phase === PHASE.SERVE) return holdShuttle(s);
    if (b.dead) return;
    const px = b.x, py = b.y, pz = b.z; let netted = false; fly(b, DT);
    if (px * b.x <= 0 && px !== b.x) {
      const y = py + (b.y - py) * (px / (px - b.x));
      if (y < C.NET && Math.abs(b.z) < C.OUTER) {
        const from = Math.sign(px) || -Math.sign(b.vx);
        b.x = from * 0.06; b.y = y; b.vx = from * 0.5; b.vy *= 0.2; b.vz *= 0.15; netted = true;
        s.events.push({ type: 'net', y, z: b.z });
      }
    }
    if (b.y <= C.FLOOR) {
      if (!netted) touchDown(b, px, py, pz);
      const w = C.PACE * (b.k || 1), way = { vx: b.vx * w, vy: b.vy * w, vz: b.vz * w }; // how it hit the floor, for the tumble on screen
      b.y = C.FLOOR; b.dead = true; b.vx = b.vy = b.vz = 0;
      s.events.push({ type: 'land', x: b.x, z: b.z, ...way });
      if (s.phase !== PHASE.RALLY) return;
      const h = s.lastHit, own = b.x * s.p[h].side > 0;
      if (own) endRally(s, 1 - h, 'Net'); else if (isOut(b)) endRally(s, 1 - h, 'Out'); else endRally(s, h, 'In');
    }
  }

  function step(s, inputs) {
    s.events.length = 0; s.tick++; s.timer++;
    for (let i = 0; i < 2; i++) movePlayer(s, i, inputs[i] | 0);
    moveShuttle(s);
    const f = s.tick & 1; tryHit(s, f); tryHit(s, 1 - f); // alternate who is checked first
    if (s.phase === PHASE.POINT && s.timer > (s.show && !(s.p[0].skip && s.p[1].skip) ? SHOW.wait + SHOW.len : POINT_TIME)) {
      if (s.winner >= 0) { s.phase = PHASE.OVER; s.timer = 0; s.events.push({ type: 'over', winner: s.winner }); }
      else startServe(s);
    }
    return s;
  }

  root.Sim = { SHOW, paceOf, DT, IN, CHEST, C, PHASE, create, step, fly, trace, pack, shot, predict, isOut, serveZ };
})(typeof module !== 'undefined' ? module.exports : window);
