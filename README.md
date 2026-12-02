# Cue

An AI sales copilot and practice partner that runs entirely in your browser. You bring your own LLM key. Nothing else is hosted.

Live: https://cue-six-lac.vercel.app

## Three modes

- Learn with a coach: Theo, Ray and Nora teach discovery, objections and closing, then drill you.
- Practice with a buyer: a voiced AI buyer (Dana, Marcus, Sam) plays the prospect on a call you run.
- Real call, silent copilot: Cue listens to both sides of a live call and shows one cue at a time, citing the document and the transcript line behind it. It never speaks.

## Try it in 2 minutes

1. Open the live link in Chrome or Edge.
2. Go to Settings > AI connection, pick Anthropic, OpenAI or Groq, paste a key and click Test connection.
3. Pick Theo or Real call on the home screen and start. The speech and voice models install on first call.

The built-in bots already know a sample product brief (Raspberry Pi 5), so Real call shows grounded cues with no setup. Replace it from the Live copilot bot (menu > Edit).

## Latency

Measured in this project on Chrome with WebGPU:

| Stage | Time |
| --- | --- |
| Speech end to transcript (Whisper small.en, WebGPU) | 0.47 to 0.77 s |
| Phonon voice, text to first audio | about 15 to 20 ms |
| Practice reply, typed turn to first audio | about 0.4 s |
| Cue pipeline, transcript to cue on screen | Clear objections, competitor mentions and questions: often before the speaker finishes (speculative start on stable partials). Other cues: about 1.2 s. Measured with mocked LLM timing (300 ms first token). |

Every cue shows its per-stage latency in the app.

## Architecture

```
                      your browser tab (static site, no server)
 +--------------------------------------------------------------------------+
 |  mic / shared tab                                                        |
 |        |                                                                 |
 |        v                                                                 |
 |   RNNoise --> Silero VAD --> Whisper STT (WebGPU, WASM fallback)         |
 |                                  |                                       |
 |                                  v                                       |
 |             Real call: cue engine      Learn/Practice: coach or buyer    |
 |             (bot docs in IndexedDB)    (bot docs in IndexedDB)           |
 |                      |                        |                          |
 |                      +-----------+------------+                          |
 |                                  v   text only, your key                 |
 |                  LLM API (Anthropic / OpenAI / Groq)                     |
 |                                  |                                       |
 |                                  v                                       |
 |             cue + source          Phonon TTS (spoken reply)              |
 |                                                                          |
 |  post-call: summary, follow-up email, CRM diff, moments                  |
 +--------------------------------------------------------------------------+
```

## Privacy

- No Cue server exists. Nothing is uploaded to one.
- Audio is processed on your device. Transcripts and call history live in IndexedDB.
- The only data that leaves the device is text (transcript lines and document excerpts) sent to the LLM provider you chose, directly from your browser with your own key.
- Your key is encrypted with WebCrypto before it is stored. Settings > Privacy deletes everything stored locally.

## Stack

Next.js 16 static export, React, Tailwind v4, Base UI, Dexie (IndexedDB), zod, Whisper and Silero VAD via ONNX Runtime and Transformers.js, RNNoise (WASM), Phonon TTS, WebGPU. TypeScript monorepo with pnpm, Vitest, Biome and Playwright.

## Credits

Speech and voice models: OpenAI Whisper, Silero VAD, RNNoise, Phonon. Adapted code from Space UI (MIT). See `THIRD_PARTY_NOTICES.md`.

## Features

- Practice voices: each bot has its own voice, chosen with a Preview button in the bot editor. The voice downloads on first use.
- Turn pace: Patient, Balanced or Quick sets how long the prospect waits after you pause. A small Smart-Turn model (optional download) catches finished thoughts. A prospect line you cut off shows a trailing "…" in the transcript and in post-call moments.
- Speech model: Whisper in a web worker (small.en on WebGPU, base.en on WASM), with RNNoise denoising the microphone first.
- Install voice models: the home screen or Settings > Voice models installs every missing model in one click, speech to text first.
- Knowledge lives in bots. The built-in Live copilot bot (Real call on the home screen, menu > Edit) holds the docs, methodology (MEDDPICC, BANT, SPICED or custom) and competitor names the silent cue engine uses. Practice bots carry their own.
- Mic picker: choose the microphone in Settings, Audio, or from the call panel, which also shows the active mic.
- In-call sharing: add or swap the prospect channel mid-call with Tab, Screen or Window.
- Dev mode badge: with `?dev=1` the header shows which parts are scripted stand-ins, such as the LLM, voice, speech to text and model downloads.

## Layout

```
apps/web          Next.js 16 static export: / (new call setup, Theo preselected; /live is the same screen and takes ?mode= and ?bot=), /post?id=, /history, /settings, /diagnostics (linked from Settings > Voice models)
packages/shared   zod schemas and inferred types, the single source of truth
packages/core     interfaces for audio, STT, TTS, cue engine, LLM client, store
packages/ui       tokens, Tailwind v4 theme, Base UI primitives, WebGPU orb with CSS fallback
e2e               Playwright smoke tests
```

## Quick start

Needs Node 22 or newer and pnpm 12 (`packageManager` pins pnpm@12.18.0; `corepack enable` picks it up).

```
pnpm install
pnpm dev                                 # http://localhost:3000, opens the New call screen
```

Install the voice models from the home screen or Settings > Voice models, pick a turn pace, and choose your microphone under Audio.

Add your API key in the app: open Settings > AI connection at `/settings?tab=ai` (the home screen links there). Pick Anthropic, OpenAI or Groq, paste the key, then click Test connection. The key is encrypted and saved only after the test passes.

`pnpm dev` sends the COOP and COEP headers from `apps/web/public/_headers`, so `crossOriginIsolated` is true there (Chrome, Edge, Firefox).

Production build and local preview with the same headers:

```
pnpm build                               # static site in apps/web/out
node scripts/serve-static.mjs            # http://localhost:3200 (PORT or a second argument changes it)
```

## Commands

```
pnpm typecheck
pnpm test         # vitest
pnpm lint         # biome
pnpm exec playwright install chromium   # once
pnpm e2e
```

`pnpm e2e` runs against `next dev`, which allows the in-memory dev services (`?dev=1`). A production build ignores that unless it is built with `NEXT_PUBLIC_CUE_ALLOW_DEV=1`, so to run the e2e specs against a static build use:

```
NEXT_PUBLIC_CUE_ALLOW_DEV=1 pnpm build
E2E_TARGET=static pnpm e2e
```

`?dev=1` adds a scripted model; `&stt=real` runs the real Whisper engine and `&tts=real` the real Phonon voice. The tab-audio spec shares a real browser tab, so it runs in Chromium's new headless mode.

Never deploy a build made with `NEXT_PUBLIC_CUE_ALLOW_DEV=1`.

## Deploy

`pnpm build` writes a fully static site to `apps/web/out`. Upload it to any static host.

Response headers: a static export cannot set headers from `next.config`, so the host must send the set in `apps/web/public/_headers`:

```
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: credentialless
Content-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' 'unsafe-eval' blob:; ...
Referrer-Policy: no-referrer
X-Content-Type-Options: nosniff
Permissions-Policy: microphone=(self), display-capture=(self)
```

COOP and COEP make the page cross-origin isolated, which WASM threads (`SharedArrayBuffer`) need. The CSP allows `connect-src` only to this origin, the three LLM APIs and Hugging Face (speech model downloads). `script-src` keeps `'unsafe-inline'` because the static export inlines Next's bootstrap scripts and their hashes change per build, and `'unsafe-eval'` because the Emscripten speech runtimes build call wrappers with `new Function`. Add any new network host to `connect-src` in both `_headers` and `vercel.json`.

- Cloudflare Pages reads `apps/web/public/_headers`, which ships in the build.
- Vercel reads `vercel.json` at the repo root, which also sets the install and build commands and the output directory.
- `next dev` reads the same `_headers` file in `next.config.ts` and adds websocket access for hot reload.
- `node scripts/serve-static.mjs` serves `apps/web/out` with the headers from its `_headers` file.

`credentialless` is used instead of `require-corp` because model CDNs and script hosts then do not each need to send `Cross-Origin-Resource-Policy`. Chrome and Edge support it (Chrome 96+); Firefox 119+ does too. Safari does not, so there is no isolation there. Check it with `crossOriginIsolated` in the console. Calls to the LLM APIs are CORS `fetch` requests and are unaffected by either value.

## Browser support

- Chrome and Edge: full (tab audio via `getDisplayMedia`, Document Picture-in-Picture overlay, WebGPU orb). See Audio sources for what each share carries.
- Firefox and Safari: microphone only. No tab capture or overlay, and the orb falls back to CSS.

## Audio sources

Cue hears two channels: you (the microphone) and the prospect (a screen share). Both can be changed during a call.

- Microphone: pick it in Settings, Audio, or from the Call tools section of the call panel. The choice is saved as `micDeviceId`. If the saved device is unplugged, Cue uses the system default and keeps the choice for when it returns.
- Prospect: Share, in the call panel or the notice that appears on a mic-only call, offers Tab, Entire screen and Window. The browser's own picker decides what is shared, so Cue reports what it actually got. Chrome's Stop sharing removes the prospect channel and the notice returns.

| What you share | Audio | Notes |
| --- | --- | --- |
| Tab (recommended) | Yes, when "Share tab audio" is ticked | All platforms in Chrome and Edge. |
| Entire screen | Windows and ChromeOS only | Tick "Share system audio". macOS and Linux share no audio. |
| Window | No | Chrome offers no window audio on any platform. Share the call tab instead. |

Firefox and Safari have no tab capture, so only the microphone is available there.

## Licenses

Apache-2.0. Adapted code from Space UI (MIT) is listed in `THIRD_PARTY_NOTICES.md`.
