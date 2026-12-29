# Who's the Glitch?

A 3D robot party game for kids that runs in the browser.

Cute robots are fixing their spaceship, but one of them is secretly the **Glitch**. When nobody is looking, the Glitch zaps robots with a Petrify Ray and turns them to stone. Do your tasks, find the stone robots, call a meeting and vote the Glitch out!

**Play:** https://koon5666.github.io/whos-the-glitch/

## How to play

- **Helpers** walk to the glowing **!** machines and finish their tasks. When the team task bar is full, Helpers win.
- **The Glitch** turns robots to stone, sneaks through teleporters and sabotages the ship. It wins when there are as many Glitches as other robots.
- **Meetings:** report a stone robot or ring the bell on the big table, then talk and vote.
- **Special roles:** the Detective scans robots, the Guardian gives shields, the Mechanic uses teleporters, and the Prankster wins if you vote them out.

| Key | Action |
|---|---|
| W A S D / arrows | walk |
| mouse drag, wheel | turn and zoom the camera |
| E / Space | use, do a task |
| R | report a stone robot |
| Q | your power (Petrify, Scan, Shield) |
| G | sabotage (Glitch only) |
| M | map |
| Esc | pause |

On a phone or tablet, drag on the left side to walk and on the right side to turn.

## Run it on your computer

The game is plain HTML, CSS and JavaScript (three.js is included in `vendor/`), so any static web server works:

```
python3 -m http.server 8981
```

Then open http://localhost:8981.

## Tests

```
npm install
node test/sim.test.mjs 80      # 240 games played only by bots
node test/e2e.test.mjs         # real Chrome, desktop and phone (needs Google Chrome and the server above)
node test/minigames.test.mjs   # the 12 task mini-games
```
