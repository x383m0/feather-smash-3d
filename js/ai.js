/* Computer player. Reads the state and returns an input, exactly like a
 * keyboard or a remote player would. It never touches the state itself. */
(function (root) {
  const { Sim } = typeof require !== 'undefined' && typeof module !== 'undefined' ? require('./sim.js') : root;
  const { IN, C, PHASE, DT } = Sim;
  // miss: chance of a mistake. whiff: mistakes are swings that come too late; otherwise it is a weak, short reply.
  // sharp: how early it swings at a fast shuttle, and how often it takes one lower down when it has no time
  const LEVELS = {
    easy: { react: 27, err: 0.7, smash: 0.06, miss: 0.21, whiff: true, sharp: 0, soft: 0.2, lazy: 0.7, angle: 0.2, dive: 0.25 },
    medium: { react: 19, err: 0.52, smash: 0.32, miss: 0.11, whiff: true, sharp: 0.2, soft: 0.28, lazy: 0.86, angle: 0.45, dive: 0.5 },
    hard: { react: 9, err: 0.24, smash: 0.75, miss: 0.04, whiff: false, sharp: 1, soft: 0.38, lazy: 1, angle: 0.85, dive: 0.8 },
  };

  function create(i, level) {
    const L = LEVELS[level] || LEVELS.medium, R = Math.random, spread = () => (R() - 0.5) * 2 * L.err;
    let seen = -1, wait = 0, plan = null, serveAt = 0, wasServe = false, look = [0.85, 0.5]; // look: where it is aiming, visible in its stance

    function makePlan(s) {
      const p = s.p[i], dir = -p.side, b = { ...s.b }, smash = R() < L.smash;
      let high = null, mid = null, last = null, low = null;
      for (let t = 1; t < 300 && b.y > 0.1; t++) {
        Sim.fly(b, DT); if (b.x * p.side < 0.25) continue;
        const c = { t: s.tick + t, x: b.x, y: b.y, z: b.z }; last = c; if (b.y > 0.4) low = c;
        if (Math.max(0, Math.hypot(b.x - dir * 0.4 - p.x, b.z - p.z) - 0.6) / C.RUN / DT + (s.rally === 1 ? 7 : 0) > t) continue; // on a serve, leave time to get going
        if (b.vy < 0 && !high && b.y < 2.85 && b.y > 2.35 && t > 22) high = c;
        if (!mid && b.y < 2.05) mid = c;
      }
      const at = smash && high ? high : mid || low || last; if (!at) return null;
      const jump = at === high, o = s.p[1 - i], deep = Math.abs(o.x) > 4.2, e = spread();
      // Aim away from the opponent, more precisely at higher levels
      const slip = R() < L.miss, weak = slip && !L.whiff, gapSide = R() < L.angle ? -Math.sign(o.z || R() - 0.5) : Math.sign(R() - 0.5), z = gapSide * (0.9 + R() * 1.7);
      return {
        ...at, jump, leave: last && (Math.abs(last.x) > C.HALF + 0.15 + Math.abs(e) * 0.4 || Math.abs(last.z) > C.WIDE + 0.15 + Math.abs(e) * 0.4),
        x: at.x - dir * 0.4 + e * 0.7, z: at.z - dir * 0.2 + spread() * 0.7,
        off: Math.round(e * 5), late: slip && L.whiff, low: R() < L.sharp ? low : null, diver: R() < L.dive, cx: at.x, cz: at.z,
        btn: weak ? IN.HIT : jump || (at.y > 1.75 && smash && R() < 0.5) ? IN.SMASH : IN.HIT,
        depth: weak ? 0.68 + R() * 0.06 : R() < L.soft + (deep ? 0.2 : -0.12) ? 0.12 + R() * 0.25 : R() < 0.2 ? 0.55 + R() * 0.12 : 0.78 + R() * 0.17,
        across: weak ? 0.4 + R() * 0.2 : (z * dir / C.WIDE + 1) / 2,
      };
    }

    return function input(s) {
      const p = s.p[i], dir = -p.side;
      if (s.phase === PHASE.SERVE && s.server === i) {
        if (!wasServe) { wasServe = true; serveAt = 45 + R() * 40; look = [R() < 0.4 ? 0.35 : 0.9, R()]; }
        plan = null; seen = -1;
        return s.timer > serveAt && !(p.prev & 24) ? Sim.pack(IN.HIT, ...look) : Sim.pack(0, ...look);
      }
      wasServe = false;
      if (s.phase === PHASE.POINT && s.show && s.timer > Sim.SHOW.wait + 10 && !p.skip) return Sim.pack(p.prev & IN.HIT ? 0 : IN.HIT, ...look); // never keeps anyone waiting for a replay
      if (s.phase !== PHASE.RALLY) { // receiving: step up behind the service line, ready for a short serve
        plan = null; seen = -1; const up = s.phase === PHASE.SERVE && s.timer > 12 && Math.abs(p.x) > 3.55; return Sim.pack(up ? IN.FORWARD : 0, 0.85, 0.5);
      }
      if (s.rally !== seen) { seen = s.rally; plan = null; wait = (L.react + R() * 6) * (s.rally === 1 ? 0.5 : 1); } // a serve is easy to see coming
      let gx = p.side * 4, gz = s.b.z * 0.15, out = 0;
      if (s.lastHit !== i) {
        if (!plan && --wait <= 0) plan = makePlan(s);
        if (!plan && wait > 0) { gx = p.x; gz = p.z; }
        if (plan && !plan.leave) {
          gx = plan.x; gz = plan.z;
          // No time to run to the chosen point, but the shuttle can still be taken lower down: go there instead of diving
          { const l = plan.low, need = (x, z) => (Math.hypot(x - p.x, z - p.z) - 1.2) / C.RUN / DT; if (l && l.t > plan.t && !plan.jump && need(plan.cx, plan.cz) > plan.t - s.tick) { Object.assign(plan, { x: l.x - dir * 0.5, z: l.z - dir * 0.2, cx: l.x, cz: l.z, y: l.y, t: l.t, btn: IN.HIT, low: null }); gx = plan.x; gz = plan.z; } }
          const left = plan.t - s.tick + plan.off, fast = Math.max(0, Math.min(5, (Math.hypot(s.b.vx, s.b.vy, s.b.vz) - 7) / 2)) * L.sharp;
          // Caught out of position: running will not get there in time, so throw the body at it
          const away = Math.hypot(plan.cx - p.x, plan.cz - p.z), can = Math.max(0, left) * DT;
          if (plan.diver && s.rally > 1 && !p.dive && p.y === 0 && left >= 4 && left <= 15 && away > 1.4 + C.RUN * can * 0.95 && away < 2.1 + C.DIVE_SPEED * can) {
            const f = (plan.cx - p.x) * dir, r = (plan.cz - p.z) * dir, m = Math.max(Math.abs(f), Math.abs(r)) * 0.4;
            return Sim.pack(IN.DIVE | (f > m ? IN.FORWARD : f < -m ? IN.BACK : 0) | (r > m ? IN.RIGHT : r < -m ? IN.LEFT : 0), plan.depth, plan.across);
          }
          if (plan.jump && left <= 19 && left > 8 && Math.hypot(plan.x - p.x, plan.z - p.z) < 1 && p.y === 0 && !(p.prev & IN.JUMP)) out |= IN.JUMP;
          if ((plan.late ? s.b.x * p.side > 0 && s.b.y + s.b.vy * 0.09 < 0.25 : left <= (plan.btn === IN.SMASH ? 7 : 5 + fast)) && !p.swing && !(p.prev & 24)) out |= plan.btn;
        }
      }
      const f = (gx - p.x) * dir, r = (gz - p.z) * dir, m = Math.max(Math.abs(f), Math.abs(r)) * 0.4;
      if ((s.tick % 20) / 20 < L.lazy) {
        if (Math.abs(f) > Math.max(0.14, m)) out |= f > 0 ? IN.FORWARD : IN.BACK;
        if (Math.abs(r) > Math.max(0.14, m)) out |= r > 0 ? IN.RIGHT : IN.LEFT;
      }
      if (plan) look = [plan.depth, plan.across]; else if (s.lastHit === i) look = [0.85, 0.5];
      return Sim.pack(out, ...look);
    };
  }
  root.AI = { create, LEVELS };
})(typeof module !== 'undefined' ? module.exports : window);
