# Feather Smash 3D

3D badminton in the browser, seen from behind your player. **Play:** https://x383m0.github.io/feather-smash-3d/

To run it locally, open `index.html`; there is nothing to install or build.

| File | What it does |
| --- | --- |
| `js/sim.js` | Rules, players, shuttle physics in 3D. No drawing. Fixed 60 Hz `step(state, [input0, input1])` |
| `js/ai.js` | Computer player: reads the state, returns an input |
| `js/athlete.js` | Low-poly characters. `CAST` lists them, `POSES` and `CLIPS` hold the body animation |
| `js/view.js` | Arena, camera, shuttle, aiming marker, effects. Add an arena in `ARENAS` |
| `js/audio.js` | Sounds: recordings for racket hits, swings, squeaks, dives and the crowd, the rest synthesised |
| `sounds/` | The recordings. Replace an mp3 (same name), then run `node sounds/build.js` |
| `js/net.js` | Online matches |
| `js/direct.js` | Links two browsers directly when the game is on an ordinary website |
| `js/peerjs.min.js` | PeerJS 1.5.5, loaded only for direct links (MIT licence, `js/peerjs.LICENSE.txt`) |
| `js/replay.js` | Slow-motion replays of the best points |
| `js/main.js` | Mouse, keyboard, touch, menus, game loop |
| `js/three.min.js` | three.js r158, the 3D library (MIT licence, see its header) |

Tests: `node test/sim.test.js`

## Online play

The host runs the real match and sends its state about 30 times a second. The guest plays ahead on its own copy, and each message corrects it and replays the inputs the host has not used yet.

How the two pages reach each other depends on where the game runs:

- **Any website, such as GitHub Pages:** `js/direct.js` connects the two browsers directly. The free public PeerJS server only introduces them. Nobody needs an account. Set `window.PEER_SERVER` to use your own PeerJS server.
- **The claude.ai page:** the artifact `room`, for signed-in people the page is shared with.

The host's waiting screen gives an invite link (`#match=CODE`) that takes a friend straight into the match. After a match either player can start a rematch.
