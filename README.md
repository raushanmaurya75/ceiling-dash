# Ceiling Dash

A one-tap arcade runner. You are a little bean sprinting down a narrow lane.
**Tap to flip gravity**: the bean drops to the floor, taps again and it snaps up to
the ceiling. Dodge the coral blocks, collect amber orbs, and keep the run alive.

## The twist

Orbs are not just points. Every orb you collect adds to a **streak**, and the streak
multiplies the value of the next orb (up to **x5**). An orb that scrolls past you
untouched breaks the streak back to x1. So the safe line and the scoring line are
different lines, and every dodge becomes a small decision.

## How to play

- **Tap** anywhere (or press **Space** / **Enter**) to flip between floor and ceiling.
- Coral blocks block one side of the lane. Flip to the open side.
- Amber orbs raise your streak. Missed orbs reset it.
- One collision ends the run.
- **P** or **Esc** pauses. The game also pauses itself when the tab is hidden.

## Run it

```bash
python3 -m http.server 8000
# open http://localhost:8000
```

Or just open `index.html` in a browser.

## What is inside

| File | Purpose |
| --- | --- |
| `index.html` | Canvas, HUD, start / pause / game over screens |
| `styles.css` | Light cream, coral and teal theme; portrait and desktop layouts |
| `game.js` | Loop, physics, spawning, collisions, particles, screen shake, Web Audio sound |

No frameworks, no build step, no network requests: every visual is drawn on canvas
and every sound is synthesised with the Web Audio API, so the whole game is about
about 30 KB and starts instantly. The best score and the sound preference live in
`localStorage`.

## Controls

| Action | Touch | Mouse / keyboard |
| --- | --- | --- |
| Flip | Tap | Click, Space, Enter |
| Pause | HUD button | P, Esc, HUD button |
| Restart | Tap after a run | Click after a run |

## License

MIT. See `LICENSE`.
