# @cue/core

## Speech: Files

| Path | Role |
| --- | --- |
| `audio/capture-worklet.ts` | Worklet source as a string (Blob URL at runtime): mono downmix, stateful windowed-sinc resample to 16 kHz, 512-sample frames, RMS |
| `audio/source.ts` | `BaseSource` (listeners, smoothed level, `onEnded`), `StreamSource` (any MediaStream) |
| `audio/mic-source.ts`, `display-source.ts` | `MicSource` (rep), `DisplaySource` (prospect: tab, screen or window; `NoTabAudioError`) |
| `audio/denoise.ts` | RNNoise as an AudioWorklet node (48 kHz); `MicSource` runs the mic through it before the capture worklet |
| `stt/whisper.ts` | `WhisperEngine` and `createSttEngine`: per-stream Silero VAD, noise-floor gate, partials every 600 ms, finals at speech end |
| `stt/whisper.worker.ts`, `whisper-client.ts`, `whisper-protocol.ts` | The one Whisper worker (transformers.js, WebGPU fp16 encoder with q4 decoder, or WASM int8) and its queue: finals first, newest partial per stream |
| `stt/model.ts` | Pinned model id and revision, device choice, `speechModelFiles()` |
| `stt/gate.ts`, `stt/vad.ts`, `stt/text.ts` | Noise-floor gate and burst minimum, Silero options, cleanup and hallucination filters |
| `stt/mock.ts`, `tts/mock.ts` | Scripted STT (`feed`) and tone TTS for tests and e2e |
| `tts/phonon.ts` | `PhononEngine` |
| `assets.ts` | `speechAssets()`: URLs of the self-hosted runtime files |
| `capabilities.ts` | webgpu, simd, threads, cross-origin isolation, tab audio heuristic, Document PiP |

## Speech: Wiring

```ts
const stt = createSttEngine({ keyterms: ['Acme'] })
await stt.load((p) => setProgress(p))   // stt.device is 'webgpu' or 'wasm' afterwards

const rep = new MicSource()
const prospect = new DisplaySource()    // throws NoTabAudioError if "Share tab audio" was not ticked
for (const src of [rep, prospect]) {
  const s = stt.createStream(src.speaker)
  src.onFrame((f, t) => s.push(f, t))
  s.onPartial(showPartial)
  s.onFinal(onUtterance)
  await src.start()
}
```

## Speech: Timing contract

- `t`, `tStart`, `tEnd` are milliseconds on the `performance.now()` clock, so both speakers share a timeline. Mic capture latency (tens of ms) is not subtracted.
- Frames given to a stream are retained (it keeps them for the segment), so do not reuse a buffer after `push`.
- `vadMs` = silence waited by Silero after the last speech frame; `sttMs` = wall time from the end-of-speech decision to the final text, queueing included.

## Speech: Hosting requirements

- Cross-origin isolation (`COOP: same-origin`, `COEP: credentialless` or `require-corp`) is needed for wasm threads. Without it Whisper on WASM and phonon run single-threaded.
- Runtime files are self-hosted. `scripts/copy-speech-assets.mjs` (run by `prebuild` and `predev` in `apps/web`) copies them into `apps/web/public/speech/<package>-<version>/`:
  - `phonon-tts-*` is a whole package. `PhononEngine` loads it with a dynamic `import()` of that URL (bundler ignored), because the library starts workers and wasm from paths relative to its own files, which no bundler emits correctly.
  - `onnxruntime-web-<version>` holds the wasm for the VAD (ours) and, in a second folder, the build transformers.js bundles. The Whisper worker's `selfHostOrt` rewrites transformers.js's jsDelivr defaults to it.
  - `vad-web-*` holds `silero_vad_v5.onnx`; `web-noise-suppressor-*` holds the RNNoise worklet and wasm.
- `speechAssets()` in `src/assets.ts` is the single config every engine defaults to; `src/assets.test.ts` fails when a dependency bump leaves them stale.
- Whisper weights come from Hugging Face (`speechModelFiles()` lists them, pinned to a commit) into the `transformers-cache` bucket; the self-hosted VAD and RNNoise files are read from `cue-speech-v1` when present.

## Speech: Known limits

- Tab audio capture is desktop Chromium only. Stopping the video track is expected to keep the audio track alive; confirm in the e2e run.
- Every Whisper decode encodes a fixed 30 s window, so WASM (CPU) is several seconds per decode: partials thin out and finals arrive late there. WebGPU is the real-time path.
- Whisper's prompt (`prompt_ids`) is not available in transformers.js, so key terms only fix spelling after the fact.
- `StreamSource` timing assumes real-time audio.
