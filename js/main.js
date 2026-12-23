/* Glue: input devices, the fixed-step loop, menus, sound cues. */
{
  const { Sim, AI, Athlete, View, Sound, Net } = window, { IN } = Sim, $ = id => document.getElementById(id);
  // The cursor label and floating texts are plain HTML on top of the 3D canvas
  const ui = { step(z) { snd.step(z * 2); }, tap(z, speed) { snd.tap(z * 2, speed); }, cursor(m, word, ink, smash) { const e = $('aim'); e.hidden = !m; if (!m) return; e.style.transform = `translate(${m.x}px,${m.y}px)`; e.style.setProperty('--ink', ink); e.classList.toggle('flip', m.x > innerWidth - 150); $('word').textContent = word; $('smash').hidden = !smash; } };
  const view = View.create($('stage'), ui), snd = Sound.create(), calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const opt = { mode: 'solo', level: 'medium', points: '11', arena: 'blue', p1: 0, p2: 3, mute: false, fx: 75, crowd: 75 };
  try { Object.assign(opt, JSON.parse(localStorage.getItem('feather-smash-3d') || '{}')); } catch {}
  { // never trust what was saved: anything odd falls back to the default
    const ok = { mode: ['solo', 'duo', 'online'], level: ['easy', 'medium', 'hard'], points: ['5', '11', '21'], arena: ['blue', 'clay', 'green'] }, n = Athlete.CAST.length; for (const k in ok) if (!ok[k].includes(opt[k])) opt[k] = ok[k][1 * (k === 'level' || k === 'points')];
    for (const [k, d] of [['p1', 0], ['p2', 3]]) if (!Number.isInteger(opt[k]) || opt[k] < 0 || opt[k] >= n) opt[k] = d; opt.mute = opt.mute === true; for (const k of ['fx', 'crowd']) if (typeof opt[k] !== 'number' || !(opt[k] >= 0 && opt[k] <= 100)) opt[k] = 75;
  }
  const coarse = matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches; if (coarse) { if (opt.mode === 'duo') opt.mode = 'solo'; $('duo').hidden = true; } // two players need a keyboard
  const save = () => { try { localStorage.setItem('feather-smash-3d', JSON.stringify(opt)); } catch {} };

  // ---- Input. A "source" is any function state -> bit mask. Keyboard, touch and
  // AI are three of them; an online opponent will be a fourth.
  const down = new Set(), touch = { mask: 0, tap: 0 };
  const KEYS = {
    one: { KeyA: 1, KeyD: 2, KeyW: 32, KeyS: 64, Space: 4, KeyQ: 128 },
    two: { ArrowLeft: 1, ArrowRight: 2, ArrowUp: 32, ArrowDown: 64, KeyI: 4, KeyK: 8, KeyL: 256, KeyJ: 16, KeyU: 128 },
    solo: { KeyA: 1, ArrowLeft: 1, KeyD: 2, ArrowRight: 2, KeyW: 32, ArrowUp: 32, KeyS: 64, ArrowDown: 64, Space: 4, KeyQ: 128 },
  };
  let replayDone = false;
  const fingers = new Map(), tapped = new Set(); // keeps a tap shorter than one tick from being lost
  const mouse = { x: 0, y: 0, held: 0, presses: [], last: 0, seen: false };
  /* A person: keys to move, mouse to hit and aim. Touch buttons and player 2's
   * keys have no aim point, so there HIT goes deep, SOFT (256) goes short, and the
   * direction held at that moment picks the side. */
  // Each click is its own press, even if the button was let go and pushed again within one tick
  const clicks = () => { const b = mouse.presses[0]; let m = mouse.held; if (b) { if (mouse.last & b) m = 0; else { mouse.presses.shift(); m = b; } } return mouse.last = m; };
  const person = (i, map, useMouse, useTouch) => s => {
    if (s.phase === 'point' && s.show && replayDone && !s.p[i].skip) return Sim.pack(s.tick & 1 ? IN.HIT : 0, s.p[i].ax, s.p[i].az); // seen enough: on to the next serve
    let m = useTouch ? touch.mask | touch.tap : 0; for (const k in map) if (down.has(k) || tapped.has(k)) m |= map[k];
    const move = m & 231, hit = useMouse ? clicks() : 0;
    if (useMouse && !(m & 280)) { const [d, a] = view.aimFrom(s.p[i], mouse.x, mouse.y); return Sim.pack(move | hit, d, a); }
    const btn = m & 16 ? IN.SMASH : m & 264 ? IN.HIT : 0, side = (m & 2 ? 1 : 0) - (m & 1 ? 1 : 0);
    return Sim.pack(move | btn, m & 256 ? 0.2 : m & 16 ? 0.7 : 0.9, 0.5 + side * 0.38);
  };

  const release = () => { down.clear(); tapped.clear(); fingers.clear(); touch.tap = 0; touch.mask = mouse.held = mouse.last = 0; mouse.presses.length = 0; };
  let game = null, net = null; // net: the open connection of an online match
  function start(o, state) {
    const demo = o.mode === 'demo', s = state || Sim.create({ seed: Math.random() * 1e9 | 0, target: +o.points || 11 });
    const sources = demo ? [] : o.mode === 'duo' ? [person(0, KEYS.one, true), person(1, KEYS.two)] : o.mode === 'online' ? (o.me ? [null, person(1, KEYS.solo, !coarse, true)] : [person(0, KEYS.solo, !coarse, true), () => net.take()]) : [person(0, KEYS.solo, !coarse, true), AI.create(1, o.level)];
    REC.clear(); seenAt = -1; replayDone = false; hype(0); game = { me: o.me || 0, off: null, s, prev: null, sources, demo, mode: o.mode, paused: false, acc: 0, o: { ...o } };
    view.setViews(o.mode === 'duo' ? [0, 1] : [o.me || 0]); document.body.classList.toggle('two', o.mode === 'duo'); view.reset(); view.setCast([o.p1, o.p2]); release(); banner('');
    if (!demo) banner(game.mode === 'duo' ? 'Player ' + (s.server + 1) + ' serves' : s.server === game.me ? 'Your serve' : '', 1300);
    return game;
  }

  function snapshot(s) { return { b: { x: s.b.x, y: s.b.y, z: s.b.z }, p: s.p.map(p => ({ x: p.x, y: p.y, z: p.z })), score: [...s.score] }; }
  const lastDir = [null, null];
  const shown = g => { const o = g.off, f = (q, d) => ({ ...q, x: q.x + d[0], y: Math.max(0, q.y + d[1]), z: q.z + d[2] }); return o ? s => ({ ...s, b: f(s.b, o[2]), p: s.p.map((p, i) => f(p, o[i])) }) : s => s; };
  // Guest: take the host's correction, hide the jump it causes by easing it out, then play on
  function tickGuest(g) {
    let events = []; const fix = net.correct();
    if (fix) {
      const put = [...g.s.p, g.s.b], now = [...fix.s.p, fix.s.b], old = g.off || [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
      g.off = now.map((q, k) => { const d = [put[k].x + old[k][0] - q.x, put[k].y + old[k][1] - q.y, put[k].z + old[k][2] - q.z]; return Math.hypot(...d) > (k === 2 ? 3 : 1.6) ? [0, 0, 0] : d; }); g.s = fix.s; events = fix.events;
    }
    if (g.off) g.off.forEach(d => { d[0] *= 0.82; d[1] *= 0.82; d[2] *= 0.82; }); g.prev = snapshot(g.s); return [...events, ...net.ahead(g.s, g.sources[1](g.s))];
  }
  const REC = Replay.create(view, e => cue(e, game.s, true)); let seenAt = -1; // seenAt: the point whose replay has been shown or skipped
  const pointId = s => s.score[0] * 100 + s.score[1];
  function tick() {
    const g = game; let events; if (g.mode === 'online' && g.me) events = tickGuest(g); else { const s = g.s, I = g.sources.map(f => f(s)); if (g.mode === 'duo' && s.phase === 'point') I[0] = I[1] = I[0] | I[1]; // either player may skip a replay
      g.prev = snapshot(s); Sim.step(s, I); events = s.events; if (g.mode === 'online') net.push(s, I[0]); }
    const s = g.s; tapped.clear(); touch.tap = 0; if (!g.demo) { REC.record(shown(g)(s), events); if (s.phase !== 'point') replayDone = false; if (REC.on && (s.phase !== 'point' || s.p[g.me].skip)) REC.stop(); else if (s.phase === 'point' && s.show && s.timer >= Sim.SHOW.wait && seenAt !== pointId(s)) { seenAt = pointId(s); if (!s.p[g.me].skip) REC.start(); } }
    for (const e of events) { view.onEvent(e, s); if (!g.demo) cue(e, s); }
    if (!g.demo) s.p.forEach((p, i) => { // shoes
      const v = Math.hypot(p.vx, p.vz), a = v > 2.2 ? Math.atan2(p.vz, p.vx) : null;
      if (p.y === 0 && s.phase === 'rally') { if (lastDir[i] !== null && (a === null || Math.cos(a - lastDir[i]) < 0.5) && Math.random() < 0.6) snd.squeak(p.z * 2); }
      lastDir[i] = a;
    });
  }
  // What the crowd does. In your own match a lost point gets flat, quiet applause
  let lastHit = null, heat = 0, quiet = 0, pace = 0; // heat: dive saves in this rally, by either player. It cools after 4 ordinary shots
  const hype = n => { heat = n; view.hype(n); };
  function crowdPoint(e, s) {
    const h = heat; hype(0); quiet = pace = 0; if (s.winner >= 0) return snd.crowd('match'); const top = Math.max(...s.score), edge = top >= s.target - 1 && s.score[0] !== s.score[1], mine = game.mode === 'duo' || e.winner === game.me;
    if (h >= 3) snd.crowd('wild', 0, Math.min(1.1, 0.8 + (h - 3) * 0.1)); else if (h === 2 && e.reason === 'In') snd.crowd('winner', 0, 1.15); else snd.crowd(!mine || e.reason !== 'In' ? (mine ? 'point' : 'lost') : (lastHit && lastHit.shot === 'smash') || s.rally >= 9 ? 'winner' : 'point'); if (edge) snd.crowd('gamepoint', 1.7); else if (Math.random() < 0.2) snd.crowd('chant', 1.7);
  }
  function cue(e, s, again) { // again: heard in a replay
    if (!again && e.type === 'hit') { lastHit = e; pace++; if (s.rally <= 1) { hype(0); quiet = pace = 0; } if (e.dive) { quiet = 0; hype(heat + 1); if (heat < 5) snd.crowd('save', 0, 0.45 + Math.min(heat - 1, 3) * 0.2); } else if (++quiet >= 4 && heat) { quiet = 0; hype(heat - 1); } if (e.shot === 'smash' && heat >= 3) snd.dip(); if (e.shot === 'serve') snd.settle(); }
    if (e.type === 'swing') snd.swish(s.p[e.i].z * 2, s.p[e.i].kind === IN.SMASH);
    if (e.type === 'hit') snd.hit(e.z * 2, { smash: (e.air ? 1 : 0.88) * (0.45 + 0.55 * e.timing), drive: 0.8, clear: 0.78, lift: 0.66, serve: 0.5, drop: 0.28, net: 0.14 }[e.shot], e.sweet, e.shot === 'serve' ? (e.speed > 14.5 ? 'serve_high' : 'serve_short') : e.shot === 'smash' && e.air ? 'smash_jump' : e.shot);
    if (e.type === 'dive') { snd.swish(e.z * 2, true); snd.squeak(e.z * 2); }
    if (e.type === 'jump' && Math.random() < 0.5) snd.squeak(e.z * 2); if (e.type === 'thud') { if (e.dive) snd.slide(e.z * 2); else snd.thud(e.z * 2); };
    if (e.type === 'net') { snd.net(e.z * 2); if (lastHit) lastHit = { ...lastHit, netted: true }; } if (e.type === 'land') snd.land(e.z * 2, !!lastHit && lastHit.shot === 'smash' && lastHit.timing > 0.5 && !lastHit.netted);
    if (e.type === 'point') { crowdPoint(e, s); const you = game.mode !== 'duo' ? (e.winner === game.me ? 'Your point' : Athlete.CAST[game.o['p' + (2 - game.me)]].name + ' scores') : 'Player ' + (e.winner + 1) + ' scores', top = Math.max(...s.score); banner(e.reason === 'In' ? you : e.reason + '! ' + you, 1300, s.winner < 0 && top >= s.target - 1 && s.score[0] !== s.score[1] ? 'Game point' : '', e.winner); }
    if (e.type === 'over') finish(s);
  }

  // ---- HUD and menus
  // Timed calls ("Your point") go on the TV and the ad boards. Only messages that must not be missed cover the screen
  let bt; function banner(t, ms, sub = '', who = -1) { if (ms) { view.say(t, sub, ms, who); $('said').textContent = t + (sub ? '. ' + sub : '') + (game ? `. ${game.s.score[0]} to ${game.s.score[1]}` : ''); return; } announce(t, 0, sub); }
  function announce(t, ms, sub) { clearTimeout(bt); $('banner').hidden = !t; $('banner').firstElementChild.textContent = t; $('banner').lastElementChild.textContent = sub; if (ms) bt = setTimeout(() => $('banner').hidden = true, ms); }
  const screens = ['menu', 'pause', 'result', 'help', 'online'];
  function show(id) { screens.forEach(x => $(x).hidden = x !== id); $('touch').hidden = !!id || game.mode === 'duo'; const b = id && $(id).querySelector('[data-first]'); if (b) b.focus({ preventScroll: true }); }
  function menu() { hangUp(); snd.settle(); document.body.classList.add('menu'); start({ ...opt, mode: 'demo' }); show('menu'); sync(); }
  function play() { if (opt.mode === 'online') { if (!net || game.mode !== 'online') return lobby(); if (net.host) return hostStart(); $('again').textContent = 'Starting…'; $('again').disabled = true; return net.rematch(); } document.body.classList.remove('menu'); snd.start(); save(); start(opt); show(null); }
  function pause(v) { if (!game || game.demo || game.s.phase === 'over') return; const on = game.mode === 'online'; game.open = v; game.paused = v && !on; $('ptitle').textContent = on ? 'Match menu' : 'Paused'; $('pnote').hidden = !on; $('quit').textContent = on ? 'Leave match' : 'Quit to menu'; release(); show(v ? 'pause' : null); if (!v) snd.start(); }
  function finish(s) {
    const w = Athlete.CAST[game.o['p' + (s.winner + 1)]].name; const g = game; $('again').textContent = g.mode === 'online' ? 'Rematch' : 'Play again'; $('again').disabled = false; $('rt').textContent = game.mode === 'duo' ? `Player ${s.winner + 1} wins` : s.winner === game.me ? 'You win' : w + ' wins';
    $('rs').textContent = s.score.join(' – '); $('rr').textContent = `Longest rally: ${s.bestRally} ${s.bestRally === 1 ? 'shot' : 'shots'}`; setTimeout(() => { if (game === g) show('result'); }, 1500);
  }

  // ---- Online matches
  const say = (t, step) => { $('nmsg').textContent = t; $('nchoose').hidden = step !== 'choose'; $('nwait').hidden = step !== 'wait'; };
  const HELLO = Net.direct ? 'Create a match and send your friend the link, or type the code they sent you. No account needed.' : 'Your friend needs this page open too, signed in to Claude. Use Share to invite them, then send them the match code.';
  function hangUp() { if (net) { net.close(); net = null; } attempt++; view.setArena(opt.arena); }
  let attempt = 0, guestCast = 3;
  function lobby(text) {
    snd.start(); save(); if (game.demo) show('online'); else { document.body.classList.add('menu'); start({ ...opt, mode: 'demo' }); show('online'); }
    const id = ++attempt; say(text || 'Connecting…', 'none'); if (text) return say(text + ' ' + HELLO, 'choose');
    Net.available().then(ok => { if (id === attempt) say(ok ? HELLO : Net.direct ? 'Online play could not load. Check your connection and try again.' : 'Online play only works when this page is opened on claude.ai by someone who is signed in and invited to it. It does not work from the downloaded files or a public link.', ok ? 'choose' : 'none'); });
  }
  async function connect(role, invited) {
    const code = role === 'host' ? Net.pickCode() : $('code').value.trim().toUpperCase(), id = ++attempt; if (!/^[A-Z]{4}$/.test(code)) { $('nmsg').textContent = 'Type the 4-letter code your friend sent you.'; $('code').focus(); return; }
    say(role === 'host' ? 'Opening a match…' : 'Looking for match ' + code + '…', 'none');
    try {
      const n = await Net.open(role, code, opt.p1, {
        ready: role === 'host' ? c => { guestCast = c; hostStart(); } : (m, s) => { view.setArena(m.arena); go({ ...m, me: 1 }, s); },
        again: () => { if (net && game.mode === 'online' && game.s.phase === 'over') hostStart(); }, // the guest asked for a rematch
        ended: t => { net = null; if (invited && t.startsWith('No match found')) t = 'This invite has run out. Ask your friend for a new link.'; if (id === attempt) { view.setArena(opt.arena); lobby(t); } },
      });
      if (id !== attempt) return n.close(); net = n; if (role === 'host') { $('ncode').textContent = code; $('invite').hidden = !canLink; $('invite').textContent = SHARE ? 'Send invite' : 'Copy invite link'; say(canLink ? 'Send your friend the link, or tell them the code. The match starts when they join. Keep this page open.' : 'Send this code to your friend. The match starts when they join.', 'wait'); }
    } catch (e) { if (id === attempt) say(e.code === 'limit_reached' ? 'Too many matches are open right now. Try again in a minute.' : 'Could not connect. Try again in a moment.', 'choose'); }
  }
  $('joinform').addEventListener('submit', e => e.preventDefault()); // the button's click does the joining
  function go(o, s) { document.body.classList.remove('menu'); start({ ...o, mode: 'online' }, s); show(null); }
  function hostStart() { const m = { arena: opt.arena, points: +opt.points, p1: opt.p1, p2: guestCast }; net.begin(m); go({ ...m, me: 0 }); }
  const canLink = Net.direct && /^http/.test(location.protocol), SHARE = coarse && !!navigator.share, copied = (id, text) => navigator.clipboard?.writeText(text).then(() => { const e = $(id), was = e.textContent; if (was === 'Copied') return; e.textContent = 'Copied'; setTimeout(() => e.textContent = was, 1500); }, () => {});
  const copyCode = () => copied('copy', $('ncode').textContent);
  function invite() { // phones open their own share menu; computers copy the link
    const url = location.href.split('#')[0] + '#match=' + $('ncode').textContent; if (SHARE) navigator.share({ title: 'Feather Smash 3D', text: 'Play badminton with me', url }).catch(() => {}); else copied('invite', url);
  }
  function openInvite() { // the page was opened from an invite link: go straight into that match
    const m = canLink && /^#match=([a-z]{4})$/i.exec(location.hash); if (!m) return; history.replaceState(null, '', location.href.split('#')[0]); if (game && game.mode === 'online') return; // used once, so a reload does not try it again
    hangUp(); if (!game.demo) { document.body.classList.add('menu'); start({ ...opt, mode: 'demo' }); } show('online'); $('code').value = m[1].toUpperCase(); connect('guest', true);
  }
  addEventListener('hashchange', openInvite);

  function sync() {
    document.querySelectorAll('[data-set]').forEach(b => b.setAttribute('aria-pressed', String(opt[b.dataset.set]) === b.dataset.v));
    $('levels').hidden = opt.mode !== 'solo'; $('opp').hidden = opt.mode === 'online'; $('who1').textContent = Athlete.CAST[opt.p1].name; $('who2').textContent = Athlete.CAST[opt.p2].name; $('l1').textContent = opt.mode === 'duo' ? 'Player 1' : 'You'; $('l2').textContent = opt.mode === 'duo' ? 'Player 2' : 'Opponent';
    $('keys').textContent = opt.mode === 'duo' ? 'Player 1: W A S D to move (Z Q S D on AZERTY), Space to jump, Q to dive (A on AZERTY), mouse to aim, left click to hit, right click to smash. Player 2: arrows to move, I to jump, U to dive, K to hit, L for soft, J to smash.' : coarse ? 'Drag the left pad to move. Hit goes deep, Soft drops it short, Dive saves a far one. Lean left or right as you hit to pick a side.' : 'Point at the spot where you want the shuttle to land. Left click: hit. Right click: smash. W A S D (Z Q S D on AZERTY) or arrows to move, Space to jump, Q to dive (A on AZERTY).';
    if (game && game.demo) view.setCast([opt.p1, opt.p2]); $('mute').textContent = $('mute2').textContent = opt.mute ? 'Sound off' : 'Sound on'; snd.setMuted(opt.mute);
  }
  document.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset; snd.start();
    if (d.set) { opt[d.set] = d.v; if (d.set === 'arena') view.setArena(d.v); sync(); save(); snd.click(); }
    if (d.cast) { const k = 'p' + d.cast, n = Athlete.CAST.length; do opt[k] = (opt[k] + +d.by + n) % n; while (opt.p1 === opt.p2 && opt.mode !== 'online'); sync(); save(); snd.click(); }
    ({ play, again: play, resume: () => pause(false), menu, pausebtn: () => pause(true), help: () => show('help'), back: () => show('menu'), create: () => connect('host'), join: () => connect('guest'), copy: copyCode, invite, mute: () => { opt.mute = !opt.mute; sync(); save(); } })[d.do]?.();
  });
  // Volume sliders, the same pair on the menu and the pause screen. Letting go plays a sample
  const vols = [...document.querySelectorAll('[data-vol]')], showVol = () => vols.forEach(e => { const v = opt[e.dataset.vol]; e.value = v; e.nextElementSibling.textContent = v + '%'; });
  vols.forEach(e => { const k = e.dataset.vol; e.addEventListener('input', () => { snd.start(); opt[k] = +e.value; snd.setVolume(k, opt[k]); showVol(); }); e.addEventListener('change', () => { save(); if (k === 'fx') snd.hit(0, 0.78, 1, 'clear'); else snd.crowd('point'); }); });
  for (const k of ['fx', 'crowd']) snd.setVolume(k, opt[k]); showVol();
  const live = () => game && !game.demo && !game.paused && !game.open && game.s.phase !== 'over';
  addEventListener('keydown', e => {
    if (e.code === 'Escape' || e.code === 'KeyP') { if (game && !game.demo) pause(!game.paused && !game.open); else if (!$('help').hidden) show('menu'); else if (!$('online').hidden && e.code === 'Escape') menu(); return; }
    if (!live() || e.ctrlKey || e.metaKey) return; if (/^(Arrow|Space)/.test(e.code)) e.preventDefault(); if (!e.repeat) { down.add(e.code); tapped.add(e.code); }
  });
  // Mouse: left = hit, right = smash
  let touched = 0; addEventListener('touchstart', () => touched = Date.now(), { passive: true });
  const point = e => { mouse.x = e.clientX; mouse.y = e.clientY; if (Date.now() - touched > 800) mouse.seen = true; };
  addEventListener('mousemove', point);
  addEventListener('mousedown', e => {
    if (!live() || e.target.closest('button') || Date.now() - touched < 800) return; e.preventDefault(); point(e); snd.start();
    const b = e.button === 2 || (e.button === 0 && e.ctrlKey) ? IN.SMASH : e.button === 0 ? IN.HIT : 0; if (b) { mouse.held |= b; if (mouse.presses.length < 3) mouse.presses.push(b); }
  });
  addEventListener('mouseup', e => { mouse.held = (e.buttons & 1 ? mouse.held & IN.HIT : 0) | (e.buttons & 2 ? mouse.held & IN.SMASH : 0); });
  addEventListener('contextmenu', e => { if (game && !game.demo) e.preventDefault(); });
  addEventListener('keyup', e => down.delete(e.code)); addEventListener('blur', () => { release(); if (game && game.mode !== 'online') pause(true); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { if (game && game.mode !== 'online') pause(true); snd.suspend(); } else if (live()) snd.start(); });
  // Touch: a floating stick for eight directions, and buttons a thumb can slide between
  const pads = [...document.querySelectorAll('[data-pad]')], stick = $('stick'), knob = $('knob');
  const press = () => { touch.mask = 0; for (const m of fingers.values()) touch.mask |= m; pads.forEach(p => p.classList.toggle('on', !!(touch.mask & +p.dataset.pad))); };
  const find = e => { const p = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('[data-pad]'); return p ? +p.dataset.pad : 0; };
  let stickId = null; const steer = e => {
    const r = stick.getBoundingClientRect(), R = r.width / 2; let x = (e.clientX - r.left - R) / R, y = (e.clientY - r.top - R) / R; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } knob.style.transform = `translate(${x * R * 0.6}px,${y * R * 0.6}px)`;
    return l < 0.22 ? 0 : (x > 0.38 * Math.min(1, l) ? 2 : x < -0.38 * Math.min(1, l) ? 1 : 0) | (y < -0.38 * Math.min(1, l) ? 32 : y > 0.38 * Math.min(1, l) ? 64 : 0); };
  $('touch').addEventListener('pointerdown', e => { e.preventDefault(); if (e.target.hasPointerCapture?.(e.pointerId)) e.target.releasePointerCapture(e.pointerId); if (e.target.closest('#stick')) { stickId = e.pointerId; fingers.set(e.pointerId, steer(e)); } else { const m = find(e); fingers.set(e.pointerId, m); touch.tap |= m; } press(); });
  addEventListener('pointermove', e => { if (fingers.has(e.pointerId)) { fingers.set(e.pointerId, e.pointerId === stickId ? steer(e) : find(e)); press(); } });
  ['pointerup', 'pointercancel'].forEach(n => addEventListener(n, e => { if (e.pointerId === stickId) { stickId = null; knob.style.transform = ''; } if (fingers.delete(e.pointerId)) press(); }));

  // ---- Loop: simulation at a fixed 60 Hz, drawing at the screen's own rate
  let last = 0;
  function frame(now) {
    requestAnimationFrame(frame); const dt = Math.min(0.1, (now - last) / 1000); last = now; const g = game; if (!g) return;
    if (!g.demo) snd.bed(g.paused ? 0 : heat, pace); else snd.bed(0, 0);
    if (g.demo) { $('skip').hidden = true; view.hero(opt.p1, now / 1000, dt); document.body.classList.remove('aiming'); return; }
    if (g.mode === 'online') { const w = net && (net.stalled() || net.behind()) && g.s.phase !== 'over'; if (w !== g.wait) { g.wait = w; banner(w ? 'Waiting for your opponent' : ''); } g.paused = !!w; if (!net) return; if (w && g.me) { const f = net.correct(); if (f) { g.s = f.s; g.off = null; } } }
    if (!g.paused) { g.acc += dt; while (g.acc >= Sim.DT) { g.acc -= Sim.DT; tick(); if (g !== game) return; } }
    $('skip').hidden = !REC.on; if (REC.on) { document.body.classList.remove('aiming'); if (!REC.frame(g.paused ? 0 : dt, now / 1000)) replayDone = true; return; }
    const see = shown(g); view.draw(see(g.s), g.prev && see(g.prev), g.acc / Sim.DT, g.paused ? 0 : dt, now / 1000, { mouse: live() && mouse.seen && !coarse ? mouse : null, me: g.me, human: g.mode === 'duo' ? [true, true] : [g.me === 0, g.me === 1] });
    document.body.classList.toggle('aiming', !!live() && mouse.seen && !coarse);
  }
  view.setArena(opt.arena);
  // Survive a republish of the page mid-match
  const hot = window.claude?.hot, boot = d => { if (d && d.s && d.o && d.s.b.z !== undefined) { document.body.classList.remove('menu'); start(d.o, d.s); game.paused = true; sync(); show('pause'); } else menu(); };
  hot?.snapshot?.(() => game && !game.demo && game.mode !== 'online' && game.s.phase !== 'over' ? { o: game.o, s: game.s } : {}); if (hot?.ready) hot.ready(boot); else boot(hot?.data); openInvite();
  requestAnimationFrame(frame); window.__game = () => game; window.__view = view;
}
