# Static neural speech architecture, WebML benchmark, and delivery

Date: 2026-12-22.

## Context and WebML TTS evaluation

Previously, all reading-aloud features (`WordFlashcards`, `DictationPractice`, `WordStory`, `PatternCards`, `WordCards`, `CapabilityCheckPanel`, and `SkillPilotPanel`) relied exclusively on the browser's built-in Web Speech API (`window.speechSynthesis`). Empirical testing on Windows + Chromium identified four learner-facing limitations:

1. **Silent accent fallback:** `MePage` offers American (`en-US`), British (`en-GB`), Australian (`en-AU`), and Canadian (`en-CA`) voice settings, but standard Windows installations often ship only a single `en-US` SAPI5 voice (`Microsoft Zira Desktop`), causing non-US selections to silently fall back to American concatenative speech.
2. **Cross-device voice inconsistency:** Headless/minimal Chromium profiles, Linux desktops, and certain mobile WebViews expose zero local English voices.
3. **Offline fragility:** High-quality browser voices (such as Chrome's Google cloud voices) fail when offline.
4. **First-utterance latency jitter:** Cold `onstart` delays (`~250 ms`) and inconsistent short-word plosive rendering affect flashcard and dictation clarity.

### Multi-engine browser WebML benchmark summary

Nine client-side configurations were benchmarked in real Chromium (12-thread Ryzen 5 9600X, RTX 3090 WebGPU, `COOP/COEP` enabled) across five Basic English test cases and objectively graded with an automated `Xenova/whisper-tiny.en` ASR intelligibility round-trip:

| Engine / configuration | Backend | Cold download | Warm cache init | Single word (`"book"`) | 72-char story sentence (`RTF`) | Accents | Whisper ASR exact match (`WER`) | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Browser `speechSynthesis` | OS / Cloud | `0 MB` | `0 ms` | `48–254 ms` | Real-time stream | OS-dependent | OS-dependent | Keep as Tier-3 fallback only |
| `KittenTTS Nano` (`kitten-tts-webgpu`) | Custom WGSL WebGPU | `26.4 MB` | `5.26 s` (HTTP) | `59–77 ms` | `756 ms` (`0.12x`) | `en-US` only (8 voices) | `5/5` (`0.0%`) | Fast & tiny, but lacks `en-GB` |
| `KittenTTS Nano INT8` (`@biwills/kittentts`) | ONNX WASM CPU | `39.2 MB` | `431 ms` | `503 ms` | `1,947 ms` (`0.26x`) | `en-US` only | `4/5` (`3.3%`) | Good CPU fallback, `en-US` only |
| `Piper VITS` (`en_US-hfc_female-medium`) | ONNX WASM + OPFS | `76.8 MB` / accent | `701 ms` | `722 ms` | `695 ms` (`0.21x`) | `en-US` & `en-GB` (`+60 MB`/voice) | `5/5` (`0.0%`) | Crisp articulation, flatter prosody |
| `Kokoro-82M` (`kokoro-js`, `q8`) | ONNX WASM CPU | `109.7 MB` (US+UK) | `629 ms` | `1,188–1,308 ms` | `4,157 ms` (`0.90x`) | 28 `en-US` & `en-GB` voices (`+0.5 MB`/voice) | `4/5` (`3.3%`*) | Best human prosody; slow on mobile CPU |
| `Kokoro-82M` (`kokoro-js`, `fp32`) | ONNX WebGPU | `332.1 MB` | `40.4 s` (evicted) | `126–311 ms` | `390 ms` (`0.085x`) | 28 `en-US` & `en-GB` voices | `4/5` (`3.3%`*) | Studio quality, too large for client download |
| `Kokoro-82M` (`kokoro-js`, `fp16`) | ONNX WebGPU | `177.3 MB` | `807 ms` | `224 ms` | `329 ms` | — | `0/5` (`100%`, `NaN` silence) | Rejected: FP16 overflow in StyleTTS2 iSTFT |
| `Meta MMS-TTS` (`Xenova/mms-tts-eng`, `q8`) | Transformers.js WASM | `57.2 MB` | `914 ms` | `390–711 ms` | `5,409 ms` (`1.03x`) | Single male voice | `3/5` (`10.0%`) | Rejected: muffled 16 kHz, no speed API |
| `SpeechT5` (`Xenova/speecht5_tts`, `q8`) | Transformers.js WASM | `225.6 MB` | `1,028 ms` | `661 ms` | `1,463 ms` | Single embedding | `2/5` (`60.0%`) | Rejected: blank short words & loop collapse |

*\*Note: Bare single-syllable words without terminal punctuation (e.g. `"book"`) caused slight StyleTTS2 vowel centralization (`"Buck"` in Whisper); appending a period during synthesis (`"book."`) while keeping `"book"` as the lookup key stabilizes single-word pronunciation.*

### Architectural decision: build-time `Kokoro-82M fp32` + runtime fallback

Because 99%+ of spoken audio in the 52-week Basic English curriculum is closed, deterministic content (`2,922` unique speakable strings across all 364 days and 53 ready storybooks), pre-generating static `24 kHz` mono AAC (`.m4a`) clips at build time with full-precision `Kokoro-82M fp32` delivers human-grade American (`af_heart`) and British (`bf_emma`) narration with:

- **`0 KB` client ML/WASM runtime dependency bloat** and **`0 s` first-screen model download wait**;
- **`~3.5–5 KB` per word on-demand network transfer** (`14.47 MB` total across all 52 weeks for US, `16.14 MB` total for UK);
- **`< 20 ms` playback onset** on any mobile or desktop browser without GPU requirements or battery drain;
- **Seamless runtime fallback** to `window.speechSynthesis` for dynamic learner-written sentences (such as `My story sentences`) or uncached offline playback.

## Delivered architecture

1. **Content-addressed lookup (`src/speech/audioHash.ts` & `src/speech/audioManifest.ts`):**
   - `normalizeAudioText` trims and collapses whitespace; `hashAudioText` computes a synchronous 64-bit deterministic hex key (`cyrb64`, `16` hex characters, `0` collisions across all `2,922` curriculum texts).
   - `audioManifest.json` lists available `us` and `gb` hashes so `defaultStaticAudioLookup.resolveUrl(text, language)` checks availability in `O(1)` memory without triggering `404` requests.
   - Regional accent mapping routes `en-US` / `en-CA` to `us` (`af_heart`) and `en-GB` / `en-AU` to `gb` (`bf_emma`), cross-falling back to the sibling neural pack if only one accent exists before dropping to OS speech.
2. **Offline synthesis and post-processing pipeline (`scripts/collect-speakable-corpus.cjs`, `scripts/build-audio.mjs`, `scripts/check-audio.cjs`):**
   - Extracts all speakable strings across `course.ts` (words, definitions, examples, pattern titles/structures/examples), `storybookCatalog.json` (ready story pages, context support, check prompts), `capabilityChecks.ts`, and `skillLessons.ts`.
   - `prepareTextForSynthesis` expands pattern placeholders (`"This is {personOrThing}."` -> `"This is person or thing."`) and stabilizes bare words (`"book"` -> `"book."`) without changing the original lookup hash.
   - Multi-process Playwright WebGPU workers run `Kokoro-82M fp32` against a local disk model cache, trim leading/trailing silence (`25 ms` onset pad, `85 ms` consonant-release tail, cosine fades), normalize active-speech loudness to `-18 dBFS`, and encode `24 kHz` mono AAC (`-b:a 28k -movflags +faststart`) `.m4a` files incrementally.
3. **Hybrid playback and adjacent prefetching (`src/speech/speechService.ts` & `src/speech/SpeechProvider.tsx`):**
   - `createHybridSpeechService` reuses a shared `HTMLAudioElement` (preserving mobile user-gesture autoplay permissions across `Next` card/page transitions) and applies `playbackRate = 0.75` with `preservesPitch = true` for `slow` mode.
   - If static audio stalls beyond `1500 ms`, errors, or is absent from `audioManifest.json`, playback automatically falls back to `window.speechSynthesis` under the same active request token.
   - `WordFlashcards`, `WordStory`, and `DictationPractice` call `speech.prefetch(...)` for the current and next card/page/prompt whenever reading aloud is enabled.

## Verification evidence

| Check | Result |
| --- | --- |
| Corpus & collision audit (`node scripts/collect-speakable-corpus.cjs`) | `2,922` unique speakable texts extracted across 11 categories; `0` hash collisions |
| Strict static audio check (`npm run audio:check -- --strict`) | Passed: US `2,922/2,922 (100.0%, 14.47 MB)`, GB `2,922/2,922 (100.0%, 16.14 MB)`, `0` missing or corrupt files |
| Production build (`npm run build`) | Passed (`tsc -b && vite build`) |
| Unit & component suite (`npm test`) | Passed: `55` test files / `664` tests (including new `audioHash.test.ts`, hybrid `speechService.test.ts`, and `SpeechProvider.test.tsx` prefetch coverage) |
| Browser E2E suite (`static-speech.spec.ts`, `dictation.spec.ts`, `word-story.spec.ts`) | Passed: `24/24` across desktop (`1440px`) and mobile (`390px`, `320px`), light/dark themes, Chinese help on/off, forced colors, US/UK `.m4a` streaming (`HTTP 200/206`), and offline `speechSynthesis` fallback |
