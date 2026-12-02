# Third-party notices

## Space UI (MIT)

Primitives in `packages/ui/src/primitives`, `packages/ui/src/lib/segmented-control.ts`
and the bloop orb in `packages/ui/src/orb` are adapted from Space UI (https://www.spaceui.one), re-themed to the Cue tokens.

MIT License

Copyright (c) 2026 Space UI

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## vgpu (MIT)

The WebGPU orb renders through vgpu (https://vgpu.sh), pinned to 0.4.x.

## OpenLive (Apache-2.0)

`packages/core/src/turn` (the Smart-Turn worker and the text rules for junk, unfinished and backchannel speech) is adapted from OpenLive,
Copyright 2026 Yashwanth Reddy Katipally, https://www.apache.org/licenses/LICENSE-2.0

## Smart-Turn v3 (BSD-2-Clause)

The end-of-turn model is pipecat-ai/smart-turn-v3 (`smart-turn-v3.2-cpu.onnx`, 8.7 MB, int8), https://huggingface.co/pipecat-ai/smart-turn-v3.
Cue downloads it from Hugging Face on first practice call, pinned to a commit, and keeps it in the browser's Cache Storage.
Copyright the pipecat-ai authors, licensed under the BSD 2-Clause License.

## Whisper small.en and base.en (Apache-2.0)

Speech to text is OpenAI Whisper small.en on WebGPU and base.en on WASM (https://huggingface.co/openai/whisper-small.en) as ONNX from https://huggingface.co/onnx-community/whisper-small.en and whisper-base.en,
pinned to commits and run in a web worker through transformers.js. Cue downloads it from Hugging Face on first use into the browser's Cache Storage.
Copyright OpenAI, licensed under the Apache License 2.0.

## RNNoise and web-noise-suppressor (BSD-3-Clause, MIT)

The microphone is denoised by RNNoise (Xiph.Org Foundation, BSD 3-Clause, https://github.com/xiph/rnnoise) through
@sapphi-red/web-noise-suppressor (MIT, https://github.com/sapphi-red/web-noise-suppressor), which ships its WebAssembly build.
Cue self-hosts the worklet and wasm under `apps/web/public/speech`.

## Silero VAD (MIT)

Voice activity is Silero VAD v5 (https://github.com/snakers4/silero-vad) through @ricky0123/vad-web (ISC).

## Raspberry Pi 5 Product Brief (CC BY-ND 4.0)

`apps/web/public/samples/raspberry-pi-5-product-brief.pdf` is the unmodified Raspberry Pi 5 Product Brief,
(c) Raspberry Pi Ltd, from https://datasheets.raspberrypi.com/rpi5/raspberry-pi-5-product-brief.pdf.
Licensed under Creative Commons Attribution-NoDerivatives 4.0 International (https://creativecommons.org/licenses/by-nd/4.0/),
per https://www.raspberrypi.com/licensing/. Cue's built-in bots read it as their sample product knowledge.
Raspberry Pi is a trademark of Raspberry Pi Ltd; this use does not imply endorsement.
