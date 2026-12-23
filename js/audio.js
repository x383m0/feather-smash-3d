/* Badminton sounds. Racket hits, swings, squeaks, dives and the crowd use the recordings in sounds/;
 * everything else is synthesised with Web Audio.
 * A racket hit is a few very short, inharmonic string-bed resonances plus a
 * broadband click, sent into a small sports-hall reverb. */
(function (root) {
  function create(Ctx = window.AudioContext || window.webkitAudioContext, given) {
    let ac = given || null, out, wet, noise, muted = false;
    const r = (a, b) => a + Math.random() * (b - a);
    // Recordings: decode once, then find where the sound really starts and how loud it
    // is, so silence at the front of a file never makes it late.
    const mix = {}, vol = { fx: 75, crowd: 75 }; // two volume knobs, 0 to 100. 75 is the level everything was balanced at
    const rec = {}; let ready = null;
    function load() {
      if (ready) return ready; const dec = given || ac || new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(2, 1, 44100);
      const one = ([k, v]) => new Promise(done => {
        const b = atob(v), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
        dec.decodeAudioData(u.buffer, buf => {
          const ch = []; for (let c = 0; c < buf.numberOfChannels; c++) ch.push(buf.getChannelData(c)); let peak = 0, i = 0; for (const d of ch) for (let j = 0; j < d.length; j++) { const x = d[j] < 0 ? -d[j] : d[j]; if (x > peak) peak = x; }
          const over = i => { for (const d of ch) if (Math.abs(d[i]) > peak * 0.1) return true; return false; }; while (i < buf.length && !over(i)) i++;
          let loud = 0; const env = [], d = ch[0], w = buf.sampleRate >> 2; for (let a = 0; a + w <= d.length; a += w) { let q = 0; for (let j = a; j < a + w; j++) q += d[j] * d[j]; env.push(Math.sqrt(q / w)); loud = Math.max(loud, env[env.length - 1]); }
          rec[k] = { buf, env, loud: loud || 1, peak: peak || 1, at: Math.max(0, i / buf.sampleRate - 0.004) }; done();
        }, () => done());
      });
      return ready = (async () => { for (const e of Object.entries(root.RECORDINGS || {})) { await one(e); if (!given) await new Promise(r => setTimeout(r, 4)); } })(); // one at a time, so the page never stalls
    }
    // Play one, evened out to `level`, faded before the room noise at its end
    function play(k, x, level, len, rate = 1, hold = 0.45, tail = 1) { // tail: how loud what follows the hit should be
      const q = rec[k]; if (!q) return false; const t = ac.currentTime, n = ac.createBufferSource(), g = ac.createGain(), v = level / q.peak;
      n.buffer = q.buf; n.playbackRate.value = rate; g.gain.setValueAtTime(v, t); if (tail < 1) { g.gain.setValueAtTime(v, t + 0.15); g.gain.linearRampToValueAtTime(v * tail, t + 0.35); } g.gain.setValueAtTime(v * tail, t + len * hold); g.gain.exponentialRampToValueAtTime(v * 0.001, t + len); n.connect(g); g.connect(bus(x, 0.25)); n.start(t, q.at); n.stop(t + len + 0.02); return true;
    }
    // Crowd: one reaction at a time. A new one fades the last one out, so they never pile up.
    // `level` is the loudness wanted, whatever the recording's own volume. dull: muffled, for a lost point
    let playing = []; function hush(t, len = 0.35) { for (const { m, n } of playing) { m.gain.cancelScheduledValues(t); m.gain.setValueAtTime(1, t); m.gain.linearRampToValueAtTime(0, t + len); try { n.stop(t + len + 0.02); } catch {} } playing = []; }
    function crowd(k, level, wait = 0, dull = false) {
      const q = rec['crowd_' + k]; if (!q) return false; const t = ac.currentTime + wait; hush(t); const n = ac.createBufferSource(), g = ac.createGain(), f = ac.createBiquadFilter(), len = q.buf.duration;
      n.buffer = q.buf; n.playbackRate.value = r(0.96, 1.04); f.type = 'lowpass'; f.frequency.value = dull ? 1500 : 16000; const v = level / q.loud; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + 0.06); g.gain.setValueAtTime(v, t + len * 0.75); g.gain.linearRampToValueAtTime(0, t + len * 0.95);
      n.connect(f); const m = ac.createGain(), me = { m, n }; f.connect(g); g.connect(m); m.connect(mix.crowd); n.start(t); n.stop(t + len); n.onended = () => { playing = playing.filter(q => q !== me); }; playing.push(me); api.log && api.log(k); return true;
    }
    // Excitement under a wild rally: short overlapping pieces of a crowd recording, so it can
    // last as long as the rally does. Mixes the crowd_build recordings, never the same one twice running.
    let bedOut = null, nextBed = 0, bedOn = 0, lastBuild = '';
    function bed(heat, pace) {
      const t = ac.currentTime, lvl = heat < 3 ? 0 : Math.min(0.75, 0.4 + (heat - 3) * 0.18); if (!bedOut) { bedOut = ac.createGain(); bedOut.gain.value = 0; bedOut.connect(mix.crowd); }
      if (lvl !== bedOn) { bedOn = lvl; bedOut.gain.cancelScheduledValues(t); bedOut.gain.setTargetAtTime(lvl, t, lvl ? 0.4 : 0.2); } if (!lvl || t < nextBed) return;
      // Take a lively stretch of a recording, evened out to `level`, and blend it in and out
      const piece = (q, level, rate, d) => {
        if (!q) return; const len = q.buf.duration, span = d * rate, w = Math.max(1, Math.round(span * 4)); d = Math.min(d, len * 0.8 / rate); let at = 0, mean = q.loud;
        for (let k = 0; k < 8; k++) { at = Math.random() * Math.max(0, len - span - 0.15); const e = q.env.slice(at * 4 | 0, (at * 4 | 0) + w); mean = e.reduce((a, b) => a + b, 0) / (e.length || 1); if (mean > q.loud * 0.5) break; }
        const n = ac.createBufferSource(), g = ac.createGain(), v = level / Math.max(mean, q.loud * 0.35); n.buffer = q.buf; n.playbackRate.value = rate; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + 0.9); g.gain.setValueAtTime(v, t + d - 0.9); g.gain.linearRampToValueAtTime(0, t + d); n.connect(g); g.connect(bedOut); n.start(t, at); n.stop(t + d + 0.02);
      };
      const all = Object.keys(rec).filter(k => k.startsWith('crowd_build') && k !== lastBuild); lastBuild = all[Math.random() * all.length | 0];
      piece(rec[lastBuild], 0.02, r(0.97, 1.04), 3.4); if (heat >= 4) piece(rec.crowd_rhythm, 0.011, Math.min(1.45, 1.05 + pace * 0.03), 2.6); nextBed = t + 2.3;
    }
    const dip = () => { if (!bedOut || !bedOn) return; const t = ac.currentTime; bedOut.gain.cancelScheduledValues(t); bedOut.gain.setTargetAtTime(bedOn * 0.15, t, 0.04); bedOut.gain.setTargetAtTime(bedOn, t + 0.4, 0.12); }; // the crowd holds its breath
    function start() {
      if (!Ctx && !ac) return;
      if (!ac) ac = new Ctx();
      if (ac.resume && ac.state === 'suspended' && !given) ac.resume().catch(() => {});
      load();
      if (out) return;
      const comp = ac.createDynamicsCompressor(); comp.threshold.value = -10; comp.ratio.value = 5; comp.attack.value = 0.002;
      out = ac.createGain(); out.gain.value = muted ? 0 : 3.2; out.connect(comp); comp.connect(ac.destination);
      noise = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
      const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      const n = ac.sampleRate * 1.1 | 0, ir = ac.createBuffer(2, n, ac.sampleRate);
      for (let ch = 0; ch < 2; ch++) { const a = ir.getChannelData(ch); let lp = 0; for (let i = 0; i < n; i++) { const t = i / ac.sampleRate; lp += ((Math.random() * 2 - 1) - lp) * (0.5 - 0.35 * t); a[i] = t < 0.012 ? 0 : lp * Math.exp(-t * 6); } }
      const cv = ac.createConvolver(); cv.buffer = ir; wet = ac.createGain(); wet.gain.value = 0.32; mix.fx = ac.createGain(); mix.crowd = ac.createGain(); for (const k in mix) { mix[k].gain.value = vol[k] / 75; mix[k].connect(out); } wet.connect(cv); cv.connect(mix.fx);
    }
    function bus(x, send = 1) {
      const g = ac.createGain(); let last = g;
      if (ac.createStereoPanner) { const p = ac.createStereoPanner(); p.pan.value = Math.max(-0.7, Math.min(0.7, x / 8)); g.connect(p); last = p; }
      last.connect(mix.fx); const s = ac.createGain(); s.gain.value = send; last.connect(s); s.connect(wet); return g;
    }
    function env(to, t, peak, decay, attack = 0.0008) {
      const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(peak, t + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay); g.connect(to); return g;
    }
    function tone(to, t, freq, peak, decay, end = freq, type = 'sine') {
      const o = ac.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(end, t + decay);
      o.connect(env(to, t, peak, decay)); o.start(t); o.stop(t + decay + 0.02);
    }
    function hiss(to, t, type, freq, q, peak, decay, attack, end) {
      const n = ac.createBufferSource(); n.buffer = noise; const f = ac.createBiquadFilter(); f.type = type; f.Q.value = q;
      f.frequency.setValueAtTime(freq, t); if (end) f.frequency.exponentialRampToValueAtTime(end, t + decay);
      n.connect(f); f.connect(env(to, t, peak, decay, attack)); n.start(t, r(0, 1.5)); n.stop(t + decay + (attack || 0) + 0.03);
    }
    let lastPick = 0; const pick = (k, n) => { lastPick = (lastPick + 1 + (Math.random() * (n - 1) | 0)) % n; return k + (lastPick + 1); };
    const S = {
      hit(x, power, sweet = 1, shot = '') { // power 0 (net shot) .. 1 (full smash)
        if ((shot === 'clear' || shot === 'lift') && play('clear', x, 0.6, 0.5, r(0.97, 1.03))) return;
        if (shot === 'serve_high' && play('serve_high', x, 0.34, 0.2, r(0.97, 1.03))) return;
        if (shot === 'serve_short' && play('serve_short', x, 0.3, 0.35, r(0.97, 1.03))) return;
        if (shot === 'drop' && play('drop', x, 0.24, 0.4, r(0.97, 1.03))) return;
        // A mistimed smash has less power: quieter and a little duller
        if (shot === 'smash_jump' && play('smash_jump', x, 0.9 * power, 0.55, r(0.97, 1.02) * (0.9 + 0.1 * power))) return;
        if (shot === 'smash' && play(pick('smash', 2), x, 0.75 * power, 0.5, r(0.97, 1.03) * (0.9 + 0.1 * power))) return;
        if (shot === 'drive' && play('drive', x, 0.62, 0.3, r(0.96, 1.04))) return;
        if (shot === 'net' && play('net_shot', x, 0.26, 0.3, r(0.96, 1.04))) return;
        const t = ac.currentTime, b = bus(x, 0.5 + power * 0.9), v = 0.3 + power * 0.95, k = r(0.97, 1.03) * (0.88 + power * 0.22);
        hiss(b, t, 'highpass', 2600 + power * 1800, 0.5, v * 0.55, 0.006 + power * 0.007);
        hiss(b, t, 'bandpass', 1500 * k, 1.6, v * 0.9, 0.03);
        tone(b, t, 620 * k, v * 0.55, 0.05, 480 * k);
        tone(b, t, 1180 * k, v * 0.5 * (0.5 + sweet / 2), 0.042, 1120 * k);
        tone(b, t, 2090 * k, v * 0.26 * sweet, 0.03);
        tone(b, t, 3370 * k, v * 0.16 * power, 0.02);
        if (power > 0.45) { tone(b, t, 190, power * 0.75, 0.085, 75); tone(b, t, 860 * k, power * 0.4, 0.05, 700 * k); } // body of a full swing
        if (power > 0.85) { tone(b, t, 240, 0.5, 0.07, 120); hiss(b, t, 'bandpass', 5200, 0.7, 0.5, 0.018); }
      },
      swish(x, hard) { if (play('swing', x, hard ? 0.12 : 0.08, 0.24, (hard ? 1.08 : 1) * r(0.96, 1.05))) return; const t = ac.currentTime; hiss(bus(x, 0.2), t, 'bandpass', 700, 1.3, hard ? 0.34 : 0.2, 0.13, 0.05, 2300); },
      squeak(x) {
        if (play(pick('squeak', 5), x, r(0.1, 0.17), 0.22, r(0.94, 1.08))) return;
        const t = ac.currentTime, b = bus(x, 0.8), o = ac.createOscillator(), f = ac.createBiquadFilter(), d = r(0.05, 0.12), base = r(1500, 2300);
        o.type = 'sawtooth'; f.type = 'bandpass'; f.frequency.value = base * 1.5; f.Q.value = 3; o.frequency.setValueAtTime(base * 0.8, t);
        for (let i = 1; i < 7; i++) o.frequency.linearRampToValueAtTime(base * r(0.92, 1.22), t + d * i / 6);
        o.connect(f); f.connect(env(b, t, r(0.2, 0.4), d, 0.012)); o.start(t); o.stop(t + d + 0.04);
      },
      step(x) { const t = ac.currentTime, b = bus(x, 0.4); tone(b, t, 130, 0.2, 0.05, 70); hiss(b, t, 'lowpass', 700, 0.5, 0.16, 0.03); },
      thud(x) { if (play(pick('jump_land', 4), x, 0.12, 0.5, r(0.95, 1.05))) return; const t = ac.currentTime, b = bus(x, 0.7); tone(b, t, 120, 0.42, 0.11, 55); hiss(b, t, 'lowpass', 900, 0.5, 0.2, 0.05); },
      slide(x) { // dive landing: a light touch-down, then clothes and shoes sliding on the floor
        if (play('dive', x, 0.055, 0.75, r(0.97, 1.04))) return;
        const t = ac.currentTime, b = bus(x, 0.4); tone(b, t, 170, 0.09, 0.06, 110); hiss(b, t, 'lowpass', 1400, 0.4, 0.07, 0.05);
        hiss(b, t + 0.03, 'bandpass', 1500, 0.7, 0.085, 0.34, 0.05, 700); hiss(b, t + 0.05, 'bandpass', 3600, 0.9, 0.03, 0.22, 0.05, 2200);
      },
      net(x) { const t = ac.currentTime, b = bus(x, 0.5); for (let i = 0; i < 5; i++) hiss(b, t + i * r(0.014, 0.03), 'bandpass', r(700, 1900), 1, 0.42 / (1 + i * 0.5), 0.05); tone(b, t, 170, 0.18, 0.09, 110); },
      // The shuttle touching down again as it tumbles: the small knocks from the end of the smash landing
      // recording, each played when the shuttle on screen meets the floor
      tap(x, speed) {
        const q = rec.land_smash, t = ac.currentTime, hard = Math.min(1, speed / 2.6), level = 0.13 * hard ** 1.8; // loudness follows the energy of the bounce, and soft ones sound duller
        if (!q) return tone(bus(x, 0.4), t, 700, level, 0.02, 480);
        const at = speed > 1.4 ? 1.383 : [2.168, 2.398, 2.568, 2.703, 2.808][Math.random() * 5 | 0], d = q.buf.getChannelData(0), a = at * q.buf.sampleRate | 0; let peak = 0; for (let i = a; i < a + q.buf.sampleRate * 0.05 && i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]));
        const n = ac.createBufferSource(), g = ac.createGain(), f = ac.createBiquadFilter(), v = level / (peak || 1); n.buffer = q.buf; n.playbackRate.value = r(0.96, 1.05); f.type = 'lowpass'; f.frequency.value = 1200 + 9000 * hard; g.gain.setValueAtTime(v, t); g.gain.setValueAtTime(v, t + 0.05); g.gain.exponentialRampToValueAtTime(v * 0.001, t + 0.16); n.connect(f); f.connect(g); g.connect(bus(x, 0.25)); n.start(t, at); n.stop(t + 0.18);
      },
      land(x, hard) { // hard: a smash hitting the floor, whose later bounces are played by tap()
        if (hard ? play('land_smash', x, 0.6, 0.6, r(0.97, 1.02)) : play(pick('land', 2), x, 0.22, 0.4, r(0.95, 1.05))) return;
        const t = ac.currentTime, b = bus(x, 0.8);
        [[0, 1], [0.11, 0.4], [0.18, 0.18]].forEach(([d, v]) => { tone(b, t + d, 880, 0.34 * v, 0.022, 640); tone(b, t + d, 310, 0.3 * v, 0.035, 220); hiss(b, t + d, 'highpass', 3000, 0.5, 0.09 * v, 0.03); });
      },
      // moment: 'winner' (smash or long rally won), 'point', 'lost', 'save', 'rally', 'gamepoint', 'match', 'chant'
      bed, dip, settle() { hush(ac.currentTime, 0.9); },
      crowd(moment, wait = 0, boost = 1) {
        const M = { winner: ['cheer', 0.024], point: ['applause', 0.013], lost: ['applause', 0.008, true], save: [Math.random() < 0.5 ? 'save1' : 'save2', 0.014], gamepoint: ['rhythm', 0.011], match: ['win', 0.028], chant: ['chant', 0.009], wild: [rec.crowd_wild ? 'wild' : 'win', 0.028] }[moment];
        if (!crowd(M[0], M[1] * boost, wait, M[2]) && /winner|point|match/.test(moment) && moment !== 'gamepoint') S.clap(moment === 'match');
      },
      clap(big) {
        const t = ac.currentTime, n = big ? 200 : 75, len = big ? 3.2 : 1.5;
        for (let i = 0; i < n; i++) { const d = Math.random() ** 1.4 * len; hiss(bus(r(-8, 8), 0.9), t + 0.12 + d, 'bandpass', r(900, 2100), 1.4, r(0.04, 0.13) * (1 - d / len * 0.7), 0.022); }
        hiss(bus(0, 0.6), t + 0.05, 'bandpass', 620, 0.8, big ? 0.13 : 0.06, len * 0.8, 0.25, 480);
      },
      click() { tone(bus(0, 0.1), ac.currentTime, 900, 0.1, 0.03, 700); },
    };
    if (!given && Ctx) setTimeout(load, 600); // get the recordings ready while the menu is open
    const api = { start, setVolume(k, v) { vol[k] = v; if (mix[k]) mix[k].gain.setTargetAtTime(v / 75, ac.currentTime, 0.03); }, get ready() { return ready; }, starts() { return Object.fromEntries(Object.entries(rec).map(([k, q]) => [k, q.at])); }, setMuted(m) { muted = m; if (out) out.gain.value = m ? 0 : 3.2; }, suspend() { if (ac && ac.suspend) ac.suspend().catch(() => {}); }, get muted() { return muted; } };
    for (const k in S) api[k] = (...a) => { if (out && !muted && (given || ac.state === 'running')) S[k](...a); };
    return api;
  }
  root.Sound = { create };
})(window);
