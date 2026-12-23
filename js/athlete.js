/* Low-poly athletes in 3D: a skeleton posed every frame, then skinned with
 * faceted tubes written into one mesh per player.
 * Local space of a player: [forward, up, right], in metres before scaling. */
(function (root) {
  const THREE = root.THREE;
  const CAST = [
    { name: 'Rio', skin: '#e8a583', hair: '#15151c', style: 'spike', top: '#7cc51e', trim: '#d4f25a', shorts: '#4e8f12', sock: '#f2f2f2', shoe: '#e9edf2', racket: '#dfe6ee' },
    { name: 'Finn', skin: '#f2b896', hair: '#ffb01f', style: 'band', top: '#eef1f6', trim: '#23262e', shorts: '#23262e', sock: '#f2f2f2', shoe: '#e8421c', racket: '#e8421c' },
    { name: 'Maya', skin: '#9c5f3f', hair: '#2b1712', style: 'pony', top: '#ff5a3c', trim: '#ffd0a8', shorts: '#2a2440', sock: '#ffffff', shoe: '#ffc93c', racket: '#ffc93c' },
    { name: 'Kenji', skin: '#efbd93', hair: '#20222c', style: 'visor', top: '#20242f', trim: '#ff4d4d', shorts: '#d93030', sock: '#20242f', shoe: '#f4f4f4', racket: '#ff9d2e' },
    { name: 'Lena', skin: '#f5c4a6', hair: '#c9431f', style: 'bun', top: '#2f7df0', trim: '#a9dcff', shorts: '#f2f5fa', sock: '#2f7df0', shoe: '#1c2740', racket: '#7fe3ff' },
    { name: 'Tomo', skin: '#6f4430', hair: '#0f0d10', style: 'flat', top: '#ffc21a', trim: '#20242f', shorts: '#20242f', sock: '#ffc21a', shoe: '#ffffff', racket: '#ffffff' },
  ];

  /* ---- Poses -------------------------------------------------------------
   * A pose is plain numbers, so any two can be blended. Forward is +x.
   *  px, hip    pelvis shift and height          l1, l2   lower / upper spine lean
   *  tw, hw     shoulder and hip rotation: -1 racket side back, +1 racket side forward
   *  ua fa ra   racket arm: upper arm, forearm, racket. ub fb: the other arm
   *  f1*, f2*   racket-side foot and other foot: x, height, heel lift, sideways (z)
   *  ll         sideways lean
   *  uo fo ro   how far upper arm, forearm and racket point outward (racket side +); bo, go: other arm
   *  st         racket shoulder raised above the other (+) or dropped (-)
   *  hang       1 = keep the racket hanging from a high elbow when reaching (backhand grip)
   * Angles are absolute degrees (0 forward, 90 up) and run on past 360, so a
   * throw always travels the way a real one does.                            */
  const B = { px: 0, hip: 0.8, l1: 7, l2: 13, tw: 0.15, hw: 0.2, ua: -48, fa: 28, ra: 58, ub: -38, fb: 34, f1x: 0.22, f1y: 0, f1a: 8, f2x: -0.25, f2y: 0, f2a: 14, head: 0, f1z: 0.14, f2z: -0.14, ll: 0, uo: 0.32, fo: 0.06, ro: 0.08, bo: -0.4, go: -0.05, hang: 0, st: -0.015 };
  const POSES = {
    ready: B,
    // Overhead throw, key by key. prep: side-on, weight back, racket elbow low, free arm at the shuttle. push: hips go
    // through onto the front foot, back heel up, shoulders stay behind. load: racket drops behind the back. whip: chest to
    // the net, elbow beside the head, racket hanging. lag: arm straight up, racket still trailing. hit. snap: arm long in
    // front, wrist folded so the racket points at the floor, body still tall. Then across the body and a step through
    prep: { ...B, px: -0.13, hip: 0.75, l1: -8, l2: -20, ll: 2, tw: -1, hw: -0.95, st: -0.07, ua: 206, uo: 0.3, fa: 112, fo: 0.15, ra: 94, ro: 0, ub: 58, bo: -0.1, fb: 76, go: 0, f1x: -0.44, f1a: 0, f1z: 0.16, f2x: 0.27, f2a: 0, f2z: -0.1, head: 14 },
    load: { ...B, px: 0.13, hip: 0.82, l1: -15, l2: -20, ll: 3, tw: -0.6, hw: 0.25, st: -0.02, ua: 176, uo: 0.55, fa: 98, fo: 0.2, ra: 236, ro: -0.25, ub: 22, bo: -0.35, fb: 98, go: 0.1, f1x: -0.42, f1a: 50, f1z: 0.14, f2x: 0.24, f2a: 0, f2z: -0.1, head: 16 },
    hit: { ...B, px: 0.19, hip: 0.9, l1: -2, l2: 5, ll: -10, tw: 0.4, hw: 0.95, st: 0.13, ua: 80, uo: 0.3, fa: 84, fo: 0.05, ra: 78, ro: -0.12, ub: -84, bo: -0.35, fb: 62, go: 0.55, f1x: -0.32, f1a: 62, f1z: 0.12, f2x: 0.2, f2a: 4, f2z: -0.12, head: 8, hang: 1 },
    follow: { ...B, px: 0.24, hip: 0.76, l1: 12, l2: 24, ll: -9, tw: 1, hw: 1, st: 0.02, ua: -14, uo: -0.1, fa: -46, fo: -0.75, ra: -100, ro: -1.1, ub: -128, bo: -0.6, fb: -60, f1x: 0.42, f1a: 0, f1z: 0.08, f2x: -0.32, f2a: 46, head: -2 },
    finish: { ...B, px: 0.16, hip: 0.74, l1: 14, l2: 26, ll: -5, tw: 0.8, hw: 0.7, ua: -62, uo: -0.35, fa: -58, fo: -1.1, ra: -128, ro: -1.4, ub: -120, bo: -0.7, fb: -58, f1x: 0.4, f2x: -0.3, f2a: 34 },
    softEnd: { ...B, px: 0.18, hip: 0.76, l1: 12, l2: 18, ll: -7, tw: 0.6, hw: 0.7, st: 0.04, ua: 34, uo: 0.15, fa: 12, fo: -0.15, ra: -18, ro: -0.35, ub: -80, bo: -0.6, fb: -20, f1x: 0.36, f2x: -0.3, f2a: 28 },
    // Smash: the same throw with a bow-shaped back and, in the air, a scissor kick
    bow: { ...B, px: 0.14, hip: 0.76, l1: -20, l2: -34, ll: 4, tw: -0.7, hw: 0.2, st: -0.05, ua: 178, uo: 0.55, fa: 104, fo: 0.15, ra: 242, ro: -0.3, ub: 40, bo: -0.3, fb: 94, go: 0.05, f1x: -0.46, f1a: 54, f1z: 0.16, f2x: 0.28, f2a: 0, f2z: -0.12, head: 20 },
    slam: { ...B, px: 0.22, hip: 0.89, l1: 4, l2: 15, ll: -13, tw: 0.6, hw: 1, st: 0.14, ua: 72, uo: 0.3, fa: 74, fo: 0.05, ra: 58, ro: -0.18, ub: -84, bo: -0.35, fb: 62, go: 0.55, f1x: -0.28, f1a: 62, f1z: 0.12, f2x: 0.22, f2a: 6, f2z: -0.12, head: 0, hang: 1 },
    crunch: { ...B, px: 0.32, hip: 0.64, l1: 32, l2: 62, ll: -12, tw: 1, hw: 1, ua: -26, uo: -0.2, fa: -66, fo: -0.9, ra: -124, ro: -1.3, ub: -176, bo: -0.8, fb: -140, f1x: 0.62, f1a: 0, f2x: -0.42, f2a: 62, head: 6 },
    airBow: { ...B, px: 0.02, hip: 0.87, l1: -18, l2: -36, ll: 4, tw: -0.8, hw: -0.3, st: -0.06, ua: 180, uo: 0.55, fa: 104, fo: 0.15, ra: 242, ro: -0.3, ub: 46, bo: -0.25, fb: 92, go: 0.05, f1x: -0.46, f1y: 0.42, f1a: 72, f2x: -0.06, f2y: 0.18, f2a: 40, head: 20 },
    airSlam: { ...B, px: 0.08, hip: 0.88, l1: 4, l2: 14, ll: -14, tw: 0.6, hw: 0.95, st: 0.14, ua: 72, uo: 0.3, fa: 74, fo: 0.05, ra: 58, ro: -0.18, ub: -84, bo: -0.35, fb: 62, go: 0.55, f1x: 0.06, f1y: 0.24, f1a: 40, f2x: -0.18, f2y: 0.24, f2a: 52, head: 0, hang: 1 },
    airCrunch: { ...B, px: 0.06, hip: 0.84, l1: 34, l2: 64, ll: -12, tw: 1, hw: 1, ua: -24, uo: -0.2, fa: -62, fo: -0.9, ra: -122, ro: -1.3, ub: -180, bo: -0.8, fb: -146, f1x: 0.48, f1y: 0.26, f1a: -12, f2x: -0.42, f2y: 0.3, f2a: 70, head: 10 },
    // Underhand on the body or the left: backhand. Elbow leads, racket folds across the body, then the
    // forearm whips out. Lunge on the racket leg, other arm back for balance
    low: { ...B, px: 0.06, hip: 0.68, l1: 14, l2: 22, tw: 0.45, hw: 0.5, ua: -28, uo: 0.45, fa: -10, fo: -0.9, ra: 8, ro: -1.5, ub: -120, fb: -70, f1x: 0.36, f1a: 0, f2x: -0.38, f2a: 24, head: 4 },
    cock: { ...B, px: 0.12, hip: 0.6, l1: 16, l2: 22, tw: 0.75, hw: 0.7, ua: 2, uo: 0.2, fa: -58, fo: -2.4, ra: -100, ro: -2, ub: -150, fb: -110, f1x: 0.52, f1y: 0.08, f1a: -22, f2x: -0.4, f2a: 40, head: 6 },
    lunge: { ...B, px: 0.3, hip: 0.5, l1: 24, l2: 32, tw: 0.95, hw: 1, ua: -16, uo: 0.05, fa: -24, fo: -0.2, ra: -24, ro: -0.3, ub: -188, fb: -172, f1x: 0.8, f1a: 0, f2x: -0.52, f2a: 66, head: 10 },
    lifted: { ...B, px: 0.26, hip: 0.6, l1: 10, l2: 2, tw: 0.9, hw: 1, ua: 26, uo: 0.4, fa: 62, fo: 0.5, ra: 92, ro: 0.55, ub: -200, fb: -186, f1x: 0.72, f1a: 0, f2x: -0.44, f2a: 58, head: 16 },
    nudged: { ...B, px: 0.28, hip: 0.54, l1: 20, l2: 28, tw: 0.9, hw: 1, ua: -10, uo: 0.05, fa: -4, fo: -0.1, ra: 4, ro: -0.25, ub: -184, fb: -170, f1x: 0.76, f1a: 0, f2x: -0.48, f2a: 60, head: 6 },
    // Underhand on the right: forehand. Arm opens out to the side, racket drops back, then sweeps under and up
    lowR: { ...B, px: 0.06, hip: 0.68, l1: 14, l2: 22, tw: -0.2, hw: 0.4, ll: 5, ua: -48, uo: 0.8, fa: -14, fo: 0.5, ra: 4, ro: 0.5, ub: -110, fb: -60, f1x: 0.36, f1a: 0, f2x: -0.38, f2a: 24, head: 4 },
    cockR: { ...B, px: 0.12, hip: 0.6, l1: 14, l2: 20, tw: -0.8, hw: 0.4, ll: 5, ua: -112, uo: 0.7, fa: -84, fo: 0.4, ra: -158, ro: 0.3, ub: -10, bo: -0.7, fb: 20, f1x: 0.52, f1y: 0.08, f1a: -22, f2x: -0.4, f2a: 40, head: 6 },
    lungeR: { ...B, px: 0.3, hip: 0.5, l1: 24, l2: 32, tw: 0.35, hw: 1, ll: 5, ua: -44, uo: 0.35, fa: -24, fo: 0.2, ra: -20, ro: 0.15, ub: -188, bo: -0.7, fb: -172, f1x: 0.8, f1a: 0, f2x: -0.52, f2a: 66, head: 10 },
    liftedR: { ...B, px: 0.26, hip: 0.6, l1: 8, l2: -4, tw: 1, hw: 1, ua: 52, uo: 0, fa: 88, fo: -0.4, ra: 132, ro: -0.5, ub: -206, fb: -190, f1x: 0.72, f1a: 0, f2x: -0.44, f2a: 58, head: 16 },
    nudgedR: { ...B, px: 0.28, hip: 0.54, l1: 20, l2: 28, tw: 0.6, hw: 1, ua: -22, uo: 0.25, fa: 6, fo: 0.1, ra: 18, ro: 0.05, ub: -184, fb: -170, f1x: 0.76, f1a: 0, f2x: -0.48, f2a: 60, head: 6 },
    serve: { ...B, px: 0.02, hip: 0.83, l1: 5, l2: 11, tw: 0.35, hw: 0.3, ua: -26, uo: 1.05, fa: -38, fo: -1.3, ra: -72, ro: -1.2, ub: -28, bo: -0.5, fb: 8, go: 0.3, f1x: 0.2, f1a: 0, f1z: 0.12, f2x: -0.22, f2a: 14, head: -4, hang: 1 },
    serveBack: { ...B, px: 0.02, hip: 0.83, l1: 5, l2: 11, tw: 0.35, hw: 0.3, ua: -26, uo: 1.05, fa: -52, fo: -1.5, ra: -104, ro: -1.3, ub: -28, bo: -0.5, fb: 8, go: 0.3, f1x: 0.2, f1a: 0, f1z: 0.12, f2x: -0.22, f2a: 14, head: -4, hang: 1 },
    serveHit: { ...B, px: 0.02, hip: 0.83, l1: 5, l2: 11, tw: 0.35, hw: 0.3, ua: -26, uo: 1.05, fa: -30, fo: -1.15, ra: -58, ro: -1.1, ub: -28, bo: -0.5, fb: 8, go: 0.3, f1x: 0.2, f1a: 0, f1z: 0.12, f2x: -0.22, f2a: 20, head: -4, hang: 1 },
    served: { ...B, px: 0.02, hip: 0.83, l1: 5, l2: 11, tw: 0.35, hw: 0.3, ua: -26, uo: 1.05, fa: -14, fo: -0.9, ra: -20, ro: -0.9, ub: -28, bo: -0.5, fb: 8, go: 0.3, f1x: 0.2, f1a: 0, f1z: 0.12, f2x: -0.22, f2a: 24, head: -4, hang: 1 },
    jump: { ...B, hip: 0.87, l1: -6, l2: -16, tw: -0.85, hw: -0.5, st: -0.06, ua: 200, uo: 0.3, fa: 110, fo: 0.15, ra: 96, ro: 0, ub: 58, bo: -0.1, fb: 78, go: 0, f1x: -0.22, f1y: 0.2, f1a: 54, f2x: 0.12, f2y: 0.14, f2a: 40, head: 12 },
    // Smash defence. guard: wide and low, racket across the body. side*: shuttle on the
    // racket side taken with the backhand grip, elbow high and the racket hanging below the hand
    guard: { ...B, px: 0.02, hip: 0.66, l1: 16, l2: 24, tw: 0, hw: 0, ua: -58, uo: 0.75, fa: 2, fo: 0.12, ra: 24, ro: -2.4, ub: -40, bo: -1.3, fb: 24, go: -0.45, f1x: 0.06, f1z: 0.4, f1a: 6, f2x: 0, f2z: -0.4, f2a: 6, head: 4 },
    sideCock: { ...B, px: 0, hip: 0.62, l1: 12, l2: 18, tw: -0.25, hw: 0, ll: 8, ua: 24, uo: 2.6, fa: -68, fo: 0.15, ra: -118, ro: -0.5, ub: -40, bo: -1.5, fb: 6, go: -0.7, f1x: 0.08, f1z: 0.46, f1a: 0, f2x: -0.02, f2z: -0.42, f2a: 16, head: 2, hang: 1 },
    sideHit: { ...B, px: 0.04, hip: 0.58, l1: 12, l2: 16, tw: -0.1, hw: 0, ll: 15, ua: 30, uo: 3, fa: -52, fo: 0.9, ra: -66, ro: 0.6, ub: -36, bo: -1.8, fb: -6, go: -1, f1x: 0.12, f1z: 0.54, f1a: 0, f2x: -0.04, f2z: -0.44, f2a: 28, head: 0, hang: 1 },
    sideUp: { ...B, px: 0.04, hip: 0.64, l1: 8, l2: 6, tw: 0.1, hw: 0, ll: 9, ua: 42, uo: 2.2, fa: 40, fo: 1.2, ra: 74, ro: 0.75, ub: -40, bo: -1.6, fb: 0, go: -0.8, f1x: 0.12, f1z: 0.5, f1a: 0, f2x: -0.04, f2z: -0.42, f2a: 22, head: 12 },
    sideSoft: { ...B, px: 0.05, hip: 0.6, l1: 12, l2: 16, tw: 0, hw: 0, ll: 13, ua: 18, uo: 2.4, fa: -20, fo: 0.7, ra: -26, ro: 0.5, ub: -36, bo: -1.7, fb: -4, go: -0.9, f1x: 0.12, f1z: 0.52, f1a: 0, f2x: -0.04, f2z: -0.43, f2a: 24, head: 2 },
    // The whip between load and contact: hips and shoulders have turned, the elbow leads, the racket still trails behind
    snap: { ...B, px: 0.22, hip: 0.88, l1: 2, l2: 10, ll: -9, tw: 0.75, hw: 1, st: 0.09, ua: 30, uo: 0.12, fa: 24, fo: -0.05, ra: -78, ro: -0.12, ub: -96, bo: -0.35, fb: 40, go: 0.55, f1x: -0.3, f1a: 60, f1z: 0.1, f2x: 0.22, f2a: 0, f2z: -0.12, head: 0 },
    slamSnap: { ...B, px: 0.26, hip: 0.82, l1: 12, l2: 28, ll: -11, tw: 0.9, hw: 1, st: 0.08, ua: 18, uo: 0.05, fa: 6, fo: -0.12, ra: -92, ro: -0.2, ub: -96, bo: -0.35, fb: 40, go: 0.55, f1x: -0.2, f1a: 60, f1z: 0.1, f2x: 0.22, f2a: 8, f2z: -0.12, head: 0 },
    airSnap: { ...B, px: 0.08, hip: 0.87, l1: 14, l2: 32, ll: -12, tw: 0.9, hw: 1, st: 0.08, ua: 18, uo: 0.05, fa: 6, fo: -0.12, ra: -92, ro: -0.2, ub: -96, bo: -0.35, fb: 40, go: 0.55, f1x: 0.24, f1y: 0.24, f1a: 14, f2x: -0.28, f2y: 0.26, f2a: 60, head: 2 },
    push: { ...B, px: 0.12, hip: 0.82, l1: -17, l2: -25, ll: 2, tw: -0.8, hw: -0.1, st: -0.07, ua: 202, uo: 0.4, fa: 108, fo: 0.2, ra: 90, ro: 0, ub: 60, bo: -0.1, fb: 78, go: 0, f1x: -0.44, f1a: 46, f1z: 0.15, f2x: 0.25, f2a: 0, f2z: -0.1, head: 18 },
    lag: { ...B, px: 0.18, hip: 0.89, l1: -4, l2: 1, ll: -8, tw: 0.3, hw: 0.95, st: 0.12, ua: 84, uo: 0.32, fa: 92, fo: 0.08, ra: 172, ro: 0.1, ub: -84, bo: -0.35, fb: 62, go: 0.55, f1x: -0.36, f1a: 60, f1z: 0.12, f2x: 0.21, f2a: 0, f2z: -0.12, head: 10, hang: 1 },
    airLag: { ...B, px: 0.07, hip: 0.88, l1: -4, l2: 3, ll: -10, tw: 0.35, hw: 0.85, st: 0.12, ua: 82, uo: 0.32, fa: 90, fo: 0.08, ra: 172, ro: 0.1, ub: -84, bo: -0.35, fb: 62, go: 0.55, f1x: -0.12, f1y: 0.3, f1a: 54, f2x: -0.15, f2y: 0.22, f2a: 48, head: 8, hang: 1 },
    whip: { ...B, px: 0.16, hip: 0.86, l1: -8, l2: -5, ll: -5, tw: 0.15, hw: 0.8, st: 0.08, ua: 98, uo: 0.42, fa: 168, fo: 0.05, ra: 246, ro: 0.1, ub: -84, bo: -0.35, fb: 62, go: 0.55, f1x: -0.38, f1a: 56, f1z: 0.13, f2x: 0.22, f2a: 0, f2z: -0.11, head: 12 },
    airWhip: { ...B, px: 0.05, hip: 0.88, l1: -10, l2: -10, ll: -6, tw: 0.1, hw: 0.6, st: 0.09, ua: 98, uo: 0.42, fa: 168, fo: 0.05, ra: 246, ro: 0.1, ub: -84, bo: -0.35, fb: 62, go: 0.55, f1x: -0.3, f1y: 0.38, f1a: 66, f2x: -0.1, f2y: 0.2, f2a: 44, head: 14 },
    // Overhead on the backhand side. The body turns its back to the net, so these are seen from there:
    // elbow lifted at the shuttle with the racket hanging below it, then the forearm snaps up and stops short
    bhPrep: { ...B, px: 0.04, hip: 0.74, l1: 6, l2: 6, ll: 3, tw: 0.5, hw: 0.35, st: 0.03, ua: 14, uo: 0.75, fa: -46, fo: -1.2, ra: -74, ro: -1.1, ub: -70, bo: -0.5, fb: 0, go: 0.5, f1x: 0.34, f1a: 0, f1z: 0.16, f2x: -0.28, f2a: 26, f2z: -0.12, head: 8 },
    bhLoad: { ...B, px: 0.08, hip: 0.7, l1: 6, l2: 3, ll: 4, tw: 0.55, hw: 0.5, st: 0.1, ua: 50, uo: 0.75, fa: -56, fo: -0.55, ra: -102, ro: -0.5, ub: -80, bo: -0.5, fb: -10, go: 0.4, f1x: 0.38, f1a: 0, f1z: 0.16, f2x: -0.3, f2a: 36, f2z: -0.12, head: 16 },
    bhHit: { ...B, px: 0.12, hip: 0.88, l1: -2, l2: -8, ll: 9, tw: 0.15, hw: 0.5, st: 0.13, ua: 74, uo: 0.75, fa: 84, fo: 0.3, ra: 92, ro: 0.12, ub: -110, bo: -0.8, fb: -70, go: -0.3, f1x: 0.3, f1a: 24, f1z: 0.16, f2x: -0.2, f2a: 50, f2z: -0.12, head: 18, hang: 1 },
    bhEnd: { ...B, px: 0.06, hip: 0.8, l1: 0, l2: -4, ll: 7, tw: -0.1, hw: 0.2, st: 0.08, ua: 58, uo: 1.2, fa: 62, fo: 1, ra: 70, ro: 1.1, ub: -100, bo: -0.8, fb: -60, f1x: 0.26, f1a: 6, f1z: 0.2, f2x: -0.24, f2a: 30, f2z: -0.16, head: 6 },
    // Dive: launch, full stretch, belly slide, push up
    leap: { ...B, px: 0.1, hip: 0.62, l1: 52, l2: 62, tw: 0.5, hw: 0.4, ua: 8, fa: 14, ra: 12, ub: -30, fb: 6, f1x: -0.3, f1y: 0.1, f1a: 70, f2x: -0.62, f2y: 0.06, f2a: 78, head: 30 },
    stretch: { ...B, px: 0.1, hip: 0.42, l1: 84, l2: 80, tw: 0.75, hw: 0.4, ua: 6, fa: 2, ra: 3, ub: -28, fb: -4, f1x: -0.66, f1y: 0.34, f1a: 80, f2x: -0.7, f2y: 0.52, f2a: 80, head: 40 },
    slide: { ...B, px: 0.1, hip: 0.17, l1: 88, l2: 74, tw: 0.4, hw: 0.2, ua: -8, fa: -6, ra: 2, ub: -34, fb: -6, f1x: -0.72, f1y: 0.03, f1a: 80, f2x: -0.7, f2y: 0.16, f2a: 80, head: 34 },
    pushup: { ...B, px: 0.02, hip: 0.42, l1: 58, l2: 52, tw: 0.2, hw: 0.3, ua: -72, fa: -78, ra: -20, ub: -78, fb: -88, f1x: 0.12, f1a: 20, f2x: -0.5, f2a: 74, head: 16 },
    win: { ...B, hip: 0.8, l1: -6, l2: -16, tw: -0.6, hw: 0, ua: 128, fa: 98, ra: 96, ub: 62, fb: 92, f1x: -0.26, f2x: 0.26, f1a: 0, f2a: 0, head: 22 },
    lose: { ...B, hip: 0.72, l1: 22, l2: 52, tw: 0.2, hw: 0.1, ua: -76, fa: -66, ra: -70, ub: -70, fb: -62, f1x: 0.2, f2x: -0.2, f1a: 0, f2a: 0, head: -22 },
  };
  // [when, pose]: 0 = button pressed, 1 = contact, 2 = end of follow-through, 3 = recovered
  const CLIPS = {
    over: [[0.3, 'load'], [0.62, 'whip'], [0.86, 'lag'], [1, 'hit'], [1.38, 'snap'], [1.95, 'follow'], [2.45, 'finish'], [3, 'ready']],
    bhover: [[0.3, 'bhLoad'], [1, 'bhHit'], [1.5, 'bhEnd'], [3, 'ready']],
    drop: [[0.3, 'load'], [0.62, 'whip'], [0.86, 'lag'], [1, 'hit'], [1.8, 'softEnd'], [3, 'ready']],
    smash: [[0.3, 'bow'], [0.62, 'whip'], [0.86, 'lag'], [1, 'slam'], [1.34, 'slamSnap'], [1.8, 'crunch'], [2.4, 'finish'], [3, 'ready']],
    airsmash: [[0.3, 'airBow'], [0.62, 'airWhip'], [0.86, 'airLag'], [1, 'airSlam'], [1.34, 'airSnap'], [1.8, 'airCrunch'], [2.4, 'finish'], [3, 'ready']],
    lift: [[0.38, 'cock'], [1, 'lunge'], [1.7, 'lifted'], [2.3, 'low'], [3, 'ready']],
    net: [[0.38, 'low'], [1, 'lunge'], [1.7, 'nudged'], [2.3, 'low'], [3, 'ready']],
    forelift: [[0.38, 'cockR'], [1, 'lungeR'], [1.7, 'liftedR'], [2.3, 'lowR'], [3, 'ready']],
    forenet: [[0.38, 'cockR'], [1, 'lungeR'], [1.7, 'nudgedR'], [2.3, 'lowR'], [3, 'ready']],
    sidelift: [[0.4, 'sideCock'], [1, 'sideHit'], [1.55, 'sideUp'], [2.2, 'guard'], [3, 'ready']],
    sidenet: [[0.4, 'sideCock'], [1, 'sideHit'], [1.6, 'sideSoft'], [2.2, 'guard'], [3, 'ready']],
    serve: [[0.45, 'serveBack'], [1, 'serveHit'], [1.4, 'served'], [2, 'served'], [3, 'ready']],
  };
  const DIVE = [[4, 'leap'], [9, 'stretch'], [20, 'stretch'], [26, 'slide'], [36, 'slide'], [46, 'pushup'], [58, 'ready']]; // in game ticks
  const BACK = -0.85; // how far to the backhand side (m) a high shuttle must be before the player turns for a backhand; nearer ones are taken overhead
  const LEGS = ['f1x', 'f1y', 'f1a', 'f1z', 'f2x', 'f2y', 'f2a', 'f2z'], NUM = Object.keys(B), RAD = Math.PI / 180;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), blend = (a, b, t) => { const o = {}; for (const k of NUM) o[k] = a[k] + (b[k] - a[k]) * t; return o; };
  // Pose at time u on a clip that starts from pose `from` (Hermite, so joints never stop dead at a key)
  function sample(clip, u, from) {
    const K = [[0, from], ...(Array.isArray(clip) ? clip : CLIPS[clip]).map(([t, n]) => [t, POSES[n]])]; let i = 0; while (i < K.length - 2 && u > K[i + 1][0]) i++;
    const a = K[Math.max(0, i - 1)], b = K[i], c = K[i + 1], d = K[Math.min(K.length - 1, i + 2)], h = c[0] - b[0], t = clamp((u - b[0]) / h, 0, 1), t2 = t * t, t3 = t2 * t, o = {};
    for (const k of NUM) {
      const m0 = i ? (c[1][k] - a[1][k]) / (c[0] - a[0]) * 0.8 : 0, m1 = i < K.length - 2 ? (d[1][k] - b[1][k]) / (d[0] - b[0]) * 0.8 : 0;
      o[k] = (2 * t3 - 3 * t2 + 1) * b[1][k] + (t3 - 2 * t2 + t) * h * m0 + (3 * t2 - 2 * t3) * c[1][k] + (t3 - t2) * h * m1;
    }
    o.f1y = Math.max(0, o.f1y); o.f2y = Math.max(0, o.f2y); return o;
  }

  /* Plays one athlete. Call event() for swings, hits, landings; update() each frame. */
  function animator() {
    let cur = { ...B }, clip = null, u = 0, from = cur, target = null, prepH = 0, prepL = 0, run = 0, dip = 0, split = 0, sway = 0, look = 0, turn = 0, lx = 0, yaw = 0, hitAt = 0, dive = 0, smashed = false, prepS = 0, prepD = 0, prepB = 0, bh = false, side = false, fore = false, aim = 0, gait = 0, side1 = 0, mixW = 1, touched = false, scissor = 0, mf = 1, mr = 0, phase = 0;
    const swingClip = p => p.low ? (p.ax < 0.4 && p.kind !== 16 ? 'net' : 'lift') : p.kind === 16 ? (p.y > 0.12 ? 'airsmash' : 'smash') : 'over';
    return {
      get aim() { return aim; }, footfall() { const t = touched; touched = false; return t; }, get smashing() { return clip === 'smash' || clip === 'airsmash'; }, get swinging() { return (clip && u > 0.4 && u < 1.75) || (dive > 2 && dive < 20); },
      event(e, p, mine, serving) {
        if (e.type === 'swing' && mine) { from = cur; u = 0; target = null; scissor = !p.low && prepB < 0.5 && p.y < 0.05 && (p.vx * p.side > 0.8 || Math.abs(p.x) > 5) ? 1 : 0; clip = serving ? 'serve' : swingClip(p); side = fore = bh = false; }
        if (e.type === 'hit' && mine && e.dive) { target = { x: e.x, y: e.y, z: e.z }; hitAt = dive; }
        else if (e.type === 'hit' && mine) { target = { x: e.x, y: e.y, z: e.z }; if (CLIPS[e.shot]) clip = bh ? 'bhover' : side ? (e.shot === 'net' || e.shot === 'drop' ? 'sidenet' : 'sidelift') : fore && (e.shot === 'lift' || e.shot === 'net') ? 'fore' + e.shot : e.shot === 'smash' ? (e.air ? 'airsmash' : 'smash') : e.shot; if (u < 1) u = 1; }
        if (e.type === 'hit') smashed = !mine && e.shot === 'smash'; // someone smashed at us
        if (e.type === 'point') smashed = false;
        if (e.type === 'hit' && !mine) split = 1; // split step as the opponent strikes
        if (e.type === 'thud' && mine && !e.dive) dip = 1;
        if (e.type === 'dive' && mine) { from = cur; clip = null; target = null; dive = 0.01; }
      },
      /* threat: the opponent is winding up a smash.
       * info: { dt, t, x, y, z, serving, mood, hit: predicted contact, soon: incoming {t,h}, ball } */
      update(p, info) {
        const { dt, t } = info, d = -p.side, air = p.y > 0.04, ease = r => 1 - Math.exp(-dt * r), speed = Math.hypot(p.vx, p.vz);
        if (!p.dive) dive = 0; else dive = Math.min(p.dive + 1, Math.max(p.dive - 1, dive + dt * 60)); // follows the game's own dive clock
        // World offset -> [forward, right] in the player's turned frame
        const cy = Math.cos(yaw), sy = Math.sin(yaw), local = (x, z) => { const f = x * d, r = z * d; return [f * cy + r * sy, r * cy - f * sy]; };
        run += ((air ? 0 : clamp(speed / 4, 0, 1)) - run) * ease(16); dip = Math.max(0, dip - dt * 4.2); split = Math.max(0, split - dt * 3.6);
        const [vf, vr] = local(p.vx, p.vz); if (speed > 0.6) { mf += (vf / speed - mf) * ease(18); mr += (vr / speed - mr) * ease(18); }
        // Where this player is aiming, seen from their own spot (opened up a little so it reads from far away)
        { const tx = p.ax * 7.6 - info.x * d, tz = (p.az * 2 - 1) * 2.95 - info.z * d; aim += (clamp(Math.atan2(tz, Math.max(1.5, tx)) * 1.5, -0.8, 0.8) - aim) * ease(10); }
        const wf = p.vx * d / (speed || 1), wr = p.vz * d / (speed || 1), back = info.chase && run > 0.3 && wf < -0.35;
        gait += ((mf > 0.45 || (back && mf < -0.75) ? 1 : 0) - gait) * ease(13); { // Longer, calmer strides. A foot touches down each time the cycle passes half a turn; in a chasse only the leading foot counts
          const was = Math.floor(phase / Math.PI); phase += speed * dt * (2.05 + (1 - gait) * 0.75); const now = Math.floor(phase / Math.PI); if (now !== was && run > 0.55 && !air && !p.dive && (gait > 0.5 || now % 2 === 0)) touched = true; }
        sway += (clamp(-vf * 0.09 - p.vy * 0.06, -0.8, 0.8) - sway) * ease(9);
        const s = info.soon, guard = !clip && !air && (smashed || info.threat) ? 1 : 0, wantH = !clip && !guard && s && s.h > 1.55 && s.t < 0.85 ? 1 : 0, wantL = !clip && !guard && s && s.h <= 1.55 && s.t < 0.5 ? 1 : 0;
        prepH += (wantH - prepH) * ease(11); prepD += ((wantH && s.t < 0.3 ? 1 : 0) - prepD) * ease(14); prepB += ((wantH && !air && s.right < BACK ? 1 : 0) - prepB) * ease(13); prepL += (wantL - prepL) * ease(12); prepS += (guard - prepS) * ease(20);

        // 1. What the body does when it is not swinging
        let P = info.serving ? { ...POSES.serve } : info.mood ? { ...POSES[info.mood > 0 ? 'win' : 'lose'] } : { ...B };
        if (!info.serving && !info.mood) { const b = Math.sin(t * 7.5 + p.side); P.hip += b * 0.014; P.ua += b * 3; P.fa += b * 4; P.ub -= b * 3; P.f1a += b * 7; P.f2a -= b * 7; P.f1z = 0.2; P.f2z = -0.2; }
        if (info.mood > 0) { const b = Math.sin(t * 9); P.ua += b * 16; P.fa += b * 22; P.ub -= b * 14; P.hip -= Math.max(0, b) * 0.05; }
        P = blend(blend(blend(P, blend(blend(POSES.prep, POSES.push, prepD), blend(POSES.bhPrep, POSES.bhLoad, prepD * 0.8), prepB), prepH), s && s.right > 0.3 ? POSES.lowR : POSES.low, prepL), POSES.guard, prepS);
        if (air) P = blend(P, POSES.jump, 0.85);
        /* Footwork. The gait depends on which way the player moves compared with the way they face:
         *  - forward, to the net: running steps, ending in the lunge of the stroke
         *  - sideways, or small steps back to the middle: chasse, feet closing and opening, never crossing
         *  - back to the rear court: the body turns side-on first, so it becomes a chasse led by the
         *    racket foot, or crossover steps when the way back is across to the left
         * A planted foot always slides backward under the body; the other one is in the air. */
        const step = Q => {
          if (run < 0.02) return; const c = Math.cos(phase), n = Math.sin(phase), A = 0.48 * mf, Z = 0.27 * mr, cross = mf < -0.5 ? 0.1 : 0;
          const R = { f1x: c * A, f1z: 0.14 - cross + c * Z, f1y: Math.max(0, -n) * 0.17, f1a: Math.max(0, -c * mf) * 46, f2x: -c * A, f2z: -0.14 + cross - c * Z, f2y: Math.max(0, n) * 0.17, f2a: Math.max(0, c * mf) * 46 };
          const lead1 = mr * 0.9 + mf * 0.35 >= 0; side1 += ((lead1 ? 1 : -1) - side1) * ease(20); // which foot leads
          const o = (c + 1) / 2, wide = 0.13 + 0.3 * o, open = Math.max(0, -n), shut = Math.max(0, n), px = 0.07, H = {};
          const s1 = side1 * wide, s2 = -s1; H.f1x = mf * s1 + px; H.f1z = mr * s1 + 0.12 * Math.abs(mf); H.f2x = mf * s2 - px; H.f2z = mr * s2 - 0.12 * Math.abs(mf);
          H.f1y = (lead1 ? open : shut) * 0.12; H.f2y = (lead1 ? shut : open) * 0.12; H.f1a = (lead1 ? 4 : 26 * o); H.f2a = (lead1 ? 26 * o : 4);
          for (const k of LEGS) { const L = H[k] + (R[k] - H[k]) * gait; Q[k] += (L - Q[k]) * run * mixW; }
          const a = run * mixW, q = 1 - Math.max(prepH, prepL) * 0.7, g = Math.abs(mf) * gait, h = 1 - gait; Q.l1 += (mf > 0 ? 13 * mf : 5 * mf) * a * (0.4 + 0.6 * gait); Q.l2 += (mf > 0 ? 11 * mf : 4 * mf) * a * (0.4 + 0.6 * gait); Q.ll += mr * 12 * a;
          Q.hw += (c * mf * gait - Q.hw) * a * 0.8; Q.tw += ((mf > 0.2 ? -c * 0.7 * gait : 0) - Q.tw) * a * q * 0.8; Q.bo -= 0.5 * h * a;
          Q.ua += -c * 26 * a * q * g; Q.fa += -c * 18 * a * q * g; Q.ub += c * 40 * a * q * g + 18 * h * a; Q.fb += c * 34 * a * q * g; Q.hip += Math.abs(n) * 0.045 * a - (0.03 + 0.05 * h) * a;
        };
        if (split && !air && !clip) { const h = Math.sin(split * Math.PI); P.f1z += 0.13 * h; P.f2z -= 0.13 * h; P.hip -= 0.1 * Math.sin(Math.min(1, (1 - split) * 1.6) * Math.PI); }

        // 2. The swing on top, timed so the strike key lands on the contact frame
        if (dive) { cur = sample(DIVE, dive, from); u = 9; }
        else if (clip && u < 3) {
          const hit = info.hit && info.hit.gap <= 0 ? info.hit : null;
          // Which side is it on? Right: forehand. Body or left: backhand. A smash to the right
          // is defended with the backhand grip and a hanging racket, up to chest height
          if (u < 1 && !side && !fore && !bh && info.hit && clip !== 'serve') {
            const right = (info.hit.z - info.z) * d, low = clip === 'lift' || clip === 'net';
            if (!smashed && (clip === 'over' || (clip === 'smash' && !air)) && right < BACK) { bh = true; clip = 'bhover'; }
            else if (smashed) { if ((low || clip === 'over') && info.hit.y - info.y < 1.6 && right > 0.05) { side = true; clip = clip === 'net' ? 'sidenet' : 'sidelift'; } }
            else if (low && right > 0.3) { fore = true; clip = 'fore' + clip; }
          }
          if (u < 1) { if (info.hit) target = info.hit; const left = hit ? hit.t / 60 : 0.075; u = Math.min(hit || info.serving ? 0.999 : 1, u + dt * (1 - u) / Math.max(dt, left)); if (!hit && !info.serving && p.swing > 9) u = 1; }
          else u += dt * (u < 2 ? 4.4 : p.swing ? 2.6 : 3.8);
          const w = u < 2 ? 1 : clamp(3 - u, 0, 1), S = sample(clip, Math.min(u, 3), from);
          if (!air && S.f1y > 0.12 && S.f2y > 0.12) { S.f1y = 0; S.f2y *= 0.3; } // landed mid-swing
          if (air && !p.low && clip !== 'airsmash') for (const k of LEGS) S[k] = POSES.jump[k];
          P = blend(P, S, w * w * (3 - 2 * w)); cur = P;
        } else { clip = null; const k = ease(15), o = {}; for (const n of NUM) o[n] = cur[n] + (P[n] - cur[n]) * k; cur = o; }
        if (u >= 3) clip = null;
        mixW += ((dive || air ? 0 : clip && u < 2 ? 0.4 : 1) - mixW) * ease(22); // the stroke takes over most of the legs while it lasts
        const out = { ...cur }; step(out); out.f1y = Math.max(0, out.f1y); out.f2y = Math.max(0, out.f2y); if (scissor && clip && !air) { const k = clamp((u - 0.75) / 0.85, 0, 1), y = Math.sin(k * Math.PI) * 0.16; out.hip += y; out.f1y += y; out.f2y += y; if (u > 2) scissor = 0; } if (!air && !dive && dip > 0) out.hip -= 0.17 * Math.sin(dip * Math.PI);

        // 3. Turn toward the shuttle, then pull the racket head onto it around contact
        let want = 0; if (dive && dive < 44) want = Math.atan2(p.dz * d, p.dx * d); else if (clip === 'serve') want = 0; else if (bh && clip) want = u < 1.35 ? -1.75 : -1.75 * clamp(2.35 - u, 0, 1); else if (clip && side) want = 0.12; else if (clip && target && u < 2) { const f = (target.x - info.x) * d, r = (target.z - info.z) * d; want = clamp(Math.atan2(r - (p.low ? 0 : 0.15), Math.max(0.3, f)), -1.25, 1.25) * (p.low ? 0.85 : 0.35); } else if (prepB > 0.05) want = -1.75 * prepB; else if (back) want = 0.95 * (1 - prepH * 0.8); else if (run > 0.3 && wf > 0.45) want = clamp(Math.atan2(wr, wf) * 0.7, -0.75, 0.75);
        const facing = dive || clip === 'serve' || bh || prepB > 0.3 ? 0 : clip ? (p.low ? 0.15 : 0.55) : back ? 0 : 0.5 * (1 - run * 0.5); want += aim * facing; // hips turn part of the way to the aim, shoulders the rest
        out.twist = dive || bh || prepB > 0.3 ? 0 : clip && p.low ? aim * 0.2 : back ? 0 : aim * 0.7;
        yaw += (want - yaw) * ease(dive && dive < 44 ? 26 : clip ? 22 : 9); out.yaw = yaw;
        const near = clip && target ? (u < 1 ? (p.low || clip === 'serve' ? clamp((u - 0.66) / 0.32, 0, 1) : clamp((u - 0.84) / 0.15, 0, 1)) : clamp(1 - (u - 1) / 0.28, 0, 1)) : 0, w = near * near * (3 - 2 * near);
        if (target) { const [f, r] = local(target.x - info.x, target.z - info.z); out.reach = w > 0.01 ? { p: [f / K, (target.y - info.y) / K, r / K], w } : null;
          if (clip && side) out.f1z += clamp(r / K - 0.75, 0, 0.3) * clamp(u * 1.5, 0, 1) * clamp(2.6 - u, 0, 1); // step out to it
          else if (clip && clip !== 'serve' && p.low && u > 0.3) { if (out.reach) lx = clamp(f / K - 0.35, 0.3, 0.85); if (u < 2 && lx) out.f1x += (lx - out.f1x) * clamp((u - 0.3) * 1.6, 0, 1) * 0.8; } }
        if (dive) { // racket hand follows the shuttle at full stretch
          const b = target || info.ball; out.reach = null; if (b && dive < 24) { const [f, r] = local(b.x - info.x, b.z - info.z), D = Math.hypot(f - 0.95, r, b.y - info.y - 0.4), k = target ? clamp(1 - (dive - hitAt) / 7, 0, 1) : clamp(1.7 - D, 0, 1); if (k > 0.01) out.reach = { p: [f / K, Math.max(0.08, (b.y - info.y) / K), r / K], w: k * k * (3 - 2 * k) }; }
        }
        if (clip && !p.low && !bh && target && u < 1.6) out.ll += clamp((target.z - info.z) * d, -0.8, 0.3) * 22 * clamp(u * 1.4, 0, 1) * clamp((1.6 - u) * 2.5, 0, 1);
        // 4. Eyes on the shuttle
        if (info.ball) { const [f, r] = local(info.ball.x - info.x, info.ball.z - info.z), a = Math.atan2(info.ball.y - info.y - 1.5, Math.max(0.5, Math.hypot(f, r))) / RAD; look += (clamp(a * 0.6, -26, 40) - look) * ease(12); turn += (clamp(aim * 1.1 - yaw, -1, 1) - turn) * ease(12); } else { look *= 1 - ease(8); turn *= 1 - ease(8); }
        out.head = out.head * 0.5 + look * 0.8; out.turn = turn; out.sway = sway; return out;
      },
    };
  }

  // ---- Small vector helpers on plain [forward, up, right] arrays
  const K = 0.95, LEN = 0.5; // body scale; hand to racket head
  const add = (p, d, k = 1) => [p[0] + d[0] * k, p[1] + d[1] * k, p[2] + d[2] * k], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const len = a => Math.hypot(a[0], a[1], a[2]), unit = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], mix = (a, b, t) => add(a, sub(b, a), t);
  const swing = (deg, out) => unit([Math.cos(deg * RAD), Math.sin(deg * RAD), out]); // direction in the swing plane, leaning outward

  // Two-bone reach: joint and end point, bending toward `pole`
  function ik(a, t, l1, l2, pole) {
    const d = sub(t, a), D = clamp(len(d), 0.05, l1 + l2 - 0.003), n = unit(d), k = (l1 * l1 - l2 * l2 + D * D) / (2 * D), h = Math.sqrt(Math.max(0, l1 * l1 - k * k));
    const q = sub(pole, a), o = unit(sub(q, [n[0] * dot(q, n), n[1] * dot(q, n), n[2] * dot(q, n)])); return [add(add(a, n, k), o, h), add(a, n, D)];
  }

  // Pose -> joint positions
  function solve(P) {
    const pel = [P.px, P.hip, 0];
    for (const n of ['f1', 'f2']) { const dx = P[n + 'x'] - pel[0], dz = P[n + 'z'], lift = P[n + 'y'] + 0.06 + Math.sin(clamp(P[n + 'a'], 0, 80) * RAD) * 0.11; pel[1] = Math.min(pel[1], lift + Math.sqrt(Math.max(0.05, 0.84 * 0.84 - dx * dx - dz * dz * 0.7))); }
    const axis = (tw, max) => [Math.sin(tw * max), 0, Math.cos(tw * max)], SA = [Math.sin(P.tw * 1.35 - (P.twist || 0)), 0, Math.cos(P.tw * 1.35 - (P.twist || 0))], HA = axis(P.hw, 0.8), side = Math.sin(P.ll * RAD); let ext = [0, 0, 0], J;
    for (let pass = 0; pass < 2; pass++) { // the second pass stretches the body toward the shuttle if the arm is short
      const hip = add(pel, ext, 0.45), d1 = unit([Math.sin(P.l1 * RAD), Math.cos(P.l1 * RAD), side * 0.6]), d2 = unit([Math.sin(P.l2 * RAD), Math.cos(P.l2 * RAD), side + ext[2] * 0.6]);
      const mid = add(add(hip, d1, 0.25), ext, 0.25), neck = add(add(mid, d2, 0.31), ext, 0.3), sh = add(neck, d2, -0.07), tilt = P.st;
      const s1 = add(add(sh, SA, 0.19), [0, 1, 0], tilt), s2 = add(add(sh, SA, -0.19), [0, 1, 0], -tilt);
      const e0 = add(s1, swing(P.ua, P.uo), 0.29); let w = add(e0, swing(P.fa, P.fo), 0.28), rd = swing(P.ra, P.ro);
      if (P.reach) {
        const c = P.reach.p, D = len(sub(c, s1)), max = 0.55 + LEN;
        if (!pass && D > max) { const n = unit(sub(c, s1)), k = Math.min(0.5, D - max) * P.reach.w; ext = [n[0] * k, n[1] * k, n[2] * k]; continue; }
        let to = unit(add(unit(sub(c, s1)), [0, 1, 0], P.ua > 40 ? 0.15 : -0.05));
        if (P.hang > 0.5) for (let k = 0.95; k >= 0; k -= 0.05) { const q = unit(mix(to, rd, k)); if (len(sub(add(c, q, -LEN), s1)) < 0.545) { to = q; break; } } // racket hangs as steeply as the arm's length allows
        rd = unit(mix(rd, to, P.reach.w)); w = mix(w, add(c, rd, -LEN), P.reach.w);
      }
      const hc = add(neck, [d2[0] * 0.5, 1, d2[2] * 0.6], 0.22); let duck = [0, 0, 0]; // head centre; duck: how far the head gives way at contact
      const from = (a, b, R) => { const ab = sub(b, a), t = clamp(dot(sub(hc, a), ab) / (dot(ab, ab) || 1), 0, 1), p = add(a, ab, t), v = sub(p, hc), D = len(v); return D < R ? add([0, 0, 0], D > 0.01 ? unit(v) : [0, 0, 1], R - D) : null; };
      for (let k = 0; k < 4; k++) { const [e, h] = ik(s1, w, 0.29, 0.28, add(e0, [0, -0.02, 0.05])), hit = P.reach ? P.reach.w : 0, m = from(e, h, 0.2) || from(h, add(h, rd, LEN + 0.12), 0.21); if (!m) break; const out = m[2] < 0 && Math.abs(m[2]) < 0.05 ? [m[0], m[1], 0.05] : m; w = add(w, out, 1 - hit); duck = add(duck, m, -hit * 0.6); }
      const [e1, w1] = ik(s1, w, 0.29, 0.28, add(e0, [0, -0.02, 0.05])), eb = add(s2, swing(P.ub, P.bo), 0.28), hold = P.hold && ik(s2, P.hold, 0.29, 0.28, add(s2, [0.1, -0.5, -0.2]));
      J = { duck, hip, mid, neck, d1, d2, SA, HA, s1, s2, e1, w1, e2: hold ? hold[0] : eb, w2: hold ? hold[1] : add(eb, swing(P.fb, P.go), 0.27), rd };
      if (!P.reach) break;
    }
    const leg = (x, y, z, a, o) => { const h = add(J.hip, J.HA, o), r = clamp(a, -30, 80) * RAD, up = a > 0 ? Math.sin(r) : 0, t = [x + up * 0.03, y + 0.06 + up * 0.11, z], [k, e] = ik(h, t, 0.43, 0.43, add(mix(h, t, 0.5), [1, 0.1, o * 2.4])); return { h, k, a: e, r }; };
    J.l1 = leg(P.f1x, P.f1y, P.f1z, P.f1a, 0.095); J.l2 = leg(P.f2x, P.f2y, P.f2z, P.f2a, -0.095);
    J.g = add(J.w1, J.rd, 0.02); J.c = add(J.g, J.rd, LEN); J.tip = add(J.g, J.rd, LEN + 0.15); J.throat = add(J.g, J.rd, LEN - 0.22); return J;
  }

  // ---- Skin
  const lin = {}, rgb = (hex, k = 0) => { const id = hex + k; if (!lin[id]) { const c = new THREE.Color(hex); if (k) c.lerp(new THREE.Color(k > 0 ? '#fff2d8' : '#0a0d26'), Math.abs(k)); lin[id] = [c.r, c.g, c.b]; } return lin[id]; };
  function strings() {
    const e = document.createElement('canvas'); e.width = e.height = 128; const c = e.getContext('2d'); c.strokeStyle = 'rgba(255,255,255,.75)'; c.lineWidth = 2; c.beginPath(); c.arc(64, 64, 63, 0, 7); c.clip(); c.fillStyle = 'rgba(255,255,255,.12)'; c.fillRect(0, 0, 128, 128);
    for (let i = 4; i < 128; i += 11) { c.moveTo(i, 0); c.lineTo(i, 128); c.moveTo(0, i); c.lineTo(128, i); } c.stroke(); const t = new THREE.CanvasTexture(e); t.anisotropy = 4; return t;
  }
  let net;

  function create3d(scene) {
    const MAX = 9000, pos = new Float32Array(MAX * 3), col = new Float32Array(MAX * 3), geo = new THREE.BufferGeometry(); let n = 0, X, Z, Y, fx, fz, rx, rz, Q = K;
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage));
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.72, side: THREE.DoubleSide })); mesh.castShadow = true; mesh.frustumCulled = false; scene.add(mesh);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: net || (net = strings()), transparent: true, depthWrite: false, side: THREE.DoubleSide })); face.matrixAutoUpdate = false; face.frustumCulled = false; scene.add(face);

    const world = p => [X + (fx * p[0] + rx * p[2]) * Q, Y + p[1] * Q, Z + (fz * p[0] + rz * p[2]) * Q];
    const vert = (p, c, j) => { if (n >= MAX) return; const k = n * 3; pos[k] = X + (fx * p[0] + rx * p[2]) * Q; pos[k + 1] = Y + p[1] * Q; pos[k + 2] = Z + (fz * p[0] + rz * p[2]) * Q; col[k] = c[0] * j; col[k + 1] = c[1] * j; col[k + 2] = c[2] * j; n++; };
    const tri = (a, b, c, q) => { const j = 0.93 + (n * 7 % 11) / 11 * 0.14; vert(a, q, j); vert(b, q, j); vert(c, q, j); }; // tiny per-facet variation
    // Join rings of points; colour can change per band
    const loft = (R, cols, capA = true, capB = true) => {
      const m = R[0].length; for (let i = 0; i < R.length - 1; i++) { const q = Array.isArray(cols[0]) ? cols[Math.min(i, cols.length - 1)] : cols; for (let j = 0; j < m; j++) { const k = (j + 1) % m; tri(R[i][j], R[i][k], R[i + 1][j], q); tri(R[i][k], R[i + 1][k], R[i + 1][j], q); } }
      const cap = (r, q) => { for (let j = 1; j < m - 1; j++) tri(r[0], r[j], r[j + 1], q); }; if (capA) cap(R[0], Array.isArray(cols[0]) ? cols[0] : cols); if (capB) cap(R[R.length - 1], Array.isArray(cols[0]) ? cols[cols.length - 1] : cols);
    };
    const ring = (c, u, v, a, b, m = 6, o = 0.3) => { const r = []; for (let j = 0; j < m; j++) { const t = j / m * 6.2832 + o; r.push(add(add(c, u, Math.cos(t) * a), v, Math.sin(t) * b)); } return r; };
    const frame = (d, ref) => { let u = sub(ref, [d[0] * dot(ref, d), d[1] * dot(ref, d), d[2] * dot(ref, d)]); if (len(u) < 0.05) u = cross(d, [0.3, 0.2, 1]); u = unit(u); return [u, cross(d, u)]; };
    const tube = (a, b, S, q, m = 6, ref = [1, 0.2, 0.1]) => { const [u, v] = frame(unit(sub(b, a)), ref); loft(S.map(([t, r, r2]) => ring(mix(a, b, t), u, v, r, r2 || r, m)), q); };

    function head(J, P, w) {
      const yaw = P.turn || 0, up0 = unit(add([J.d2[0] * 0.5, 1, J.d2[2] * 0.7], [0, 0, 0])), t = clamp(P.head - P.l2 * 0.25, -45, 50) * RAD;
      let f = [Math.cos(yaw), 0, Math.sin(yaw)]; f = unit(sub(f, [up0[0] * dot(f, up0), up0[1] * dot(f, up0), up0[2] * dot(f, up0)])); const r = unit(cross(f, up0)), F = add([f[0] * Math.cos(t), f[1] * Math.cos(t), f[2] * Math.cos(t)], up0, Math.sin(t)), U = unit(cross(r, F));
      const o = add(add(add(J.neck, up0, 0.2), F, 0.015), J.duck), g = 1.14, H = (x, y, z) => add(add(add(o, F, x * g), U, y * g), r, z * g), skin = rgb(w.skin), hair = rgb(w.hair), hair2 = rgb(w.hair, 0.035), dark = rgb('#15121c');
      // ring of a head-shaped slice: front, back and side radius
      const slice = (y, fr, bk, sd, x = 0) => { const q = []; for (let j = 0; j < 8; j++) { const a = j / 8 * 6.2832 + 0.39, c = Math.cos(a), s = Math.sin(a); q.push(H(x + (c > 0 ? fr : bk) * c * 1.06, y, sd * s * 1.06)); } return q; };
      loft([slice(-0.16, 0.085, -0.02, 0.035, 0.02), slice(-0.11, 0.115, 0.03, 0.078), slice(-0.03, 0.128, 0.095, 0.1), slice(0.06, 0.122, 0.12, 0.103), slice(0.13, 0.09, 0.11, 0.08)], skin);
      loft([[H(0.12, 0.03, -0.016), H(0.12, 0.03, 0.016), H(0.12, -0.05, 0.022), H(0.12, -0.05, -0.022)], [H(0.13, 0.02, -0.004), H(0.13, 0.02, 0.004), H(0.165, -0.04, 0.01), H(0.165, -0.04, -0.01)]], rgb(w.skin, 0.12)); // nose
      if (w.style !== 'visor') for (const s of [-1, 1]) { loft([[H(0.118, 0.035, s * 0.028), H(0.105, 0.035, s * 0.066), H(0.105, 0.005, s * 0.066), H(0.12, 0.005, s * 0.03)], [H(0.13, 0.032, s * 0.03), H(0.114, 0.032, s * 0.064), H(0.114, 0.008, s * 0.064), H(0.132, 0.008, s * 0.032)]], dark); loft([[H(0.118, 0.07, s * 0.02), H(0.1, 0.066, s * 0.075), H(0.1, 0.05, s * 0.075), H(0.118, 0.052, s * 0.02)], [H(0.135, 0.07, s * 0.02), H(0.115, 0.066, s * 0.073), H(0.115, 0.05, s * 0.073), H(0.135, 0.052, s * 0.02)]], hair); }
      else { loft([slice(-0.005, 0.146, -0.05, 0.108), slice(0.05, 0.146, -0.05, 0.112)], rgb('#10131c')); }
      // Hair: a shell that is open over the face
      const top = w.style === 'flat' ? [slice(0.2, 0.12, 0.13, 0.11), slice(0.25, 0.11, 0.12, 0.1)] : [slice(0.17, 0.105, 0.125, 0.1), slice(0.215, 0.04, 0.06, 0.045)];
      loft([slice(-0.09, -0.05, 0.1, 0.09), slice(-0.02, -0.02, 0.135, 0.116), slice(0.07, 0.03, 0.148, 0.12), slice(0.092, 0.138, 0.145, 0.12), ...top], [hair, hair, hair, hair2, hair]);
      if (w.style === 'spike') [[0.08, 0.17, 0, 0.09], [0.04, 0.18, 0.06, 0.05], [0.04, 0.18, -0.06, 0.05], [-0.03, 0.19, 0.02, 0.0], [-0.08, 0.15, 0.06, -0.08], [-0.08, 0.15, -0.06, -0.08], [-0.12, 0.06, 0, -0.12]].forEach(([x, y, z, k], i) => { const c = H(x, y, z), tp = H(x + k * 0.6, y + (i === 6 ? 0.02 : 0.1), z * 1.7); tube(c, tp, [[0, 0.055], [1, 0.004]], i % 2 ? hair2 : hair, 4); });
      if (w.style === 'band') { loft([slice(0.055, 0.136, 0.156, 0.126), slice(0.105, 0.138, 0.156, 0.126)], rgb('#ffffff')); [[0.09, 0.03], [0.03, -0.05], [0.05, 0.07]].forEach(([x, z]) => tube(H(x - 0.05, 0.16, z), H(x + 0.06, 0.225, z), [[0, 0.055], [1, 0.012]], hair2, 5)); }
      if (w.style === 'visor') loft([slice(0.07, 0.138, 0.152, 0.124), slice(0.1, 0.138, 0.152, 0.124)], rgb(w.trim));
      if (w.style === 'bun') { tube(H(-0.1, 0.14, 0), H(-0.2, 0.22, 0), [[0, 0.035], [0.3, 0.07], [0.75, 0.065], [1, 0.02]], hair2, 6); }
      if (w.style === 'pony') { const sw = P.sway || 0, a = H(-0.13, 0.12, 0), b = H(-0.24 - Math.abs(sw) * 0.05, 0.1 + Math.abs(sw) * 0.06, 0), c = H(-0.28 + sw * 0.12, -0.1 + Math.abs(sw) * 0.2, 0); tube(a, b, [[0, 0.03], [0.4, 0.045], [1, 0.05]], hair2, 5); tube(b, c, [[0, 0.05], [0.5, 0.055], [1, 0.008]], hair, 5); }
    }

    return {
      mesh, face, setVisible(v) { mesh.visible = face.visible = v; },
      /* at: feet in the world. side: which half. Returns joints and a local->world function. */
      draw(who, P, at, side, scale = 1) {
        const a = P.yaw || 0, c = Math.cos(a), s = Math.sin(a), d = -side; X = at.x; Y = at.y; Z = at.z; fx = d * c; fz = d * s; rx = -d * s; rz = d * c; Q = K * scale; n = 0;
        const J = solve(P), skin = rgb(who.skin), top = rgb(who.top), trim = rgb(who.trim), short = rgb(who.shorts), sock = rgb(who.sock), sh = rgb(who.shoe), white = rgb('#f7f8fb');
        const arm = (s0, e, w) => {
          tube(s0, e, [[0, 0.058], [0.35, 0.062], [1, 0.044]], skin); tube(e, w, [[0, 0.046], [0.35, 0.053], [1, 0.03]], skin); const h = unit(sub(w, e)); tube(w, add(w, h, 0.09), [[0, 0.03], [0.5, 0.05], [1, 0.03]], skin);
          tube(add(s0, unit(sub(e, s0)), -0.03), mix(s0, e, 0.5), [[0, 0.062], [0.35, 0.09], [0.82, 0.083], [1, 0.082]], [top, top, trim]);
        };
        const leg = (L, z) => {
          tube(L.h, L.k, [[0, 0.09], [0.5, 0.092], [1, 0.06]], skin); tube(L.k, L.a, [[0, 0.06], [0.3, 0.076], [0.72, 0.05], [1, 0.042]], skin); tube(mix(L.k, L.a, 0.66), L.a, [[0, 0.056], [1, 0.048]], sock);
          const f = [Math.cos(L.r), -Math.sin(L.r), z], up = [Math.sin(L.r), Math.cos(L.r), 0], b = add(L.a, up, -0.015); tube(add(b, f, -0.09), add(b, f, 0.21), [[0, 0.045, 0.045], [0.25, 0.062, 0.056], [0.6, 0.05, 0.06], [1, 0.022, 0.036]], sh, 6, up); const q = add(b, up, -0.04); tube(add(q, f, -0.1), add(q, f, 0.22), [[0, 0.018, 0.05], [0.6, 0.018, 0.066], [1, 0.018, 0.04]], white, 6, up);
          tube(add(L.h, [0, 0.04, 0]), mix(L.h, L.k, 0.66), [[0, 0.1], [0.3, 0.122], [0.88, 0.126], [1, 0.127]], [short, short, rgb(who.trim, -0.1)]);
        };
        leg(J.l1, 0.12); leg(J.l2, -0.12);
        // Torso: rings that twist from the hip line to the shoulder line
        const R = [[-0.1, 0.125, 0.105], [0.02, 0.145, 0.112], [0.24, 0.14, 0.108], [0.45, 0.158, 0.114], [0.62, 0.182, 0.12], [0.72, 0.192, 0.12], [0.88, 0.182, 0.108], [0.98, 0.1, 0.075], [1.02, 0.062, 0.06]].map(([v, wd, dp]) => {
          const c = v < 0.45 ? mix(J.hip, J.mid, v / 0.45) : mix(J.mid, J.neck, (v - 0.45) / 0.55), k = clamp(v * 1.15, 0, 1), W = unit(mix(J.HA, J.SA, k)), U = unit(mix(J.d1, J.d2, k)), W2 = unit(sub(W, [U[0] * dot(W, U), U[1] * dot(W, U), U[2] * dot(W, U)])); return ring(c, W2, cross(U, W2), wd, dp, 8, 0.39);
        });
        loft(R, [short, top, top, top, trim, top, top, top]);
        tube(add(J.neck, J.d2, -0.05), add(J.neck, J.d2, 0.11), [[0, 0.062], [1, 0.056]], rgb(who.skin, -0.12)); head(J, P, who);
        arm(J.s2, J.e2, J.w2); arm(J.s1, J.e1, J.w1);
        // Racket
        const g = J.g, r = J.rd; tube(add(g, r, -0.08), add(g, r, 0.13), [[0, 0.022], [1, 0.019]], rgb('#1b1d26'), 5); tube(add(g, r, 0.13), add(g, r, LEN - 0.14), [[0, 0.01], [1, 0.01]], rgb('#cfd6e2'), 4);
        const ref = unit(add([Math.abs(r[1]) + 0.1, 0, 0], [0, 1, 0], Math.abs(r[0]))), sd = unit(cross(ref, r)), nn = cross(r, sd), M = 14, el = (t, k) => add(add(J.c, r, Math.cos(t) * 0.155 * k), sd, Math.sin(t) * 0.122 * k), q = rgb(who.racket);
        for (let j = 0; j < M; j++) { const A = j / M * 6.2832, B2 = (j + 1) / M * 6.2832, o = [1.09, 0.93], y = 0.012, k = [[A, o[0]], [B2, o[0]], [B2, o[1]], [A, o[1]]].map(([t, m]) => el(t, m)); const f = k.map(p => add(p, nn, y)), b = k.map(p => add(p, nn, -y)); tri(f[0], f[1], f[2], q); tri(f[0], f[2], f[3], q); tri(b[0], b[1], b[2], q); tri(b[0], b[2], b[3], q); tri(f[0], f[1], b[1], q); tri(f[0], b[1], b[0], q); }
        const C = world(J.c), e1 = sub(world(add(J.c, r, 0.29)), C), e2 = sub(world(add(J.c, sd, 0.228)), C), e3 = sub(world(add(J.c, nn, 0.1)), C); face.matrix.set(e2[0], e1[0], e3[0], C[0], e2[1], e1[1], e3[1], C[1], e2[2], e1[2], e3[2], C[2], 0, 0, 0, 1);
        geo.setDrawRange(0, n); geo.attributes.position.needsUpdate = geo.attributes.color.needsUpdate = true; J.world = world; return J;
      },
      // Racket head position only, for the swing streak between frames
      edge(P, at, side) { const a = P.yaw || 0, c = Math.cos(a), s = Math.sin(a), d = -side, J = solve(P), w = p => [at.x + (d * c * p[0] - d * s * p[2]) * K, at.y + p[1] * K, at.z + (d * s * p[0] + d * c * p[2]) * K]; return [w(J.tip), w(J.throat)]; },
      toLocal(P, at, side, w) { const a = P.yaw || 0, d = -side, f = (w.x - at.x) * d, r = (w.z - at.z) * d; return [(f * Math.cos(a) + r * Math.sin(a)) / K, (w.y - at.y) / K, (r * Math.cos(a) - f * Math.sin(a)) / K]; },
    };
  }
  root.Athlete = { CAST, POSES, CLIPS, animator, create3d };
})(window);
