/* Draws a simulation state in 3D. Only reads it, never changes it. */
(function (root) {
  const { Sim, Athlete, THREE } = root, { C, PHASE } = Sim;
  const ARENAS = {
    blue: { court: '#12b2dc', tram: '#0c93c4', edge: '#0a5f96', wall: '#0b5f8d', glow: '#7fd4ff' },
    clay: { court: '#f0561d', tram: '#cf4312', edge: '#8c2b0c', wall: '#125a86', glow: '#ffb68a' },
    green: { court: '#86b81a', tram: '#6c9a12', edge: '#3c640f', wall: '#7a3120', glow: '#dff29a' },
  };
  const INKS = ['#c6ee1c', '#ffb21f'], INK = { clear: '#9be6ff', lift: '#9be6ff', drive: '#ffdc3c', drop: '#d4ff2e', net: '#d4ff2e', serve: '#ffffff' }, WORD = { clear: 'Clear', lift: 'Lift', drive: 'Drive', drop: 'Drop', net: 'Net shot', serve: 'Serve' };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), V = (x, y, z) => new THREE.Vector3(x, y, z);
  const rng = a => () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; };

  function create(canvas, ui) {
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches, coarse = matchMedia('(pointer: coarse)').matches;
    const gl = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }); gl.shadowMap.enabled = true; gl.shadowMap.type = THREE.PCFSoftShadowMap;
    const scene = new THREE.Scene(); scene.background = new THREE.Color('#060912'); scene.fog = new THREE.Fog('#070c18', 30, 85);
    let W = 1, H = 1, pitch = 35, // camera tilt in degrees
      arena = 'blue', cast = [0, 3], views = [0], court = new THREE.Group(), actors = [Athlete.animator(), Athlete.animator()];
    const cams = [0, 1].map(() => new THREE.PerspectiveCamera(42, 1, 0.3, 90)), rigs = [{ x: 0, z: 0 }, { x: 0, z: 0 }], fits = [null, null]; let bodies;

    // ---- Light
    scene.add(new THREE.HemisphereLight('#dcecff', '#28406a', 1.45));
    const sun = new THREE.DirectionalLight('#fff3dd', 2.5); sun.position.set(-5, 15, 6); sun.castShadow = true; sun.shadow.mapSize.set(coarse ? 1024 : 2048, coarse ? 1024 : 2048);
    Object.assign(sun.shadow.camera, { left: -12, right: 12, top: 8.5, bottom: -8.5, near: 2, far: 30 }); sun.shadow.bias = -0.0006; sun.shadow.radius = 4; scene.add(sun);
    const rim = new THREE.DirectionalLight('#8fc8ff', 0.9); rim.position.set(9, 7, -8); scene.add(rim);

    // ---- Building blocks
    const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, flatShading: true, ...o }), basic = (color, o = {}) => new THREE.MeshBasicMaterial({ color, ...o });
    const soft = o => ({ transparent: true, depthWrite: false, ...o }), add = o => soft({ blending: THREE.AdditiveBlending, fog: false, ...o });
    const box = (g, w, h, d, x, y, z, m) => { const e = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); e.position.set(x, y, z); e.receiveShadow = true; g.add(e); return e; };
    const flat = (g, w, d, x, y, z, m) => { const e = new THREE.Mesh(new THREE.PlaneGeometry(w, d), m); e.rotation.x = -Math.PI / 2; e.position.set(x, y, z); e.receiveShadow = true; g.add(e); return e; };
    const paint = (w, h, f) => { const e = document.createElement('canvas'); e.width = w; e.height = h; f(e.getContext('2d'), w, h); const t = new THREE.CanvasTexture(e); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
    const glow = paint(128, 128, (c, w) => { const g = c.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, '#fff'); g.addColorStop(0.3, 'rgba(255,255,255,.55)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(0, 0, w, w); });
    const halo = paint(256, 256, c => { c.strokeStyle = '#fff'; c.lineWidth = 16; c.beginPath(); c.arc(128, 128, 112, 0, 7); c.stroke(); });
    const dot = paint(64, 64, c => { c.fillStyle = '#fff'; c.beginPath(); c.arc(32, 32, 28, 0, 7); c.fill(); });
    let led, posts, spots = [], paints = [], crowd = [], ends = {}, cheer = 0; // ends[-1] and ends[1]: everything behind each baseline, hidden when the camera is there

    function ledText(c, word, back = '#0b0c12', ink = '#ffa51f') { c.fillStyle = back; c.fillRect(0, 0, 1024, 64); c.fillStyle = ink; c.font = '400 46px Anton,Impact,sans-serif'; c.textBaseline = 'middle'; const n = word === 'FEATHER SMASH' ? 3 : 2; for (let i = 0; i < n; i++) c.fillText(word, i * 1024 / n + 26, 35, 1024 / n - 40); c.fillStyle = 'rgba(0,0,0,.24)'; for (let y = 0; y < 64; y += 4) c.fillRect(0, y, 1024, 1); }
    // The ad boards carry the news: smash speed, saves, points. Then they go back to the sponsor
    let news = 0, shownWord = ''; const boards = (word, back, ink) => { if (!led || word === shownWord) return; shownWord = word; ledText(led.image.getContext('2d'), word, back, ink); led.needsUpdate = true; };
    const idle = () => wild >= 3 ? boards('WHAT A RALLY!', '#ff4a1c', '#ffffff') : boards('FEATHER SMASH'); const flashNews = (word, back, ink, time = 2) => { boards(word, back, ink); news = time; };

    // A TV on a stand beside the court, one for each player's view, with the score and the umpire's calls
    const tvs = new THREE.Group(); scene.add(tvs); const tvMap = paint(640, 360, () => {}); let tvKey = '', call = null;
    const TV = [0, 1].map(i => {
      const g = new THREE.Group(), dark = std('#141824', { roughness: 0.4 }), put = (w, h, d, x, y, z, m = dark) => { const e = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); e.position.set(x, y, z); e.castShadow = true; g.add(e); return e; };
      put(2.72, 1.6, 0.1, 0, 1.92, -0.06); const p = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.4625), basic('#ffffff', { map: tvMap, fog: false })); p.position.set(0, 1.92, 0); g.add(p);
      for (const x of [-0.42, 0.42]) { put(0.07, 1.2, 0.07, x, 0.6, -0.1); put(0.09, 0.07, 1, x, 0.07, -0.05); } put(0.9, 0.06, 0.06, 0, 0.42, -0.1); tvs.add(g); return g;
    });
    function placeTVs(as) { // beside the court when there is room in the picture, else behind the far baseline
      TV.forEach((g, i) => { const d = i ? -1 : 1, wide = as > 1.3; g.visible = views.includes(i); if (wide) { g.position.set(d * 2.7, 0, d * 5.75); g.rotation.y = d > 0 ? -Math.PI / 2 - 0.22 : Math.PI / 2 - 0.22; g.scale.setScalar(coarse ? 1.4 : 1.12); } else { g.position.set(d * (as < 0.8 ? 10 : 9.7), 0.75, 0); g.rotation.y = -d * Math.PI / 2; g.scale.setScalar(as < 0.8 ? 1.45 : 1); } });
    }
    function drawTV(s) {
      const n = cast.map(i => Athlete.CAST[i].name.toUpperCase()), key = [s.score, s.server, n, call && call.text, call && call.sub].join(); if (key === tvKey) return; tvKey = key; const c = tvMap.image.getContext('2d'), F = 'Anton,Impact,sans-serif'; c.fillStyle = '#0a1020'; c.fillRect(0, 0, 640, 360); c.textBaseline = 'middle';
      [0, 1].forEach(i => { const y = 14 + i * 126; c.fillStyle = INKS[i]; c.fillRect(14, y, 430, 114); c.fillStyle = '#ffffff'; c.fillRect(452, y, 174, 114); c.fillStyle = '#0c1020'; c.textAlign = 'left'; c.font = `400 78px ${F}`; c.fillText(n[i], 34, y + 62, 330); c.textAlign = 'center'; c.font = `400 108px ${F}`; c.fillText(s.score[i], 539, y + 64); if (s.server === i) { c.beginPath(); c.arc(410, y + 57, 13, 0, 7); c.fill(); } });
      c.fillStyle = call ? '#ffffff' : '#8ea0c8'; c.textAlign = 'center'; c.font = `400 ${call ? 62 : 44}px ${F}`; c.fillText(call ? (call.sub || call.text).toUpperCase() : 'FIRST TO ' + s.target, 320, 312, 610); tvMap.needsUpdate = true;
    }
    // How wild the crowd is during a rally with several dive saves (0 = normal)
    let wild = 0; function hype(n) { if (n === wild) return; const was = wild >= 3; wild = n; if (n > 1) cheer = Math.max(cheer, [0, 0, 0.7, 1.4, 2.5][Math.min(4, n)]); if ((n >= 3) !== was && !news) idle(); }

    // ---- Court and hall
    function build() {
      scene.remove(court); { const keep = new Set([UNIT, SEAT, ...Object.values(PERSON)]); court.traverse(o => { if (o.geometry && !keep.has(o.geometry)) o.geometry.dispose(); if (o.isInstancedMesh) o.dispose(); if (o.material) o.material.dispose(); }); for (const t of [led, ...spots, ...paints]) if (t) t.dispose(); paints = []; } court = new THREE.Group(); scene.add(court); const A = ARENAS[arena], r = rng(91), g = court;
      flat(g, 120, 90, 0, -0.05, 0, std('#0b1020')); flat(g, 20.8, 14, 0, -0.03, 0, std(A.edge, { roughness: 0.9 }));
      flat(g, 17.4, 9.2, 0, -0.012, 0, std(A.edge, { roughness: 0.7 })).material.color.lerp(new THREE.Color('#ffffff'), 0.03);
      // Court surface: a jittered mesh of facets, each a slightly different shade
      const nx = 18, nz = 9, P = [], col = [], pts = [], base = new THREE.Color(A.court), tram = new THREE.Color(A.tram);
      for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) pts.push([-C.HALF + 2 * C.HALF * i / nx + (i % nx ? (r() - 0.5) * 0.5 : 0), -C.WIDE + 2 * C.WIDE * j / nz + (j % nz ? (r() - 0.5) * 0.4 : 0)]);
      const face = (a, b, c, k) => { const s = 0.94 + r() * 0.13; [a, b, c].forEach(q => { P.push(q[0], 0, q[1]); col.push(k.r * s, k.g * s, k.b * s); }); };
      for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) { const a = pts[i * (nz + 1) + j], b = pts[i * (nz + 1) + j + 1], c = pts[(i + 1) * (nz + 1) + j], d = pts[(i + 1) * (nz + 1) + j + 1]; if (r() < 0.5) { face(a, b, c, base); face(b, d, c, base); } else { face(a, b, d, base); face(a, d, c, base); } }
      for (const s of [-1, 1]) for (let i = 0; i < 12; i++) { const x0 = -C.HALF + 2 * C.HALF * i / 12, x1 = x0 + 2 * C.HALF / 12, a = [x0, s * C.WIDE], b = [x1, s * C.WIDE], c = [x0, s * C.OUTER], d = [x1, s * C.OUTER]; if (s > 0) { face(a, c, b, tram); face(c, d, b, tram); } else { face(a, b, c, tram); face(c, b, d, tram); } }
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); geo.computeVertexNormals();
      const surf = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.34, metalness: 0.02, envMap: sheen, envMapIntensity: 0.55 })); surf.receiveShadow = true; g.add(surf);
      const white = std('#ffffff', { roughness: 0.6, flatShading: false }), L = C.LINE; const line = (w, d, x, z) => flat(g, w, d, x, 0.006, z, white);
      for (const z of [-C.OUTER, -C.WIDE, C.WIDE, C.OUTER]) line(2 * C.HALF + L, L, 0, z); for (const x of [-C.HALF, -C.LONG, -C.SERVICE, C.SERVICE, C.LONG, C.HALF]) line(L, 2 * C.OUTER, x, 0); for (const s of [-1, 1]) line(C.HALF - C.SERVICE, L, s * (C.HALF + C.SERVICE) / 2, 0);
      // Pools of light on the floor
      for (const [x, z] of [[-4.5, 0], [4.5, 0]]) flat(g, 9, 7.5, x, 0.009, z, basic(A.glow, add({ map: glow, opacity: 0.13 })));

      // Barrier with running text
      const hx = 10.3, hz = 6.9, wall = std(A.wall), cap = std('#e9f4ff', { roughness: 0.5 }); led = paint(1024, 64, c => ledText(c, 'FEATHER SMASH')); shownWord = 'FEATHER SMASH'; news = 0; led.wrapS = THREE.RepeatWrapping;
      for (const s of [-1, 1]) {
        box(g, hx * 2 + 0.3, 0.95, 0.16, 0, 0.47, s * hz, wall); box(g, hx * 2 + 0.36, 0.06, 0.22, 0, 0.97, s * hz, cap); box(g, 0.16, 0.95, hz * 2, s * hx, 0.47, 0, wall); box(g, 0.22, 0.06, hz * 2 + 0.2, s * hx, 0.97, 0, cap);
        for (const x of [-5.4, 0, 5.4]) { const e = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 0.5), basic('#ffffff', { map: led })); e.position.set(x, 0.5, s * (hz - 0.09)); e.rotation.y = s > 0 ? Math.PI : 0; g.add(e); }
        for (const z of [-2.9, 2.9]) { const e = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 0.5), basic('#ffffff', { map: led })); e.position.set(s * (hx - 0.09), 0.5, z); e.rotation.y = -s * Math.PI / 2; g.add(e); }
      }

      stadium(g, A, hx, hz, r);
      // Net
      posts = new THREE.Group(); g.add(posts); const post = shiny('#2a3040', 0.3, 0.8); for (const s of [-1, 1]) { const e = box(posts, 0.06, C.NET + 0.02, 0.06, 0, (C.NET + 0.02) / 2, s * (C.OUTER + 0.03), post); e.castShadow = true; box(posts, 0.42, 0.05, 0.24, 0, 0.025, s * (C.OUTER + 0.07), post); }
    }

    /* ---- The arena: two tiers of seats, crowd, screens, lights, officials.
     * Repeated things are instanced, so thousands of them cost a handful of draw calls.
     * Everything behind a baseline goes in ends[side], hidden when a camera stands there. */
    let arms = [], fine = [];
    const merge = L => { // join simple geometries into one
      const P = [], N = []; for (const q of L) { const t = q.index ? q.toNonIndexed() : q; P.push(...t.attributes.position.array); N.push(...t.attributes.normal.array); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); return g; };
    const at = (g, x, y, z, rx = 0, ry = 0, rz = 0) => { g.rotateX(rx); g.rotateY(ry); g.rotateZ(rz); g.translate(x, y, z); return g; }, bx = (w, h, d, x, y, z, rx = 0) => at(new THREE.BoxGeometry(w, h, d), x, y, z, rx), rod = (r0, r1, h, x, y, z, rx = 0, rz = 0, n = 5) => at(new THREE.CylinderGeometry(r0, r1, h, n, 1), x, y, z, rx, 0, rz);
    const torso = merge([new THREE.CylinderGeometry(0.2, 0.155, 0.34, 8).scale(1, 1, 0.68).translate(0, 0.4, 0), new THREE.CylinderGeometry(0.09, 0.2, 0.1, 8).scale(1, 1, 0.7).translate(0, 0.62, 0), new THREE.CylinderGeometry(0.155, 0.17, 0.2, 8).scale(1, 1, 0.75).translate(0, 0.14, 0)]);
    const PERSON = {
      shirt: torso, legs: merge([bx(0.13, 0.13, 0.44, -0.09, 0.07, 0.2), bx(0.13, 0.13, 0.44, 0.09, 0.07, 0.2), bx(0.11, 0.4, 0.12, -0.09, -0.14, 0.38), bx(0.11, 0.4, 0.12, 0.09, -0.14, 0.38)]),
      skin: merge([new THREE.IcosahedronGeometry(0.115, 1).scale(0.92, 1.15, 1).translate(0, 0.8, 0.01), rod(0.05, 0.055, 0.1, 0, 0.67, 0)]),
      hair: merge([new THREE.SphereGeometry(0.128, 8, 4, 0, 7, 0, 1.6).rotateX(-0.5).scale(0.97, 1.12, 1.02).translate(0, 0.815, -0.012)]),
      down: merge([rod(0.042, 0.05, 0.3, -0.215, 0.43, 0.05, 0.25, -0.1), rod(0.036, 0.04, 0.28, -0.16, 0.24, 0.19, 1.2, 0.25), rod(0.042, 0.05, 0.3, 0.215, 0.43, 0.05, 0.25, 0.1), rod(0.036, 0.04, 0.28, 0.16, 0.24, 0.19, 1.2, -0.25)]),
      up: merge([rod(0.038, 0.05, 0.32, -0.27, 0.68, 0.03, 0.15, 0.42), rod(0.03, 0.038, 0.3, -0.3, 0.95, 0.07, 0.1, -0.1), rod(0.038, 0.05, 0.32, 0.27, 0.68, 0.03, 0.15, -0.42), rod(0.03, 0.038, 0.3, 0.3, 0.95, 0.07, 0.1, 0.1)]),
    };
    const SEAT = merge([bx(0.46, 0.06, 0.4, 0, 0.0, 0.04), bx(0.46, 0.44, 0.05, 0, 0.24, -0.18, -0.12), bx(0.06, 0.3, 0.3, 0, -0.17, 0)]), UNIT = new THREE.BoxGeometry(1, 1, 1);

    // Soft reflections of the light rigs on the floor, posts and rails
    const sheen = (() => { const S = new THREE.Scene(), P = new THREE.PMREMGenerator(gl); S.background = new THREE.Color('#0b1424'); for (const [x, y, z, w, d, k] of [[0, 9, -7, 18, 1.2, 7], [0, 9, 7, 18, 1.2, 7], [-8, 9, 0, 1.2, 10, 5], [8, 9, 0, 1.2, 10, 5]]) { const m = new THREE.Mesh(UNIT, new THREE.MeshBasicMaterial({ color: new THREE.Color(k, k, k * 1.05), side: THREE.DoubleSide })); m.scale.set(w, 0.1, d); m.position.set(x, y, z); S.add(m); } const t = P.fromScene(S, 0.03).texture; P.dispose(); return t; })();
    const shiny = (color, rough = 0.35, metal = 0.6) => std(color, { roughness: rough, metalness: metal, envMap: sheen, envMapIntensity: 0.9 });

    function scoreTexture() { const e = document.createElement('canvas'); e.width = 1024; e.height = 448; const t = new THREE.CanvasTexture(e); t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; return { c: e.getContext('2d'), t, key: '' }; }
    const board = scoreTexture();
    function drawBoard(s, call) { // the big screens show the real score
      const n = cast.map(i => Athlete.CAST[i]), key = s ? s.score.join() + s.server + cast.join() + call : 'idle' + cast.join(); if (key === board.key) return; board.key = key; const c = board.c, F = 'Anton,Impact,sans-serif'; c.fillStyle = '#060a14'; c.fillRect(0, 0, 1024, 448); c.textBaseline = 'middle';
      if (call) { c.fillStyle = '#ff5a2c'; c.fillRect(0, 0, 1024, 448); c.fillStyle = '#fff'; c.textAlign = 'center'; c.font = `400 230px ${F}`; c.fillText(call, 512, 238, 960); }
      else { c.fillStyle = '#ffa51f'; c.textAlign = 'center'; c.font = `400 50px ${F}`; c.fillText('FEATHER SMASH OPEN', 512, 46); [0, 1].forEach(i => { const y = 92 + i * 176; c.fillStyle = INKS[i]; c.fillRect(24, y, 740, 160); c.fillStyle = '#fff'; c.fillRect(780, y, 220, 160); c.fillStyle = '#0c1020'; c.textAlign = 'left'; c.font = `400 104px ${F}`; c.fillText(n[i].name.toUpperCase(), 64, y + 86); c.textAlign = 'center'; c.font = `400 136px ${F}`; c.fillText(s ? s.score[i] : 0, 890, y + 88); if (s && s.server === i) { c.beginPath(); c.arc(710, y + 80, 18, 0, 7); c.fill(); } }); }
      c.fillStyle = 'rgba(0,0,0,.16)'; for (let y = 0; y < 448; y += 4) c.fillRect(0, y, 1024, 1); board.t.needsUpdate = true;
    }

    function stadium(g, A, hx, hz, r) {
      ends = { '-1': new THREE.Group(), 1: new THREE.Group() }; g.add(ends[-1], ends[1]); arms = []; fine = []; spots = [];
      const home = s => s ? ends[s] : g, blocks = { 0: [], '-1': [], 1: [] }, dummy = new THREE.Object3D(), few = coarse ? 0.5 : 0.9;
      const put = (e, w, h, d, x, y, z, k) => blocks[e].push([w, h, d, x, y, z, k]);
      crowd = []; const blocksOf = new Map(); // stands are cut into blocks about 11 m long: a block that is off screen costs nothing
      const block = (x, z, end, high, phase) => { const k = [end, high, end ? 0 : Math.sign(z), end ? Math.floor(z / 11 + 0.5) : Math.floor(x / 11 + 0.5), phase].join(); let q = blocksOf.get(k); if (!q) { q = { end, high, g: new THREE.Group(), m: [], c: [], seats: [] }; blocksOf.set(k, q); crowd.push(q); } return q; };
      const team = [['#c9d64a', '#7d9c2a', '#dfe6d2'], ['#d8923a', '#b5582c', '#ecd9bd']], shirts = ['#5b6f97', '#93564f', '#4b7c86', '#8d8558', '#73587f', '#c3cad6', '#3f5f8f', '#2f3a52', '#8b2f3a', '#d7dbe2'], skins = ['#e0ab8b', '#b97f5b', '#80513a', '#f0c6a6', '#5f3b2b'], hairs = ['#1c1512', '#4a3220', '#8a5a2a', '#15151b', '#c49a5a', '#6e6a68'], trousers = ['#27304a', '#3a3f4d', '#5a4a3c', '#1b1f2b'], any = L => L[r() * L.length | 0];
      const dim = (hex, k) => new THREE.Color(hex).multiplyScalar(k);
      // One seat, usually with somebody in it. Light falls off toward the back rows
      const place = (x, y, z, ry, end, lit, high) => {
        dummy.position.set(x, y, z); dummy.rotation.set(0, ry, 0); dummy.scale.setScalar(1); dummy.updateMatrix(); block(x, z, end, high, 0).seats.push([dummy.matrix.clone(), lit]); if (r() > few) return;
        const q = block(x, z, end, high, high ? 0 : r() * 2 | 0); dummy.rotation.y = ry + (r() - 0.5) * 0.5; dummy.scale.set(0.94 + r() * 0.16, 0.92 + r() * 0.2, 0.96 + r() * 0.1); dummy.position.y += 0.05; dummy.updateMatrix();
        q.m.push(dummy.matrix.clone()); q.c.push({ shirt: dim(r() < 0.4 ? any(team[x < 0 ? 0 : 1]) : any(shirts), lit), skin: dim(any(skins), lit), hair: dim(any(hairs), lit), legs: dim(any(trousers), lit), up: r() });
      };
      const concrete = '#2a3450', riser = '#1b233a', aisle = u => Math.abs(((u + 300) % 6.4) - 3.2) < 0.55; // a stairway every 6.4 m
      const tier = (k0, rows, y0, rise, run, oz0, ox0, high) => { for (let k = 0; k < rows; k++) {
        const y = y0 + k * rise, oz = oz0 + k * run, ox = ox0 + k * run, lit = Math.max(0.3, (high ? 0.6 : 0.98) - k * (high ? 0.055 : 0.07));
        for (const s of [-1, 1]) {
          put(0, ox * 2 + run, y, run, 0, y / 2, s * oz, concrete); put(0, ox * 2, 0.05, 0.05, 0, y + 0.01, s * (oz - run / 2 + 0.02), '#6c7ca5'); put(s, run, y, oz * 2, s * ox, y / 2, 0, concrete); put(s, 0.05, 0.05, oz * 2, s * (ox - run / 2 + 0.02), y + 0.01, 0, '#6c7ca5');
          for (let x = -ox + 0.7; x < ox - 0.5; x += 0.56) if (aisle(x)) { if (Math.abs(((x + 300) % 6.4) - 3.2) < 0.29) { put(0, 1, rise / 2, run / 2, x, y + rise / 4, s * (oz + run / 4), '#46557d'); } } else place(x, y + 0.36, s * (oz + 0.12), s > 0 ? Math.PI : 0, 0, lit, high);
          for (let z = -oz + 1.5; z < oz - 1.3; z += 0.56) if (aisle(z)) { if (Math.abs(((z + 300) % 6.4) - 3.2) < 0.29) put(s, run / 2, rise / 2, 1, s * (ox + run / 4), y + rise / 4, z, '#46557d'); } else place(s * (ox + 0.12), y + 0.36, z, -s * Math.PI / 2, s, lit, high);
        } } };
      tier(0, 6, 0.55, 0.46, 0.92, hz + 1.5, hx + 1.5, false);
      // Concourse: dark band with a ribbon screen, doorways and a rail, then the upper tier
      const cz = hz + 7.35, cx = hx + 7.35, top = 5.1; for (const s of [-1, 1]) {
        put(0, cx * 2 + 1, top, 0.7, 0, top / 2, s * cz, riser); put(s, 0.7, top, cz * 2, s * cx, top / 2, 0, riser);
        const strip = (w, e, x, z, ry) => { const t = led.clone(); t.needsUpdate = true; t.repeat.set(w / 9.4, 1); const m = new THREE.Mesh(new THREE.PlaneGeometry(w, 0.62), basic('#ffffff', { map: t })); m.position.set(x, top - 0.45, z); m.rotation.y = ry; home(e).add(m); spots.push(t); };
        strip(cx * 2, 0, 0, s * (cz - 0.36), s > 0 ? Math.PI : 0); strip(cz * 2, s, s * (cx - 0.36), 0, -s * Math.PI / 2);
        for (let u = -12.8; u < 13; u += 6.4) { put(0, 1.5, 1.15, 0.1, u, 3.75, s * (cz - 0.36), '#ffcf8a'); put(0, 1.3, 1.05, 0.12, u, 3.7, s * (cz - 0.37), '#3a2c22'); if (Math.abs(u) < 11) { put(s, 0.1, 1.15, 1.5, s * (cx - 0.36), 3.75, u, '#ffcf8a'); put(s, 0.12, 1.05, 1.3, s * (cx - 0.37), 3.7, u, '#3a2c22'); } }
      }
      tier(6, 6, top + 0.2, 0.62, 0.92, cz + 0.8, cx + 0.8, true);
      // Back wall with lit boxes
      const bz = cz + 6.6, bxx = cx + 6.6, bh = 12.5; for (const s of [-1, 1]) { put(0, bxx * 2, bh, 0.4, 0, bh / 2, s * bz, '#10172a'); put(s, 0.4, bh, bz * 2, s * bxx, bh / 2, 0, '#10172a'); for (let u = -bxx + 2; u < bxx - 1; u += 2.6) put(0, 2.2, 0.8, 0.1, u, 9.9, s * (bz - 0.22), r() < 0.6 ? '#f1c98a' : '#3b5a86'); for (let u = -bz + 2; u < bz - 1; u += 2.6) if (Math.abs(u) > 6.2) put(s, 0.1, 0.8, 2.2, s * (bxx - 0.22), 9.9, u, r() < 0.6 ? '#f1c98a' : '#3b5a86'); }

      // Rails: along the front of each tier
      const steel = shiny('#c4d0e4'), glass = new THREE.MeshStandardMaterial({ color: '#9fd0f0', transparent: true, opacity: 0.16, roughness: 0.1, envMap: sheen, depthWrite: false }), rail = (e, w, d, x, y, z, m) => { const q = new THREE.Mesh(UNIT, m); q.scale.set(w, m === glass ? 0.6 : 0.05, d); q.position.set(x, y, z); home(e).add(q); };
      for (const s of [-1, 1]) for (const [z, x, y] of [[hz + 0.95, hx + 0.95, 1.05], [cz - 0.2, cx - 0.2, top + 0.42]]) { rail(0, x * 2, 0.05, 0, y + 0.32, s * z, steel); rail(s, 0.05, z * 2, s * x, y + 0.32, 0, steel); if (y > 2) { rail(0, x * 2, 0.02, 0, y, s * z, glass); rail(s, 0.02, z * 2, s * x, y, 0, glass); } }

      // Big screens above both ends
      for (const s of [-1, 1]) { const m = new THREE.Mesh(new THREE.PlaneGeometry(11.4, 5), basic('#ffffff', { map: board.t, fog: false })); m.position.set(s * (bxx - 1.1), 10.1, 0); m.rotation.y = -s * Math.PI / 2; m.rotation.order = 'YXZ'; m.rotation.x = 0.1; ends[s].add(m); put(s, 0.5, 5.5, 12, s * (bxx - 0.75), 10.1, 0, '#05070d'); }
      // Flags along the upper tier
      const fc = ['#c23b3b', '#e8e6df', '#2c5fb3', '#e3b32a', '#2f8a56', '#6fb1d8', '#d9722b', '#2b3040']; const flag = (e, x, y, z, ry) => { const L = [0, 1, 2].map(() => any(fc)), up = r() < 0.5; L.forEach((k, j) => { const a = up ? (j - 1) * 0.42 : 0; put(e, ry ? 0.03 : up ? 0.42 : 1.26, up ? 0.78 : 0.26, ry ? (up ? 0.42 : 1.26) : 0.03, x + (ry ? 0 : a), y + (up ? 0 : (1 - j) * 0.26), z + (ry ? a : 0), k); }); };
      for (const s of [-1, 1]) { for (let u = -15; u <= 15; u += 3) flag(0, u, top + 0.28, s * (cz - 0.5), 0); for (let u = -10.5; u <= 10.5; u += 3) flag(s, s * (cx - 0.5), top + 0.28, u, 1); }

      // Light rigs: lattice trusses with lamp heads, over the stands so they never hide the court
      const metal = shiny('#8593ad', 0.45, 0.7), beam = (e, a, b, w) => { const q = new THREE.Mesh(UNIT, metal), d = V(...b).sub(V(...a)); q.scale.set(w, w, d.length()); q.position.copy(V(...a)).addScaledVector(d, 0.5); q.lookAt(home(e).localToWorld(V(...b))); home(e).add(q); return q; };
      const lampG = new THREE.CylinderGeometry(0.26, 0.2, 0.3, 10), lamps = { 0: [], '-1': [], 1: [] }; const rig = (e, x0, z0, x1, z1) => {
        const y = 13.2, n = 12, P = t => [x0 + (x1 - x0) * t, y, z0 + (z1 - z0) * t]; for (const [a, b] of [[0, 0], [0, 0.7]]) beam(e, [x0, y + b, z0], [x1, y + b, z1], 0.09); const L = [];
        for (let i = 0; i < n; i++) { const p = P(i / n), q = P((i + 1) / n), m = P((i + 0.5) / n); L.push([p, [m[0], y + 0.7, m[2]]], [[m[0], y + 0.7, m[2]], q]); lamps[e].push(m); }
        const im = new THREE.InstancedMesh(UNIT, metal, L.length); L.forEach(([a, b], i) => { const d = V(...b).sub(V(...a)); dummy.position.copy(V(...a)).addScaledVector(d, 0.5); dummy.scale.set(0.045, 0.045, d.length()); dummy.lookAt(V(...b)); dummy.updateMatrix(); im.setMatrixAt(i, dummy.matrix); }); home(e).add(im); dummy.rotation.set(0, 0, 0); };
      for (const s of [-1, 1]) { rig(0, -13, s * 12.5, 13, s * 12.5); rig(s, s * 16, -9, s * 16, 9); }
      for (const e in lamps) { const L = lamps[e]; if (!L.length) continue; const im = new THREE.InstancedMesh(lampG, basic('#fffdf2', { fog: false }), L.length), pts = new THREE.BufferGeometry(); L.forEach((p, i) => { dummy.position.set(p[0], p[1] - 0.2, p[2]); dummy.scale.setScalar(1); dummy.rotation.set(0, 0, 0); dummy.updateMatrix(); im.setMatrixAt(i, dummy.matrix); }); home(+e).add(im); pts.setAttribute('position', new THREE.Float32BufferAttribute(L.flatMap(p => [p[0], p[1] - 0.35, p[2]]), 3)); home(+e).add(new THREE.Points(pts, new THREE.PointsMaterial(add({ map: glow, color: A.glow, size: 2.6, opacity: 0.5 })))); }

      // ---- Around the court: officials, benches, photographers, painted logos
      const sit = (e, x, y, z, ry, shirt, legs = '#1b1f2b') => { const o = new THREE.Group(); o.position.set(x, y, z); o.rotation.y = ry; const c = { shirt, legs, skin: any(skins), hair: any(hairs), down: shirt }; for (const k in c) { const m = new THREE.Mesh(PERSON[k], std(c[k])); m.castShadow = k === 'shirt' || k === 'legs'; o.add(m); } home(e).add(o); };
      const uz = -(C.OUTER + 1.25); for (const [w, h, d, x, y, z, k] of [[0.62, 0.07, 0.6, 0, 1.42, uz, '#1d2740'], [0.62, 0.6, 0.06, 0, 1.75, uz - 0.3, '#1d2740'], [0.6, 0.06, 0.3, 0, 0.98, uz + 0.42, '#c4d0e4'], [0.72, 0.05, 0.26, 0, 1.86, uz + 0.42, '#e9f4ff']]) box(g, w, h, d, x, y, z, std(k)).castShadow = true;
      for (const a of [-1, 1]) for (const b of [-1, 1]) { const q = beam(0, [a * 0.44, 0, uz + b * 0.44], [a * 0.27, 1.42, uz + b * 0.25], 0.05); q.castShadow = true; } sit(0, 0, 1.5, uz, 0, '#1c3f7a'); box(g, 0.5, 0.45, 0.5, 0, 0.22, C.OUTER + 1.25, std('#1d2740')).castShadow = true; sit(0, 0, 0.5, C.OUTER + 1.25, Math.PI, '#1c3f7a');
      for (const s of [-1, 1]) for (const z of [-C.OUTER, -1.2, 1.2, C.OUTER]) { box(ends[s], 0.46, 0.42, 0.46, s * (hx - 0.75), 0.21, z, std('#22304f')).castShadow = true; sit(s, s * (hx - 0.75), 0.47, z, -s * Math.PI / 2, '#c33b34'); }
      for (const s of [-1, 1]) { const x = s * 3, z = -(hz - 0.75); box(g, 1.7, 0.08, 0.42, x, 0.44, z, std('#e9eef8')).castShadow = true; for (const q of [-0.7, 0.7]) box(g, 0.08, 0.42, 0.38, x + q, 0.21, z, std('#55617d')); const bag = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.62, 3, 8), std(INKS[s < 0 ? 0 : 1])); bag.rotation.z = Math.PI / 2; bag.position.set(x - 0.3, 0.64, z); bag.castShadow = true; g.add(bag); for (const q of [0.42, 0.56]) { const b = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.2, 7), std(q > 0.5 ? '#6fd0ff' : '#ffffff')); b.position.set(x + q, 0.58, z); g.add(b); } box(g, 0.5, 0.3, 0.4, x + s * 1.35, 0.15, z, std('#2f7df0')).castShadow = true; }
      for (const x of [-6.2, -5.1, 5.1, 6.2]) { sit(0, x, 0.3, hz - 0.65, Math.PI, '#262c3a'); box(g, 0.2, 0.15, 0.28, x, 0.98, hz - 0.95, std('#0d0f15')); }
      const mark = paint(1024, 160, (c, w, h) => { c.fillStyle = '#fff'; c.font = '400 128px Anton,Impact,sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('FEATHER SMASH', w / 2, h / 2 + 8); }); paints.push(mark); for (const s of [-1, 1]) { const m = flat(g, 3.8, 0.6, s * (C.HALF + 0.85), 0.004, 0, basic('#ffffff', soft({ map: mark, opacity: 0.5 }))); m.rotation.z = -Math.PI / 2; for (const x of [-4.4, 4.4]) flat(g, 3.8, 0.6, x, 0.004, s * (C.OUTER + 0.72), basic('#ffffff', soft({ map: mark, opacity: 0.32 }))).rotation.z = s > 0 ? 0 : 0; }

      // ---- Turn the lists into instanced meshes
      const inst = (e, geo, mat, n, f) => { if (!n) return null; const m = new THREE.InstancedMesh(geo, mat, n); for (let i = 0; i < n; i++) f(m, i); home(e).add(m); return m; }, tc2 = new THREE.Color();
      for (const e of [0, -1, 1]) {
        inst(e, UNIT, std('#ffffff', { roughness: 0.9 }), blocks[e].length, (m, i) => { const [w, h, d, x, y, z, k] = blocks[e][i]; dummy.position.set(x, y, z); dummy.rotation.set(0, 0, 0); dummy.scale.set(w, h, d); dummy.updateMatrix(); m.setMatrixAt(i, dummy.matrix); m.setColorAt(i, tc2.set(k)); }).receiveShadow = false;
      }
      const seatM = std('#ffffff', { roughness: 0.5 }), seatC = new THREE.Color(A.wall).lerp(new THREE.Color('#ffffff'), 0.12); for (const q of crowd) { const m = inst(q.end, SEAT, seatM, q.seats.length, (m, i) => { m.setMatrixAt(i, q.seats[i][0]); m.setColorAt(i, tc2.copy(seatC).multiplyScalar(q.seats[i][1])); }); if (m && q.high) fine.push(m); }
      for (const q of crowd) {
        const n = q.m.length, mat = std('#c3cbe0', { roughness: 0.95 }), part = (k, col, L) => { const m = new THREE.InstancedMesh(PERSON[k], mat, L.length); L.forEach((i, j) => { m.setMatrixAt(j, q.m[i]); m.setColorAt(j, q.c[i][col]); }); q.g.add(m); return m; }, all = [...Array(n).keys()]; if (!n) continue;
        part('shirt', 'shirt', all); part('skin', 'skin', all); part('hair', 'hair', all); part('legs', 'legs', all); const calm1 = all.filter(i => q.c[i].up > 0.1), always = all.filter(i => q.c[i].up <= 0.1), excited = all.filter(i => q.c[i].up <= 0.72);
        if (always.length) arms.push([part('up', 'skin', always), 'calm']); arms.push([part('down', 'shirt', calm1), 'calm']); arms.push([part('down', 'shirt', all.filter(i => q.c[i].up > 0.72)), 'cheer']); arms.push([part('up', 'skin', excited), 'cheer']); home(q.end).add(q.g); if (q.high) fine.push(q.g);
      }
      setArms(false); detail(level);
    }
    let shownState = null, cheering = null; const setArms = v => { cheering = v; for (const [m, w] of arms) m.visible = (w === 'cheer') === v; };

    // Quality steps down by itself if the computer cannot keep up
    let level = 0, locked = false, slow = 0, frames = 0, lastT = 0; const detail = n => { level = n; gl.setPixelRatio(n > 2 ? 0.75 : n > 0 ? Math.min(1, window.devicePixelRatio || 1) : Math.min(coarse ? 1.75 : 2, window.devicePixelRatio || 1)); if (W > 1) gl.setSize(W, H, false); for (const q of fine) q.visible = n < 2;  };
    function pace() { const now = performance.now(), d = now - lastT; lastT = now; if (locked || d > 400 || document.hidden || now < 5000) return; // loading is always slow, do not judge by it
      frames++; slow += d; if (frames === 90) { if (slow / 90 > 24 && level < 3) detail(level + 1); frames = slow = 0; } }

    // Camera flashes in the crowd
    const flashP = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial(add({ map: glow, color: '#ffffff', size: 1.5, vertexColors: true }))); flashP.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(90), 3)); flashP.geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(90), 3)); flashP.frustumCulled = false; scene.add(flashP); const life = new Float32Array(30);
    function twinkle(dt) { const P = flashP.geometry.attributes.position, K = flashP.geometry.attributes.color, rate = (cheer > 0 ? 0.5 : 0.012) + (wild >= 3 ? 0.5 : 0); for (let i = 0; i < 30; i++) { life[i] = Math.max(0, life[i] - dt * 7); if (!life[i] && !calm && Math.random() < rate * dt * 6) { const q = crowd[Math.random() * crowd.length | 0], m = q && q.g.visible && (!q.end || ends[q.end].visible) && q.m[Math.random() * q.m.length | 0]; if (m) { P.setXYZ(i, m.elements[12], m.elements[13] + 0.8, m.elements[14]); life[i] = 1; } } K.setXYZ(i, life[i], life[i], life[i]); } P.needsUpdate = K.needsUpdate = true; }

    const weave = paint(64, 64, c => { c.strokeStyle = 'rgba(226,236,248,.8)'; c.lineWidth = 7; c.strokeRect(0, 0, 64, 64); }); weave.wrapS = weave.wrapT = THREE.RepeatWrapping; weave.repeat.set(76, 7);
    const netGeo = new THREE.PlaneGeometry(2 * C.OUTER, 0.68, 30, 1), mesh = new THREE.Mesh(netGeo, basic('#ffffff', soft({ map: weave, side: THREE.DoubleSide }))); mesh.rotation.y = Math.PI / 2; mesh.position.y = C.NET - 0.37; mesh.renderOrder = 2; scene.add(mesh);
    const tapeGeo = new THREE.BoxGeometry(2 * C.OUTER, 0.06, 0.03, 30, 1, 1), tape = new THREE.Mesh(tapeGeo, std('#ffffff', { roughness: 0.6 })); tape.rotation.y = Math.PI / 2; tape.position.y = C.NET - 0.03; tape.castShadow = true; scene.add(tape);

    // ---- Players, shuttle, markers
    bodies = [Athlete.create3d(scene), Athlete.create3d(scene)];
    const deck = (map, color, o) => { const e = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), basic(color, soft({ map, ...o }))); e.rotation.x = -Math.PI / 2; e.renderOrder = 1; scene.add(e); return e; };
    const wedge = paint(64, 64, c => { c.fillStyle = '#fff'; c.beginPath(); c.moveTo(63, 32); c.lineTo(2, 13); c.lineTo(17, 32); c.lineTo(2, 51); c.fill(); });
    const arrows = INKS.map(k => deck(wedge, k, { opacity: 0.95 })), rings = INKS.map(k => deck(halo, k, { opacity: 0.95 })), blobs = [0, 1].map(() => deck(glow, '#02081c', { opacity: 0.55 })), birdBlob = deck(glow, '#02081c', { opacity: 0.8 }), land = deck(halo, '#ffffff', {}), landIn = deck(dot, '#ffffff', {}), goal = deck(halo, '#ffffff', {}), goalIn = deck(dot, '#ffffff', {});
    // Shuttle: 16 separate overlapping feathers on bare quills, two thread bands, a round cork (+x)
    const bird = new THREE.Group(), spinner = new THREE.Group(); bird.add(spinner); {
      const n = 16, P = [], Cc = [], F = (x, r, a, k) => [x, Math.cos(a) * r, Math.sin(a) * r, k];
      const quad = (a, b, c, d) => [a, b, c, a, c, d].forEach(q => { P.push(q[0], q[1], q[2]); Cc.push(q[3], q[3], Math.min(1, q[3] * 1.03)); });
      for (let i = 0; i < n; i++) {
        const a = i / n * Math.PI * 2, w = Math.PI / n, k = i % 2 ? 0.8 : 1, tw = 0.006; // each vane overlaps the next like a fan blade
        const R = x => 0.05 + (0.04 - x) * 0.31; // cone radius at x
        const row = (x, wl, wr, sh) => [F(x, R(x) + tw, a - w * wl, k * sh), F(x, R(x) - tw, a + w * wr, k * sh * 0.86)];
        const rows = [row(-0.1, 0.25, 0.25, 0.9), row(-0.145, 0.95, 0.95, 0.96), row(-0.25, 1.08, 1.08, 1), row(-0.3, 0.8, 0.75, 1), row(-0.33, 0.22, 0.2, 1)];
        for (let j = 0; j < rows.length - 1; j++) quad(rows[j][0], rows[j][1], rows[j + 1][1], rows[j + 1][0]);
        const q = 0.09; quad(F(0.03, R(0.03), a - q, 0.93), F(0.03, R(0.03), a + q, 0.8), F(-0.31, R(-0.31) + 0.007, a + q * 0.3, 0.72), F(-0.31, R(-0.31) + 0.007, a - q * 0.3, 0.72)); // quill
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(Cc, 3)); g.computeVertexNormals();
      const fe = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.9, flatShading: true, emissive: '#ffffff', emissiveIntensity: 0.22 })); fe.castShadow = true; spinner.add(fe);
      const S = (geo, m, x) => { const e = new THREE.Mesh(geo, m); e.rotation.z = -Math.PI / 2; e.position.x = x; e.castShadow = true; spinner.add(e); };
      for (const x of [-0.035, -0.085]) S(new THREE.TorusGeometry(0.05 + (0.04 - x) * 0.31, 0.0055, 5, 20).rotateX(Math.PI / 2), std('#f4f7ff'), x);
      S(new THREE.CylinderGeometry(0.062, 0.058, 0.03, 16), std('#1f9d55', { flatShading: false }), 0.045); S(new THREE.CylinderGeometry(0.062, 0.062, 0.035, 16), std('#f3e3c0', { flatShading: false, emissive: '#6b5a34', emissiveIntensity: 0.35 }), 0.077); S(new THREE.SphereGeometry(0.062, 16, 8, 0, 7, 0, Math.PI / 2), std('#f8ebcd', { flatShading: false, emissive: '#6b5a34', emissiveIntensity: 0.35 }), 0.094);
      bird.scale.setScalar(0.6); scene.add(bird);
    }
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 1, 4), basic('#ffffff', soft({ opacity: 0.35 }))); scene.add(pole);
    const path = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial(soft({ size: 0.13, map: dot, color: '#fff', opacity: 0.85 }))); path.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(90 * 3), 3)); path.frustumCulled = false; scene.add(path);

    /* After it lands the shuttle is a small rigid body: a heavy cork and a light ring of feather tips, held
     * at fixed distances. How it bounces, flips and rolls follows from its speed and angle at the floor.
     * Only a picture: the point is already over, so rules and online play never see it. */
    const mark = new THREE.Mesh(new THREE.CircleGeometry(1, 28), basic('#2b2d31', { transparent: true, opacity: 0.75, depthWrite: false })); mark.rotation.x = -Math.PI / 2; mark.visible = false; mark.renderOrder = 1; scene.add(mark);
    const SB = 0.6, CORK = 0.037, TIPS = 6, LONG = 0.42 * SB, WIDE = 0.165 * SB; let tumble = null;
    function startTumble(e) {
      const v = V(e.vx || 0, e.vy || 0, e.vz || 0); if (!(v.length() > 0.5)) v.set(0, -3, 0); if (v.length() > 40) v.setLength(40); const ax = v.clone().normalize(), up = V(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).cross(ax).normalize(), sd = ax.clone().cross(up), P = [V(e.x, CORK, e.z)];
      for (let i = 0; i < TIPS; i++) { const a = i / TIPS * Math.PI * 2; P.push(P[0].clone().addScaledVector(ax, -LONG).addScaledVector(up, Math.cos(a) * WIDE).addScaledVector(sd, Math.sin(a) * WIDE)); }
      const low = Math.min(0, ...P.map(p => p.y)); P.forEach(p => p.y -= low);
      const links = []; P.forEach((p, i) => { for (let j = 0; j < i; j++) links.push([i, j, p.distanceTo(P[j])]); });
      tumble = { P, V: P.map((p, i) => v.clone().add(V(Math.random() - 0.5, 0, Math.random() - 0.5).multiplyScalar(i ? v.length() * 0.05 : 0))), O: P.map(p => p.clone()), links, side: Math.sign(e.x) || 1, left: 0, wait: 0, age: 0 };
    }
    function stepTumble(dt) {
      const T = tumble, H = 1 / 480, d = V(0, 0, 0), hit = []; T.left = Math.min(0.1, T.left + dt);
      for (; T.left >= H; T.left -= H) { T.age += H; T.wait -= H;
        T.P.forEach((p, i) => { const v = T.V[i]; T.O[i].copy(p); v.y -= C.G * H; v.multiplyScalar(1 / (1 + (i ? 1.5 : 0.25) * v.length() * H)); hit[i] = 0; p.addScaledVector(v, H); }); // feathers catch the air, the cork does not
        for (let n = 0; n < 6; n++) {
          for (const [i, j, L] of T.links) { const wi = i ? 1 : 0.12, wj = j ? 1 : 0.12, a = T.P[i], b = T.P[j]; d.subVectors(a, b); const D = d.length() || 1e-6; d.multiplyScalar((D - L) / D / (wi + wj)); a.addScaledVector(d, -wi); b.addScaledVector(d, wj); }
          T.P.forEach((p, i) => { const r = i ? 0.004 : CORK; if (p.y < r) { const push = r - p.y, dx = p.x - T.O[i].x, dz = p.z - T.O[i].z, s = Math.hypot(dx, dz), grip = Math.min(1, 0.45 * push / (s || 1)); hit[i] = 1; p.y = r; p.x -= dx * grip; p.z -= dz * grip; } if (p.x * T.side < 0.06 && p.y < C.NET) p.x = 0.06 * T.side; }); // the floor, and the net
        }
        T.P.forEach((p, i) => {
          const v = T.V[i], vn = v.y; v.subVectors(p, T.O[i]).divideScalar(H); if (!hit[i]) return;
          const speed = Math.max(0, -vn), e = speed > 0.35 ? (i ? 0.35 : 0.95) / (1 + speed * 0.05) : 0; v.y = Math.max(e * speed, Math.min(v.y, 0)); // cork springs, feathers hardly do; hard hits lose more
if (speed > 0.45 && T.wait <= 0) { T.wait = 0.07; if (T.age > 0.05) ui.tap(p.z, i ? speed * 0.6 : speed); }
        });
      }
      const c = V(0, 0, 0); for (let i = 1; i <= TIPS; i++) c.addScaledVector(T.P[i], 1 / TIPS); const X = T.P[0].clone().sub(c).normalize(), Y = T.P[1].clone().sub(c); Y.addScaledVector(X, -Y.dot(X)).normalize();
      bird.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, X.clone().cross(Y))); spinner.rotation.x = 0; bird.position.copy(T.P[0]).addScaledVector(X, -0.09 * SB); lastBird.copy(X);
    }

    // Ribbon meshes: shuttle trail and racket streaks
    const ribbon = max => { const p = new Float32Array(max * 6), a = new Float32Array(max * 8), g = new THREE.BufferGeometry(), idx = []; for (let i = 0; i < max - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); g.setIndex(idx); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('color', new THREE.BufferAttribute(a, 4)); const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial(soft({ vertexColors: true, side: THREE.DoubleSide, fog: false }))); m.frustumCulled = false; m.renderOrder = 3; scene.add(m);
      return (L, tint) => { const n = Math.min(max, L.length), c = new THREE.Color(tint); for (let i = 0; i < n; i++) { const q = L[i]; p.set(q.a, i * 6); p.set(q.b, i * 6 + 3); for (const o of [0, 4]) { a[i * 8 + o] = c.r; a[i * 8 + o + 1] = c.g; a[i * 8 + o + 2] = c.b; a[i * 8 + o + 3] = q.o; } } g.setDrawRange(0, Math.max(0, n - 1) * 6); g.attributes.position.needsUpdate = g.attributes.color.needsUpdate = true; }; };
    const drawTrail = ribbon(40), drawSwing = [ribbon(64), ribbon(64)]; let trail = [], swings = [[], []];

    // Particles and impact flashes
    const N = 260, bitsM = new THREE.InstancedMesh(new THREE.TetrahedronGeometry(1), basic('#ffffff', { fog: false }), N); bitsM.frustumCulled = false; scene.add(bitsM); let bits = [], waves = [];
    const flash = () => { const s = new THREE.Sprite(new THREE.SpriteMaterial(add({ map: halo }))), g = new THREE.Sprite(new THREE.SpriteMaterial(add({ map: glow }))); s.visible = g.visible = false; scene.add(s, g); return { s, g, t: 9 }; }; const flashes = [0, 1, 2, 3].map(flash); let fi = 0;
    const tmp = new THREE.Object3D(), tc = new THREE.Color(); let shake = 0, punch = 0, netKick = 0, netZ = 0, hot = 0, heroOn = false, lastBird = V(1, 0, 0);
    function burst(x, y, z, n, cols, v, up = 0, size = 1) { if (calm) n = n / 4 | 0; for (let i = 0; i < n && bits.length < N; i++) { const a = Math.random() * 6.28, e = Math.random() * 2 - 1, r = Math.sqrt(1 - e * e), s = v * (0.3 + Math.random()); bits.push({ x, y, z, vx: Math.cos(a) * r * s, vy: e * s + up, vz: Math.sin(a) * r * s, r: (0.025 + Math.random() * 0.045) * size, a, w: Math.random() * 14 - 7, t: 0, life: 0.35 + Math.random() * 0.4, col: cols[i % cols.length], g: 7 }); } }

    // ---- Camera: behind the player, tilted down by `pitch`, as close as the court allows
    function fit(i, aspect) {
      const cam = cams[i]; cam.aspect = aspect; cam.fov = aspect < 0.8 ? 52 : 42; cam.updateProjectionMatrix(); const a = pitch * Math.PI / 180, v = V(0, 0, 0), pts = [[-C.HALF - 0.25, 0, C.OUTER + 0.1], [C.HALF + 0.1, 0, C.OUTER], [C.HALF - 0.3, 1.7, C.WIDE], ...(aspect <= 1.3 && aspect >= 0.8 ? [[9.7, 3.6, 0]] : [])];
      const foot = coarse && aspect > 1 ? -0.8 : -0.985, head = Math.min(0.9, 1 - 2 * 60 / H); // keep clear of the scoreboard
      for (let D = 7; D < 45; D += 0.25) { let best = null; for (let tx = -8; tx <= 8; tx += 0.1) { // smallest distance at which everything fits, court centred
        cam.position.set(tx - Math.cos(a) * D, Math.sin(a) * D, 0); cam.lookAt(tx, 0, 0); cam.updateMatrixWorld(); let ok = true, lo = 9, hi = -9;
        for (const p of pts) { v.set(...p).project(cam); lo = Math.min(lo, v.y); hi = Math.max(hi, v.y); if (Math.abs(v.x) > 0.98 || v.y < foot || v.y > head) { ok = false; break; } }
        const off = (lo + hi) / 2 - (foot + head) / 2; if (ok && (!best || Math.abs(off) < Math.abs(best.off))) best = { D, tx, off };
      } if (best) { cam.projectionMatrix.elements[9] += best.off; cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert(); return best; } } // slide the picture so the court sits in the middle
      return { D: 20, tx: 0 };
    }
    function resize() {
      W = canvas.clientWidth || 1; H = canvas.clientHeight || 1; detail(level); refit();
    }
    function refit() { const as = views.length > 1 ? W / 2 / H : W / H; views.forEach(i => fits[i] = fit(i, as)); placeTVs(as); }
    function place(i, s, pos, dt) {
      const f = fits[i], cam = cams[i], a = pitch * Math.PI / 180, d = -s.p[i].side, k = 1 - Math.exp(-dt * 4), r = rigs[i]; r.z += (pos[i].z * 0.16 + s.b.z * 0.05 - r.z) * k; r.x += ((pos[i].x * d + 4) * 0.09 - r.x) * k;
      const D = f.D * (1 - 0.055 * punch), j = calm ? 0 : shake; cam.position.set(d * (f.tx + r.x - Math.cos(a) * D) + (Math.random() - 0.5) * j, Math.sin(a) * D + (Math.random() - 0.5) * j, r.z + (Math.random() - 0.5) * j); const q = cam.position; cam.up.set(0, 1, 0); cam.lookAt(q.x + d * Math.cos(a), q.y - Math.sin(a), q.z);
    }

    // Mouse position -> [depth, across] on the opponent's floor
    const ray = new THREE.Raycaster(), nd = new THREE.Vector2();
    function aimFrom(p, sx, sy) {
      const i = p.side < 0 ? 0 : 1, w = W / views.length, left = i * (views.length > 1 ? w : 0); nd.set(clamp((sx - left) / w, 0, 1) * 2 - 1, 1 - sy / H * 2); ray.setFromCamera(nd, cams[i]); const o = ray.ray.origin, q = ray.ray.direction, d = -p.side;
      const t = q.y < -0.02 ? Math.min(60, -o.y / q.y) : 60, x = (o.x + q.x * t) * d, z = (o.z + q.z * t) * d; return [clamp(x / C.HALF, 0, 1), clamp((z / C.WIDE + 1) / 2, 0, 1)];
    }
    const toScreen = (i, x, y, z) => { const v = V(x, y, z).project(cams[i]), w = W / views.length; return [(v.x + 1) / 2 * w + (views.length > 1 ? i * w : 0), (1 - v.y) / 2 * H]; };

    const note = (i, x, y, z, text, sub, good) => { if (!heroOn && !live) flashNews(text + (sub ? '  ' + sub.toUpperCase() : ''), good || !sub ? INKS[i] : '#5b657c', good || !sub ? '#10131d' : '#ffffff', sub ? 2.4 : 1.4); };

    function onEvent(e, s) {
      s.p.forEach((p, i) => { if (!['thud', 'swing', 'dive'].includes(e.type) || e.i === i) actors[i].event(e, p, e.i === i, s.phase === PHASE.SERVE && s.server === i); });
      if (e.type === 'hit') {
        const smash = e.shot === 'smash', big = smash && e.timing > 0.5, mid = /clear|lift|drive/.test(e.shot) || (smash && !big); hot = big ? 0.9 : 0; trail.length = 0;
        const f = flashes[fi++ % 4]; Object.assign(f, { t: 0, life: big ? 0.32 : 0.2, size: big ? 1.9 : mid ? 1.3 : 0.8 }); for (const q of [f.s, f.g]) { q.position.set(e.x, e.y, e.z); q.material.color.set(big ? '#ffd970' : '#ffffff'); }
        burst(e.x, e.y, e.z, big ? 26 : mid ? 11 : 5, big ? ['#ffffff', '#ffd23c', '#ff6a2c'] : ['#ffffff', '#bfeaff'], big ? 7 : mid ? 4.5 : 2.4);
        if (!calm) { shake = Math.max(shake, big ? (e.air ? 0.3 : 0.2) : mid ? 0.05 : 0); punch = Math.max(punch, big ? 1 : mid ? 0.25 : 0); }
        if (smash) note(e.i, e.x, e.y + 0.8, e.z, e.miss ? 'TOO ' + e.miss.toUpperCase() : e.air ? 'JUMP SMASH' : 'SMASH', Math.round(e.speed * 3.6) + ' km/h', !e.miss); else if (e.dive) note(e.i, e.x, e.y + 1.1, e.z, 'DIVE SAVE', '', true); else if (e.sweet > 0.8 && e.shot !== 'serve') note(e.i, e.x, e.y + 0.7, e.z, 'PERFECT', '');
      }
      if (e.type === 'dive') burst(e.x, 0.05, e.z, 9, ['#dff3ff'], 2, 0.8);
      if (e.type === 'jump') burst(e.x, 0.05, e.z, 7, ['#dff3ff'], 1.6, 0.6); if (e.type === 'thud') { burst(e.x, 0.05, e.z, e.dive ? 18 : 6, ['#dff3ff'], e.dive ? 2.6 : 1.2, 0.9); if (e.dive && !calm) shake = Math.max(shake, 0.07); }
      if (e.type === 'net') { netKick = 1; netZ = e.z; }
      if (e.type === 'land') { startTumble(e); seat(mark, e.x, e.z, C.MARK, 0.024); mark.visible = true; burst(e.x, 0.07, e.z, hot ? 16 : 9, ['#ffffff'], hot ? 3 : 1.8, 1.6); if (hot && !Sim.isOut(e) && !calm) shake = 0.14; }
      if (e.type === 'point') cheer = 1.7;
      if (e.type === 'over') { cheer = 7; for (let i = 0; i < (calm ? 20 : 180); i++) bits.push({ x: Math.random() * 14 - 7, y: 4 + Math.random() * 4, z: Math.random() * 7 - 3.5, vx: Math.random() - 0.5, vy: -1, vz: Math.random() - 0.5, r: 0.05 + Math.random() * 0.05, a: Math.random() * 6, w: Math.random() * 10 - 5, t: 0, life: 5, col: ['#c6ee1c', '#ffb21f', '#ffffff', '#ff5a3c', '#2fc6f0'][i % 5], g: 0.4 }); }
    }

    // When, and how high, the shuttle will pass this player
    function incoming(s, p) { const b = { ...s.b }; for (let t = 1; t < 70 && b.y > 0; t++) { Sim.fly(b, Sim.DT); if (b.x * p.side > 0 && Math.hypot(b.x - p.x, b.z - p.z) < 1.3 && b.y < 3.4) return { t: t / 60, h: b.y - p.y, right: (b.z - p.z - p.vz * t / 60 * 0.7) * -p.side }; } return null; }

    const seat = (m, x, z, size, y = 0.02) => { m.position.set(x, y, z); m.scale.set(size, size, 1); };
    function aimAt(s, i, m) { // preview the shot the cursor is asking for
      const p = s.p[i], serve = s.phase === PHASE.SERVE && s.server === i, turn = serve || (s.phase === PHASE.RALLY && s.lastHit === 1 - i), dir = -p.side; path.visible = goal.visible = goalIn.visible = false;
      const [ax, az] = aimFrom(p, m.x, m.y); let low = serve; if (!serve && turn) { const q = incoming(s, p); low = q ? q.h < Sim.CHEST : s.b.x * p.side > 0 && s.b.y < Sim.CHEST; }
      const b = serve ? s.b : low ? { x: p.x + dir * 0.8, y: 0.8, z: p.z } : { x: p.x + dir * 0.4, y: 2.1 + p.y, z: p.z }, v = Sim.shot(p, b, low ? 'under' : 'over', ax, az, serve && -Sim.serveZ(s)), ink = INK[v.shot];
      if (turn) {
        const q = { x: b.x, y: b.y, z: b.z, vx: v.vx, vy: v.vy, vz: v.vz }, P = path.geometry.attributes.position; let n = 0; for (let t = 0; t < 300 && q.y > 0.05 && n < 90; t++) { Sim.fly(q, Sim.DT); if (t % 4 === 1) P.setXYZ(n++, q.x, q.y, q.z); } P.needsUpdate = true; path.geometry.setDrawRange(0, n); path.material.color.set(ink); path.visible = true;
      }
      goal.visible = goalIn.visible = true; seat(goal, v.x, v.z, 0.62, 0.025); seat(goalIn, v.x, v.z, 0.14, 0.026); goal.material.color.set(ink); goalIn.material.color.set(ink); goal.material.opacity = goalIn.material.opacity = turn ? 1 : 0.55;
      ui.cursor(m, WORD[v.shot], ink, turn && !serve && !low);
    }

    function effects(dt, t) {
      if (wild >= 4) cheer = Math.max(cheer, 0.6); sun.intensity = 2.5 * (wild >= 4 && !calm ? 1 + 0.07 * Math.sin(t * 9) : 1); if (news && (news -= dt) <= 0) { news = 0; idle(); } if (call && (call.time -= dt) <= 0) call = null; pace(); twinkle(dt); if ((cheer > 0) !== cheering) setArms(cheer > 0);
      shake = Math.max(0, shake - dt * 0.8); punch *= Math.exp(-dt * 7); netKick = Math.max(0, netKick - dt * 1.5); cheer = Math.max(0, cheer - dt); hot = Math.max(0, hot - dt);
      crowd.forEach((q, i) => { q.g.position.y = calm ? 0 : cheer > 0 ? Math.abs(Math.sin(t * 8 + i * 1.7)) * (0.2 + Math.min(wild, 5) * 0.03) * Math.min(1, cheer) : Math.sin(t * 1.6 + i * 1.6) * 0.015; }); if (led && !calm) { led.offset.x = t * 0.05 % 1; for (const q of spots) q.offset.x = t * 0.03 % 1; } drawBoard(shownState, wild >= 3 ? 'WHAT A RALLY!' : '');
      for (const g of [netGeo, tapeGeo]) { const P = g.attributes.position, amp = netKick * netKick * 0.14 * Math.sin(t * 34); for (let i = 0; i < P.count; i++) { if (g === tapeGeo && P.userZ === undefined) P.userZ = Array.from({ length: P.count }, (_, k) => P.getZ(k)); const x = P.getX(i); P.setZ(i, (P.userZ ? P.userZ[i] : 0) + amp * Math.exp(-((x + netZ) ** 2) * 0.5) * Math.cos(x / (2 * C.OUTER) * Math.PI)); } P.needsUpdate = true; }
      bits = bits.filter(p => (p.t += dt) < p.life && p.y > 0); bits.forEach((p, i) => { p.vy -= p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.a += p.w * dt; tmp.position.set(p.x, p.y, p.z); tmp.rotation.set(p.a, p.a * 1.3, 0); tmp.scale.setScalar(p.r * Math.min(1, (p.life - p.t) * 5)); tmp.updateMatrix(); bitsM.setMatrixAt(i, tmp.matrix); bitsM.setColorAt(i, tc.set(p.col)); }); bitsM.count = bits.length; bitsM.instanceMatrix.needsUpdate = true; if (bitsM.instanceColor) bitsM.instanceColor.needsUpdate = true;
      for (const f of flashes) { f.t += dt; const e = f.t / f.life; f.s.visible = f.g.visible = e < 1; if (e < 1) { f.s.scale.setScalar(f.size * (0.2 + Math.sqrt(e) * 0.9)); f.s.material.opacity = (1 - e) * 0.9; f.g.scale.setScalar(f.size * 0.8); f.g.material.opacity = Math.max(0, 1 - e * 2.2); } }
    }

    // A replay runs the same drawing on old states, so what the live match remembers is set aside meanwhile
    const freeCam = new THREE.PerspectiveCamera(40, 1, 0.1, 90); let live = null;
    function replay(on) {
      if (on && !live) { live = { actors, tumble, lastBird: lastBird.clone(), markAt: mark.position.clone(), marked: mark.visible }; actors = [Athlete.animator(), Athlete.animator()]; swings = [[], []]; tumble = null; trail = []; mark.visible = false; bits.length = 0; for (const f of flashes) f.t = 9; shake = punch = hot = 0; news = 0; boards('REPLAY', '#f4f6fb', '#10131d'); news = 99; }
      else if (!on && live) { ({ actors, tumble } = live); swings = [[], []]; trail = []; bits.length = 0; lastBird.copy(live.lastBird); mark.position.copy(live.markAt); mark.visible = live.marked; live = null; shake = punch = hot = 0; news = 0; idle(); }
    }
    function draw(s, prev, k, dt, t, opt = {}) {
      heroOn = false; shownState = s; tvs.visible = true; drawTV(s); const q = prev || s, L = (a, b) => a + (b - a) * k, b = s.b, jump = Math.hypot(b.x - q.b.x, b.z - q.b.z) > 1.4, P = n => jump ? b[n] : L(q.b[n], b[n]), bx = P('x'), by = P('y'), bz = P('z');
      const far = i => Math.hypot(s.p[i].x - q.p[i].x, s.p[i].z - q.p[i].z) > 0.8, pos = s.p.map((p, i) => far(i) ? { x: p.x, y: p.y, z: p.z } : { x: L(q.p[i].x, p.x), y: L(q.p[i].y, p.y), z: L(q.p[i].z, p.z) });
      effects(dt, t); mesh.visible = tape.visible = posts.visible = bird.visible = true; bird.scale.setScalar(0.6);
      s.p.forEach((p, i) => {
        const at = pos[i], serving = s.phase === PHASE.SERVE && s.server === i, mine = s.lastHit === i, mood = s.phase === PHASE.POINT && s.timer > 24 ? (s.server === i ? 1 : -1) : s.phase === PHASE.OVER ? (s.winner === i ? 1 : -1) : 0, play = s.phase === PHASE.RALLY && !mine;
        const o = s.p[1 - i], info = { chase: play && s.lastHit >= 0, threat: s.phase === PHASE.RALLY && o.swing > 0 && !o.hit && o.kind === Sim.IN.SMASH, t, ...at, serving, mood, hit: p.swing && !p.hit && (serving || play) ? Sim.predict(s, i) : null, soon: play && s.lastHit >= 0 ? incoming(s, p) : null, ball: s.phase === PHASE.RALLY || s.phase === PHASE.SERVE ? { x: bx, y: by, z: bz } : null };
        let pose; const w = swings[i], n = p.swing || p.dive || actors[i].swinging ? 5 : 1; w.forEach(e => e.t += dt); while (w.length && w[0].t > 0.14) w.shift();
        for (let j = 0; j < n; j++) { pose = actors[i].update(p, { ...info, dt: dt / n }); if (dt && actors[i].swinging) { const [a, c] = bodies[i].edge(pose, at, p.side); w.push({ a, b: c, t: 0, hot: actors[i].smashing }); } } while (w.length > 64) w.shift();
        if (actors[i].footfall() && s.phase === PHASE.RALLY) ui.step(at.z);
        w.forEach(e => e.o = (1 - e.t / 0.14) * (e.hot ? 0.75 : 0.42)); drawSwing[i](w, w.length && w[w.length - 1].hot ? '#ffcf5a' : '#ffffff');
        if (serving && !p.swing) pose.hold = bodies[i].toLocal(pose, at, p.side, { x: bx, y: by, z: bz });
        const hop = mood > 0 && p.y === 0 && !calm ? Math.abs(Math.sin(t * 7)) * 0.22 : 0; bodies[i].setVisible(true); bodies[i].draw(Athlete.CAST[cast[i]], pose, { x: at.x, y: at.y + hop, z: at.z }, p.side);
        { const y = actors[i].aim, f = -p.side, wx = f * Math.cos(y), wz = f * Math.sin(y); arrows[i].visible = true; seat(arrows[i], at.x + wx * 0.92, at.z + wz * 0.95, 0.72, 0.03); arrows[i].rotation.z = Math.atan2(-wz, wx); arrows[i].material.opacity = p.y > 0 ? 0.35 : 0.95; }
        rings[i].visible = blobs[i].visible = true; seat(rings[i], at.x, at.z, 0.98, 0.018); rings[i].material.opacity = p.y > 0 ? 0.35 : 0.9; seat(blobs[i], at.x, at.z, 1.15 - Math.min(0.5, at.y * 0.3), 0.015);
      });

      // Shuttle, its shadow and a thin line down to the floor so its height can be read
      bird.position.set(bx, by, bz); spinner.rotation.x = s.phase === PHASE.RALLY ? t * 9 : 0; const v = V(b.vx, b.vy, b.vz); if (v.length() > 0.5) lastBird.lerp(v.normalize(), dt ? 0.5 : 0).normalize(); else if (s.phase === PHASE.SERVE) lastBird.set(0.25, -1, 0).normalize(); bird.quaternion.setFromUnitVectors(V(1, 0, 0), lastBird);
      if (s.phase === PHASE.RALLY) { tumble = null; if (s.rally > 1) mark.visible = false; } else if (s.phase === PHASE.SERVE) tumble = null;
      if (tumble) stepTumble(dt);
      pole.visible = s.phase === PHASE.RALLY; birdBlob.visible = pole.visible || !!tumble; if (tumble) seat(birdBlob, bird.position.x, bird.position.z, 0.3, 0.022); else seat(birdBlob, bx, bz, 0.34 + by * 0.05, 0.022); pole.position.set(bx, by / 2, bz); pole.scale.y = Math.max(0.01, by);
      if (s.phase === PHASE.RALLY && dt) { trail.push([bx, by, bz]); if (trail.length > 24) trail.shift(); } else if (dt) trail.shift();
      // Landing spot for whoever has to play it
      const i = 1 - s.lastHit; land.visible = landIn.visible = false; if (s.phase === PHASE.RALLY && s.lastHit >= 0 && opt.human && opt.human[i]) { const e = Sim.trace(b); if (e.x * s.p[i].side > 0) { const ink = Sim.isOut(e) ? '#ff4d3d' : '#ffffff'; land.visible = landIn.visible = true; seat(land, e.x, e.z, 0.35 + Math.min(1.6, e.t / 60 * 1.1), 0.028); seat(landIn, e.x, e.z, 0.2, 0.029); land.material.color.set(ink); landIn.material.color.set(ink); } }

      const trailFor = cam => { const R = []; trail.forEach((p, n) => { const a = trail[Math.max(0, n - 1)], c = trail[Math.min(trail.length - 1, n + 1)], d = V(c[0] - a[0], c[1] - a[1], c[2] - a[2]), e = V(p[0], p[1], p[2]).sub(cam.position), o = d.cross(e).normalize().multiplyScalar(n / trail.length * (hot ? 0.1 : 0.055)); R.push({ a: [p[0] + o.x, p[1] + o.y, p[2] + o.z], b: [p[0] - o.x, p[1] - o.y, p[2] - o.z], o: n / trail.length * (hot ? 0.95 : 0.6) }); }); drawTrail(R, hot ? '#ffc23c' : '#ffffff'); };
      if (opt.cam) { // replay: one free camera over the whole picture, without the markers used for playing
        const c = freeCam, q = opt.cam; c.aspect = W / H; c.fov = c.aspect < 1 ? Math.min(75, q.fov * 1.45) : q.fov; c.position.set(...q.eye); c.lookAt(...q.look); c.updateProjectionMatrix(); c.updateMatrixWorld();
        for (const o of [...rings, ...arrows, pole, land, landIn, goal, goalIn, path, ...TV]) o.visible = false; for (const e of [-1, 1]) ends[e].visible = e * q.eye[0] < 6; ui.cursor(null); trailFor(c);
        gl.setScissorTest(false); gl.setViewport(0, 0, W, H); gl.render(scene, c); return;
      }
      gl.setScissorTest(views.length > 1); const w = W / views.length;
      views.forEach((i, j) => {
        place(i, s, pos, dt); const cam = cams[i]; for (const e of [-1, 1]) ends[e].visible = e !== s.p[i].side; TV.forEach((g, k) => g.visible = k === i); cam.updateMatrixWorld();
        const mine = i === (opt.me || 0); if (mine && opt.mouse) aimAt(s, i, opt.mouse); else { path.visible = goal.visible = goalIn.visible = false; if (mine) ui.cursor(null); }
        trailFor(cam);
        if (views.length > 1) { gl.setViewport(j * w, 0, w, H); gl.setScissor(j * w, 0, w, H); } else gl.setViewport(0, 0, W, H); gl.render(scene, cam);
      });
    }

    // Menu: the chosen athlete frozen in a jump smash, camera drifting around them
    const heroCam = new THREE.PerspectiveCamera(34, 1, 0.1, 80);
    function hero(who, t, dt) {
      heroOn = true; shownState = null; tvs.visible = false; call = null; if (news) { news = 0; idle(); } ends[-1].visible = ends[1].visible = true; effects(dt, t); if (calm) t = 0; const o = Math.sin(t * 1.6), at = { x: -3.2, y: 0.5 + o * 0.05, z: 0 }; ui.cursor(null);
      for (const e of [arrows[0], arrows[1], rings[0], rings[1], blobs[1], birdBlob, mark, pole, land, landIn, goal, goalIn, path]) e.visible = false; bodies[1].setVisible(false); drawTrail([], '#fff'); drawSwing.forEach(f => f([], '#fff'));
      const p = { ...Athlete.POSES.airBow, fa: 168 + o * 3, ra: 214 + o * 5, ub: 56 + o * 3, fb: 74 + o * 4, l2: -34 - o * 2, tw: -0.8, head: 12, turn: -0.25, sway: -0.5 - o * 0.2, yaw: 0 }; bodies[0].setVisible(true); bodies[0].draw(Athlete.CAST[who], p, at, -1); blobs[0].visible = true; seat(blobs[0], at.x, at.z, 1.5, 0.015);
      mesh.visible = tape.visible = posts.visible = false; bird.visible = true; spinner.rotation.x = t * 0.6; bird.scale.setScalar(0.42); bird.position.set(-2.35, 2.45 + o * 0.03, -0.55); lastBird.set(-0.75, -0.6, 0.2).normalize(); bird.quaternion.setFromUnitVectors(V(1, 0, 0), lastBird);
      const tall = W < 821 && H > 520, a = 0.6 + Math.sin(t * 0.25) * 0.25, D = tall ? 6 : 4.7; heroCam.aspect = W / H; heroCam.position.set(at.x + Math.cos(a) * D, 0.9, Math.sin(a) * D); heroCam.lookAt(at.x, 1.5, 0);
      if (tall) heroCam.setViewOffset(W, H, -W * 0.2, H * 0.24, W, H); else heroCam.setViewOffset(W, H, -W * 0.22, 0, W, H); heroCam.updateProjectionMatrix(); gl.setScissorTest(false); gl.setViewport(0, 0, W, H); gl.render(scene, heroCam);
    }

    /* Draw one frame with every effect, crowd pose and trail showing. The graphics card then
     * prepares all of it now, on the menu, instead of freezing for a moment in a rally. */
    function warm() {
      const hid = [], show = o => { if (!o.visible) { hid.push(o); o.visible = true; } }; for (let i = 0; i < 4; i++) { tmp.position.set(0, -5, 0); tmp.scale.setScalar(0.01); tmp.updateMatrix(); bitsM.setMatrixAt(i, tmp.matrix); bitsM.setColorAt(i, tc.set('#ffffff')); } bitsM.count = 4;
      const far = [{ a: [0, -5, 0], b: [0, -5, 1], o: 0.5 }, { a: [1, -5, 0], b: [1, -5, 1], o: 0.5 }]; drawTrail(far, '#fff'); drawSwing.forEach(d => d(far, '#fff')); path.geometry.setDrawRange(0, 2); scene.traverse(show); const all = []; scene.traverse(o => { if (o.frustumCulled) { all.push(o); o.frustumCulled = false; } });
      const c = cams[0], target = new THREE.WebGLRenderTarget(16, 16); gl.compile(scene, c); gl.setScissorTest(false); gl.setRenderTarget(target); gl.render(scene, c); gl.setRenderTarget(null); gl.render(scene, c); target.dispose(); for (const o of all) o.frustumCulled = true; for (const o of hid) o.visible = false; drawTrail([], '#fff'); drawSwing.forEach(d => d([], '#fff'));
    }
    // Join all the plain one-off pieces (walls, chairs, officials, benches, lines) into one or two
    // meshes, with their colours painted on. Hundreds of small draw calls become a few.
    function bake(group, skip) {
      const L = { true: [], false: [] }; group.updateMatrixWorld(true); const inv = group.matrixWorld.clone().invert();
      const walk = o => { for (const c of [...o.children]) { if (skip.includes(c)) continue; walk(c); const m = c.material; if (c.isMesh && !c.isInstancedMesh && !c.children.length && m.isMeshStandardMaterial && !m.transparent && !m.map && !m.envMap && !m.vertexColors) { L[c.castShadow].push([c.geometry.index ? c.geometry.toNonIndexed() : c.geometry.clone(), inv.clone().multiply(c.matrixWorld), m.color, m.emissive]); o.remove(c); if (c.geometry !== UNIT && !Object.values(PERSON).includes(c.geometry)) c.geometry.dispose(); m.dispose(); } } }; walk(group);
      for (const cast of [true, false]) { const P = [], K = []; for (const [g, m, k] of L[cast]) { g.applyMatrix4(m); const a = g.attributes.position.array; for (let i = 0; i < a.length; i += 3) { P.push(a[i], a[i + 1], a[i + 2]); K.push(k.r, k.g, k.b); } g.dispose(); } if (!P.length) continue; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(K, 3)); g.computeVertexNormals(); const e = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.8 })); e.castShadow = cast; e.receiveShadow = true; group.add(e); }
    }
    const tidy = () => { bake(ends[-1], []); bake(ends[1], []); bake(court, [ends[-1], ends[1], posts]); };
    const rebuild = () => { build(); tidy(); warm(); };
    addEventListener('resize', resize); build(); tidy(); resize(); warm(); if (document.fonts) document.fonts.load('46px Anton').then(rebuild).catch(() => {});
    return { say(text, sub, ms, i) { call = { text, sub, time: ms / 1000 }; if (i >= 0) flashNews(text.toUpperCase(), INKS[i], '#10131d', 1.6); }, hype, draw, replay, get shuttle() { return bird.position.toArray(); }, hero, onEvent, aimFrom, resize, toScreen, cams, setArena(a) { const next = ARENAS[a] ? a : 'blue'; if (next === arena) return; arena = next; rebuild(); }, setCast(a) { cast = a; }, lockQuality(n = 0) { locked = true; detail(n); }, get level() { return level; }, blockers(i) { // solid things between camera i and a grid of points on the court
      for (const e of [-1, 1]) ends[e].visible = e !== (i ? 1 : -1); const out = new Set(), c = cams[i], q = new THREE.Raycaster(); q.camera = c; const shown = o => { for (; o; o = o.parent) if (!o.visible) return false; return true; };
      for (let x = -1; x <= 1; x += 0.25) for (let z = -1; z <= 1; z += 0.25) { const p = V(x * C.HALF, 0.03, z * C.OUTER), d = p.clone().sub(c.position), l = d.length(); q.set(c.position, d.normalize()); q.near = c.near; q.far = l - 0.02; for (const h of q.intersectObject(court, true)) if (shown(h.object) && !posts.children.includes(h.object)) out.add(h.object.type + ' at ' + h.point.toArray().map(n => n.toFixed(1))); } return [...out]; },
    get tumbling() { return tumble && { at: bird.position.toArray(), dir: lastBird.toArray(), age: tumble.age, P: tumble.P.map(p => p.toArray()), V: tumble.V.map(p => p.length()) }; }, get mem() { return { ...gl.info.memory, programs: gl.info.programs.length }; },
    get info() { return gl.info.render; }, setPitch(a) { pitch = clamp(+a || 60, 25, 80); refit(); }, setViews(v) { views = v; resize(); }, reset() { live = null; tumble = null; mark.visible = false; actors = [Athlete.animator(), Athlete.animator()]; swings = [[], []]; trail.length = bits.length = 0; cheer = hot = punch = shake = 0; call = null; if (news) { news = 0; idle(); } } };
  }
  root.View = { create, INKS };
})(window);
