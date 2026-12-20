# ⚡ APEX CLASH — The 60-Second Chaos Engine

> **Click. Clash. Vanish.**  
> Built for **Hack Sangram | Kernel 1.0 (2026)** — **Team Kuchu Puchu** (Jit Goswami, Nilay Dutta, Hrishika Dolui, Raj Barman)

A **zero-login, zero-database, browser-based 1v1 2D martial arts arcade fighting game** capped strictly at **60 seconds**.

---

## 🎮 Original Playable Roster

| Fighter | Title | Style | Signature Special |
| :--- | :--- | :--- | :--- |
| **KAIZEN** | The Void Ronin | Balanced Assassin | `SHADOW STEP` — Blink behind your rival with a void cross-slash |
| **BLAZE** | The Ember Striker | Rushdown Brawler | `SOLAR FANG` — Blazing meteor dash punch |
| **ZENITH** | The Storm Lancer | Range Zoner | `VOLT SURGE` — Crackling cyan lightning glaive wave |
| **HENA** | The Crimson Lotus | Agile Acrobat | `PETAL REAP` — Backflip throwing 3 razor lotus fans |

All character portraits (`assets/*.jpg`) and the midnight rooftop dojo arena (`assets/arena.jpg`) are **original generated artwork**, paired with fluid 60 FPS articulated canvas fighters and procedural Web Audio SFX (100% offline-ready).

---

## 🔥 Innovation & Chaos Mechanics

1. **Last-15s "Ninja Overdrive"** (triggers at the 45s mark):
   - Dramatic crimson sky shift, lightning & warning siren
   - **Increased speed** & **2× attack damage**
   - **Shrinking laser hazard walls** close in from both edges dealing tick damage
2. **Zero-Database Transient Architecture**:
   - Click the **`RAM: ... • ZERO DB`** pill in the top bar anytime to inspect live room state bytes, TTL countdown, and active storage mode—or trigger a **manual memory wipe**.
   - Optional `server.js` uses **zero npm dependencies** and stores active rooms strictly in volatile Node.js `Map` objects with automatic TTL self-destruct timers.
3. **Cross-Device Fluidity**:
   - PC keyboard controls **and** auto-detected mobile on-screen touch controls (also toggleable via the `TOUCH` button in the top bar).

---

## 🚀 How to Run

### Option 1 — Instant Zero-Install (Works Right Now!)
Just open `index.html` in any modern browser!
- **vs AI Assassin**: Instant solo demo (Easy / Normal / Brutal)
- **Random Match (Online 1v1)**: Auto-pairs two players in an ephemeral matchmaking queue (cross-device via `server.js` WebSocket queue, or dual-tab via `BroadcastChannel`)
- **1v1 Link / Code**: Generates a 6-character room code and `?room=XXXXXX` invite link—friends can join by entering the code or opening the link (with instant dual-tab sync via `BroadcastChannel` or cross-device via `server.js`)

### Option 2 — Cross-Device Live 1v1 (Optional Node.js Server)
When Node.js is available, run **with zero `npm install`**:
```bash
node server.js
```
Open `http://localhost:3000` (or share your LAN/deployed URL). Player 1 creates an ephemeral `?room=XXXXXX` link, Player 2 clicks it on their laptop or phone, fights for 60 seconds, and the room wipes completely from server RAM when finished!

---

## 🕹️ Controls

| Action | Keyboard | Touch |
| :--- | :--- | :--- |
| Move | `A` / `D` or `←` / `→` | `◀` / `▶` |
| Jump / Double Jump | `W` / `↑` / `Space` | `▲` |
| Light Attack (3-hit chain) | `F` or `J` | `ATK` |
| Heavy Attack (Guard break) | `G` or `K` | `HVY` |
| Special Technique | `H` or `L` | `SPC` |
| Block / **Perfect Parry** | `S` or `↓` | `BLK` |
| Dash / Dodge | `Shift` or `/` | `DSH` |

> **Pro Tip:** Tap Block right before an attack lands (`< 160ms`) to trigger a **PERFECT PARRY**—stuns the attacker, plays a golden shockwave, and refills your Special meter!
