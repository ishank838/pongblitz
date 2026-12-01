# PongBlitz — Full Project Context Prompt

> Paste this into any AI tool (Claude, ChatGPT, Gemini, etc.) to continue working on this project with full context.

---

## Project Overview

I am building **PongBlitz** — a classic Pong browser game with a modern neon dark aesthetic, designed to be monetized via display ads. The project is a **pure vanilla web app** (HTML + CSS + JS, no frameworks, no build tools). It opens directly as `index.html` in any browser.

**Live project path**: `/Users/ishankbansal/Desktop/Ishank/personel/agy-demo/`

---

## File Structure

```
agy-demo/
├── index.html   ← Page shell, semantic HTML5, ad slot containers
├── style.css    ← Dark neon glassmorphism UI + responsive layout
└── game.js      ← Full Canvas 2D game engine (pong logic + bot + audio)
```

---

## Tech Stack & Constraints

- **No frameworks** — vanilla HTML/CSS/JS only
- **Canvas 2D API** for game rendering
- **Web Audio API** for procedural sound (zero external audio files)
- **Google Fonts**: `Inter` (UI) + `Orbitron` (game headings/score)
- **No build step** — must work by opening `index.html` directly

---

## Design System

```css
:root {
  --bg:            #07080f;        /* deep dark background */
  --bg-2:          #0d0e1a;
  --player-color:  #00f5ff;        /* neon cyan  — player paddle */
  --player-glow:   rgba(0,245,255,0.4);
  --bot-color:     #ff2ef7;        /* neon magenta — bot paddle */
  --bot-glow:      rgba(255,46,247,0.4);
  --ball-color:    #ffffff;
  --ball-glow:     rgba(255,255,255,0.5);
  --accent:        #7c3aed;        /* purple accent */
  --text:          #e2e8f0;
  --text-muted:    rgba(226,232,240,0.4);
  --glass-bg:      rgba(255,255,255,0.04);
  --glass-border:  rgba(255,255,255,0.08);
  --font-game:     'Orbitron', monospace;
  --font-ui:       'Inter', sans-serif;
}
```

**Visual style**: Dark glassmorphism, neon glow via `shadowBlur`/`shadowColor`, subtle grid background on canvas, dashed center divider, center circle.

---

## Game Canvas

- **Resolution**: 800 × 500 px
- **Frame rate**: 60fps via `requestAnimationFrame`
- **Ball**: white circle, radius 8px, 8-frame motion trail, neon glow
- **Paddles**: 12×90px, rounded rect, neon glow (cyan = player left, magenta = bot right)
- **Ball physics**: angle-based deflection based on where ball hits paddle (-1 top edge → +1 bottom edge mapped to ±70°), speed increases 0.25px per paddle hit, capped at 12px/frame, starts at 5.5px/frame

---

## Confirmed Game Decisions

| Decision | Value |
|---|---|
| **Win condition** | First to **7 points** wins |
| **Player controls** | `W`/`S` and `↑`/`↓` arrow keys (both work simultaneously) |
| **Pause** | `P` key toggles pause |
| **Sound** | Web Audio API — toggle via 🔊 button |
| **Mobile** | Touch drag on canvas controls paddle |

---

## Bot AI Logic

The bot uses a **speed-capped delayed tracking** algorithm — it always targets the ball's Y position, but with a maximum movement speed per frame and a reaction delay ring buffer. This is fully deterministic (not AI/ML).

```js
const DIFFICULTY_CONFIG = {
  easy:   { botSpeed: 2.5, reactionDelay: 8  },
  medium: { botSpeed: 4.0, reactionDelay: 4  },
  hard:   { botSpeed: 6.5, reactionDelay: 1  },
};

function updateBot() {
  const { botSpeed, reactionDelay } = DIFFICULTY_CONFIG[difficulty];
  bot.delayBuffer.push(ball.y);
  if (bot.delayBuffer.length > reactionDelay) {
    bot.targetY = bot.delayBuffer.shift() - PADDLE_H / 2;
  }
  const diff = bot.targetY - bot.y;
  bot.y += Math.sign(diff) * Math.min(Math.abs(diff), botSpeed);
  bot.y = clamp(bot.y, 0, H - PADDLE_H);
}
```

**Skill mechanic**: Hitting the top/bottom 25% of the paddle sends the ball at a sharper angle. On Hard, corner shots are the primary way to score.

---

## Difficulty Descriptions (shown in UI)

```js
const DIFF_DESCRIPTIONS = {
  easy:   'Bot tracks the ball at a slow pace with an 8-frame delay — plenty of gaps to exploit.',
  medium: 'Bot tracks at moderate speed with a slight delay. Beat it with well-placed corner shots.',
  hard:   'Bot reacts almost instantly and covers the paddle fast. Corner shots are your only real option.',
};
```

---

## Sound System (Web Audio API)

All sounds are procedurally generated — no audio files.

| Event | Freq | Type | Duration |
|---|---|---|---|
| Paddle hit | ~440Hz | square | 55ms |
| Wall bounce | ~220Hz | sine | 45ms |
| Player scores | 523→659Hz | sine | 2-note sequence |
| Bot scores | 330→220Hz | sine | 2-note sequence |
| Player wins | 523→659→784Hz | sine | 3-note jingle |
| Bot wins | 330→277→220Hz | sine | 3-note descending |

---

## Ad Layout — IAB Standard Slots

The page is built to be **immediately monetizable** with any ad network (Google AdSense, etc.). Ad slot containers use exact IAB standard dimensions.

```
┌─────────────────────────────────────────────────────────┐
│          #ad-top      [728×90]  Leaderboard             │
├──────────────┬──────────────────────────┬───────────────┤
│  #ad-left    │                          │  #ad-right    │
│  [160×600]   │   GAME CANVAS 800×500    │  [160×600]    │
│  Skyscraper  │                          │  Skyscraper   │
├──────────────┴──────────────────────────┴───────────────┤
│          #ad-bottom   [728×90]  Leaderboard             │
└─────────────────────────────────────────────────────────┘
      #ad-mobile [300×250] Medium Rect (mobile only)
```

**To activate ads**: Replace `<span class="ad-label">` inside each slot div with an AdSense `<ins>` tag. No structural or CSS changes needed.

**Responsive behavior**:
- `< 1100px`: side skyscrapers (`#ad-left`, `#ad-right`) hidden
- `< 800px`: leaderboards hidden, `#ad-mobile` (300×250) shown instead

---

## Game State Machine

```
'idle' → (click START) → 'playing'
'playing' → (press P)  → 'paused'
'paused'  → (press P)  → 'playing'
'playing' → (score = 7) → 'gameover'
'gameover' → (click PLAY AGAIN) → 'idle' (resets scores)
```

---

## DOM IDs Reference

| ID | Element |
|---|---|
| `pong-canvas` | Main game canvas |
| `game-overlay` | Start/gameover overlay |
| `overlay-title` | Overlay heading |
| `overlay-sub` | Overlay subtext |
| `start-btn` | Start/Replay button |
| `diff-easy` / `diff-medium` / `diff-hard` | Difficulty buttons |
| `diff-desc` | Difficulty description text |
| `player-score` | Player score display |
| `bot-score` | Bot score display |
| `hint-sound` | Sound toggle button |
| `ad-top` | Top leaderboard ad slot |
| `ad-bottom` | Bottom leaderboard ad slot |
| `ad-left` | Left skyscraper ad slot |
| `ad-right` | Right skyscraper ad slot |
| `ad-mobile` | Mobile medium rect ad slot |

---

## What's Already Built & Working

- ✅ Full Canvas 2D game engine (ball physics, paddle collision, angle deflection)
- ✅ Player controls (W/S + arrow keys + touch)
- ✅ Bot AI with 3 difficulty levels (speed-cap + reaction delay)
- ✅ Motion trail on ball
- ✅ Neon glow on paddles and ball
- ✅ Score tracking + pop animation + first to 7 wins
- ✅ Start / pause / gameover overlays
- ✅ Web Audio API sound system (all 6 events)
- ✅ Sound toggle button
- ✅ 4 IAB-standard ad slot placeholders
- ✅ Responsive layout (side ads hide on mobile)
- ✅ Grid + center dashed divider background on canvas

---

## Suggested Next Features (not yet built)

1. **Local high score** via `localStorage` — track personal best wins/losses
2. **2-player local mode** — Player 2 uses mouse or WASD, Player 1 uses arrows
3. **Power-ups** — speed boost orb, paddle size modifier that appears on field
4. **Analytics** — Google Analytics events for difficulty chosen, game started, win/loss
5. **Combo counter** — consecutive paddle hits shown as a streak indicator
6. **Leaderboard** — backend-free leaderboard using a free service like Supabase
7. **Deploy** — GitHub Pages, Netlify, or Vercel for a live public URL

---

*This prompt was auto-generated from the full planning session for PongBlitz.*
