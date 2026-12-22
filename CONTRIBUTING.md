# Contributing to Basic English 52 Weeks

Thank you for helping improve **Basic English 52 Weeks** — an open-source, local-first application for learning practical everyday English built on C. K. Ogden's 850 core words.

Whether you are an English teacher spotting an unclear example sentence, a learner reporting a confusing interaction on mobile, or a developer improving the app, contributions of all sizes are welcome.

---

## Ways to Contribute (No GPU Required!)

You do **not** need `ffmpeg` or WebGPU to contribute curriculum fixes, UI improvements, or bug fixes:

| Contribution Type | What You Need Locally | Notes |
| --- | --- | --- |
| **Report a typo, definition, or pronunciation issue** | Web browser only | Open a [Content or Pronunciation Report](../../issues/new?template=content_or_audio.yml). |
| **Fix curriculum text, Chinese help, or tests** | Node.js 22+ & `npm` | Edit the content and run `npm test`. If speakable English text changes, note it in your PR — maintainers can run `npm run audio:build` before merging. |
| **Improve UI, accessibility, or learning flows** | Node.js 22+ & `npm` | Read [DESIGN.md](DESIGN.md) first, then run `npm test` and `npm run build`. |
| **Regenerate static neural audio or WebP artwork** | Node.js 22+, `ffmpeg`, Chromium | Run `npm run audio:build` and `npm run audio:check -- --strict`. |

---

## Quick Local Setup

```bash
git clone https://github.com/AndsGo/basic_english.git
cd basic_english
npm ci
npm run dev
```

### Verification Commands

Before opening a Pull Request, run the checks appropriate for your change:

```bash
# Unit, component, and curriculum vocabulary validation tests
npm test

# Production TypeScript & Vite bundle check
npm run build

# Storybook curriculum & asset audit (if touching stories)
npm run stories:audit

# End-to-end browser tests across desktop and mobile (if changing UI flows)
npm run test:e2e
```

---

## Project Standards

To keep the learning experience calm, accurate, and accessible for beginners, please keep these three standards in mind:

1. **Vocabulary & Curriculum Integrity**
   - Canonical Ogden Basic English words live in [`src/content/basicEnglish850.ts`](src/content/basicEnglish850.ts).
   - Definitions, examples, and stories are validated by [`src/content/validateContent.test.ts`](src/content/validateContent.test.ts) (`npm test`) so beginner materials stay within controlled, teachable vocabulary.
2. **Page Design & Accessibility ([DESIGN.md](DESIGN.md))**
   - Follow the warm-white (`#F7F5EF`) and forest-green (`#265C46`) palette, semantic CSS tokens (supporting both Light and Dark themes), `>= 48px` touch targets, visible keyboard focus rings, and overflow-free layouts down to `320px` mobile width.
   - Keep English as the primary learning interface; Chinese help is always optional and controlled by the learner's setting.
3. **Illustrations & Static Neural Audio ([AGENTS.md](AGENTS.md))**
   - Learning illustrations are `512x512` polished cartoon educational assets with no embedded Chinese or decorative labels.
   - Speakable English curriculum text uses content-addressed `Kokoro-82M` `.m4a` clips (`public/audio/us/` and `public/audio/gb/`) with automatic browser `speechSynthesis` fallback ([`docs/design/neural-speech-delivery.md`](docs/design/neural-speech-delivery.md)).

---

## Submitting a Pull Request

1. Create a focused branch from `main` (for example, `fix/week3-give-example` or `feat/export-progress`).
2. Keep each PR scoped to one clear improvement.
3. If your PR edits speakable English curriculum text and you did not run `npm run audio:build` locally, check the box in the PR template so a maintainer can generate the matching US/UK `.m4a` clips prior to release.

## License

By contributing to this repository, you agree that your contributions will be licensed under the [MIT License](LICENSE).
