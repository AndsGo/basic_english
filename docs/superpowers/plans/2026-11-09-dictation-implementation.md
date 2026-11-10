# Flashcards and Stories Dictation — Engineering Plan

Date: 2026-11-09. Status: ready for implementation; no feature code implemented by this document.

Execution update: implementation has now been coordinated across specialist agents. See the [delivery and review record](../../design/dictation-delivery.md) for assignments, completed work, test evidence, refinements, and remaining real-device release checks. The task checklists below remain the original planning baseline.

## 1. Objective and scope

Implement the approved Listen → Type → Check → Learn experience inside Flashcards and Stories. Success means learners can finish either session, understand corrections, retry difficult items, and resume locally without altering unrelated learning records.

Follow [DESIGN.md](../../../DESIGN.md) and [AGENTS.md](../../../AGENTS.md). Use existing React, TypeScript, UI controls, semantic tokens, speech service, Vitest, and Playwright. No new runtime dependency is expected.

Included: word dictation, curated story sentence dictation, two attempts per item, reveal/skip, deterministic checking, word-level correction, local resume, results, retry pass, existing explicit review actions, accessible responsive layouts.

Excluded: speech recognition, timers, AI grading, generated artwork, cloud sync, automatic review scheduling, course completion changes, new main navigation, analytics infrastructure, and a history dashboard.

## 2. Binding product decisions

- Flashcards gains a Study / Dictation switch. Study remains the default and keeps its current behavior. Switching back restores the same study card and face.
- A word session takes up to 10 eligible words from the current index forward in the existing image-prioritized queue. Do not wrap or reshuffle. Show the actual count; skip explicitly excluded ambiguous words.
- No eligible words: show an explanation and return to Study; never start an empty session.
- Stories gains Practice dictation on Your turn, outside the correct-comprehension-answer condition. Offer it only for stories with reviewed sentence metadata.
- Each story session contains 1–4 complete verbatim sentences in narrative order. All currently ready stories must receive reviewed selections or a documented exclusion before release.
- Before checking, omit the answer, phonetics, artwork, definitions, examples, translations, and semantic records from both rendered UI and accessibility tree. Do not put answers in playback labels, tooltips, or input placeholders. This intentional concealment applies only to Dictation.
- Hide story reading-help content during the exercise. The story title may remain visible. Dictation is practice, not a secure examination.
- After correct checking or reveal, display the target and teaching content. English remains primary; Chinese follows the existing preference.
- First incorrect submission allows one retry without revealing the answer or a diff. Second incorrect submission reveals it. Show answer is always available before resolution. Replay is unlimited.
- Skip finalizes the item without revealing it. No previous-question editing in this mode. Return navigation exits to the source; it does not erase results.
- No automatic next-question transition. Start and explicit Next request playback. Skip also advances and requests playback; returning/resuming does not autoplay.
- Results separate first-try correct, retry correct, answer shown, and skipped. Second-attempt failures belong to answer shown. Counts sum to session size.
- Practice these N again includes every item not correct on its first attempt. It creates a fresh pass in original order and preserves the original summary. Hide this action when N is zero.
- Correct answers never mark Known, resolve reviews, or complete course/story activities. Existing explicit Add to review / I know this actions may be reused after revealing word content; story review continues to target the story's taught word.

## 3. State and data contracts

Implement pure exercise transitions separately from React rendering. Avoid a new global state framework.

### Content

Create `src/content/dictation.ts` for reviewed metadata:

- Word rules keyed by existing word ID: optional accepted alternatives or an exclusion reason. Default answer is `Word.text`.
- Story items keyed by story ID: stable item ID, zero-based page index, exact sentence text, optional reviewed Chinese translation, accepted alternatives.
- Validate sentence text occurs verbatim on the referenced page, item IDs are unique, page indexes are valid, and each included story has 1–4 ordered items.
- Store translations only when they correspond to that selected sentence. Do not reuse a whole-page translation for a shorter excerpt.
- Use existing vocabulary validation policy for teaching prose. Review homophones and regional spellings manually; never infer accepted alternatives at runtime.

### Session

Create `src/domain/dictation.ts` with typed models and pure functions. Minimum persisted fields:

| Entity | Required fields |
| --- | --- |
| Session | schemaVersion, sessionId, source (`flashcards` or `story`), sourceId, contentRevision, ordered item IDs, currentIndex, item states, startedAt, updatedAt, completedAt when finished |
| Item state | draft, submitted answers (maximum two), outcome or null |
| Outcome | `first-correct`, `retry-correct`, `shown`, `skipped` |
| Retry relationship | original session ID and original summary when this is a retry pass |

Resolve prompts from validated content IDs rather than duplicating all teaching content in storage. Include answer-affecting metadata in the content revision. Preserve original results when a retry finishes; keep only the original summary and latest pass, not an unlimited history.

| Current state | Event | Result |
| --- | --- | --- |
| Ready | Start | First unanswered item; request audio |
| Answering | Empty Check | Inline guidance; no attempt consumed |
| Answering, 0 attempts | Incorrect Check | Store attempt; editable retry state |
| Answering, 0 attempts | Correct Check | Resolve first-correct; reveal teaching content |
| Answering, 1 attempt | Correct Check | Resolve retry-correct; reveal teaching content |
| Answering, 1 attempt | Incorrect Check | Resolve shown; reveal answer and differences |
| Answering | Show answer | Resolve shown; preserve draft |
| Answering | Skip | Resolve skipped; advance or finish |
| Resolved | Next | Next unresolved item or summary |
| Any active state | Exit | Persist; stop speech; restore source context |
| Saved session | Resume | Restore draft, attempts, and feedback; no autoplay |

Resolved items cannot accept more submissions. Prevent repeated clicks from consuming multiple attempts. Summary derives from stored outcomes rather than incremented UI counters.

### Grading

- Trim input, normalize Unicode/case, collapse whitespace, and normalize curly apostrophes.
- Ignore sentence punctuation but preserve internal apostrophes and lexical hyphens. Do not join adjacent words when removing punctuation. Define and test the exact punctuation set.
- Compare the normalized input against the target and explicitly accepted alternatives only; no edit-distance acceptance.
- `Book!` matches `book`; `give` does not match `gives`; `were` does not match `we’re`; `icecream` does not match `ice cream`.
- After reveal, show original user text and canonical answer. Use deterministic token alignment for changed/missing/extra words so a missing word does not mark all later words wrong. Provide textual difference labels, not color alone.
- Accepted alternatives count as correct; explain the canonical form without displaying an error diff.

### Persistence

Create `src/storage/dictationProgress.ts`, using a separate versioned localStorage key. Match the small local-only story storage approach; do not modify the progress repository schema.

- One active/latest session per source: one flashcard session and one per story. Store drafts on changes and transitions; writes must never be prerequisites for advancing.
- Returning to Dictation offers Resume and Start new when an unfinished compatible session exists. Starting new replaces only that source's unfinished session. The labels explicitly communicate this; no routine exit confirmation.
- Validate parsed data, source, item IDs, indexes, outcomes, and attempt counts. Corrupt/unsupported data must not crash the app.
- If referenced content changes incompatibly, explain that the previous practice cannot resume and offer a new session. Do not silently grade against changed answers.
- Storage failure preserves in-memory state and reports “Kept for this visit. Could not save on this device.” Retry writes on subsequent actions and provide Retry save. Never report persistence success before the write succeeds.

## 4. Work packages and dependencies

Suggested sequence: D1 → D2/D3 → D4 → D5/D6 → D7. D2 and D3 are independent engineering work; D5 and D6 share D4. These are task dependencies, not a requirement to use multiple agents.

### D1 — Content and domain rules

- [ ] Add reviewed word exceptions and story selections in `src/content/dictation.ts`.
- [ ] Inventory every ready story; record inclusion/exclusion and review outcome.
- [ ] Implement models, queue construction, normalization, grading, token differences, transition rules, and summary derivation in `src/domain/dictation.ts`.
- [ ] Add corresponding unit/content tests for contractions, spelling, punctuation, homophones, inserted/missing words, two attempts, zero eligible items, and retry membership.

Acceptance: deterministic tested results; no runtime sentence splitting; source text and selected sentences agree; no ambiguous audio-only prompt unfairly rejects a reviewed alternative.

### D2 — Local session persistence

- [ ] Add `src/storage/dictationProgress.ts` and tests.
- [ ] Cover save/load, refresh after first failure, refresh after resolution, source isolation, original summary retention, malformed data, content revision mismatch, and quota/write failures.

Acceptance: restoring a session never grants another first attempt; dictation writes do not change any existing story, word, review, or course keys.

### D3 — Speech support

Existing `SpeechProvider.speak(text, id)` uses saved rate and toggles off when the same ID is active. It does not expose playback errors. Preserve those defaults for existing callers.

- [ ] Add optional per-request options to `speak`: rate override and restart behavior. Dictation replay explicitly restarts; ordinary SpeechButton behavior stays unchanged.
- [ ] Expose a request-scoped error indicator using the existing utterance token protection. Cancellation from stop/navigation is not a playback failure. Ignore stale callbacks.
- [ ] Use existing `slow` rate (0.75) for Play slowly. If saved speed is already slow, both controls use that speed; do not invent a slower rate.
- [ ] Handle null utterances, thrown service errors, and asynchronous errors without consuming attempts or clearing drafts.
- [ ] Provide disabled/unsupported speech guidance and access to the existing speech setting. Preserve session when visiting settings. No silent enabling or preference writes.
- [ ] Extend `SpeechProvider.test.tsx` and service tests as needed for overrides, restart, cancellation, errors, single-channel playback, and unchanged saved settings.

Acceptance: replay/next/exit never overlap audio; returning from settings resumes silently; existing story next-page narration and ordinary speech controls retain behavior.

### D4 — Shared exercise UI

- [ ] Add `src/components/DictationPractice.tsx` for setup/resume, answering, feedback, summary, retry pass, and save/error messages. Keep source adapters responsible for teaching content and return navigation.
- [ ] Reuse existing Button, TextField/TextArea and semantic tokens. Add scoped dictation styles in `src/styles.css`.
- [ ] Word input uses Enter to Check. Sentence textarea retains Enter for newline and supports an explicit Check button; ignore submission shortcuts during IME composition.
- [ ] Request spellcheck/autocorrect/autocapitalization off without blocking paste or accessibility tools. OS keyboards may still offer suggestions; do not claim exam integrity.
- [ ] Use generic accessible audio labels, visible field labels, polite feedback announcements, focus management, and 48px primary controls.
- [ ] Keep one primary action per state. Next replaces Check in resolved states; no automatic advance or clearing a failed draft.
- [ ] Use component tests for all transitions, concealment from accessible names/content, Chinese help, retry, keyboard handling, storage and playback errors.

Acceptance: input, audio, feedback, and navigation remain reachable with long content, text zoom, and mobile keyboards; no learning record changes are hidden inside shared UI controls.

### D5 — Flashcards integration

- [ ] Integrate the nested mode switch in `src/components/WordFlashcards.tsx`.
- [ ] Use its current image-prioritized queue and safe current index; preserve study index/face while practicing.
- [ ] After reveal, reuse existing approved teaching presentations and pronunciation/phonetic content. Extract shared teaching rendering only where necessary; do not redesign Study.
- [ ] Reuse explicit `onReview` / `onKnow` callbacks with existing save feedback and duplicate-action protection.
- [ ] Extend `WordFlashcards.test.tsx` and relevant `WordsPage` tests for queue order, end-of-queue sessions, empty eligibility, mode switching, and explicit-only record mutations.

Acceptance: a 10-word session works; fewer remaining eligible words show the true count; original Flip/Previous/Next and known/review behavior still pass.

### D6 — Stories integration

- [ ] Integrate entry and exercise state in `src/components/WordStory.tsx`; adjust StoryLibrary only if needed for return context.
- [ ] Keep comprehension answer, sentence draft, reading page, and saved story progress intact while practicing.
- [ ] Read this page opens source context temporarily with an explicit Return to dictation action. It must not reset attempts or call the normal Finish story transition. Restore exercise silently.
- [ ] Returning to Your turn restores its state/focus. Returning to the catalog retains existing navigation behavior.
- [ ] Extend story component tests for entry before answering comprehension, every eligible story, context return, refresh/resume, Chinese help, and independent records.

Acceptance: sentence prompts match narrated text; practice cannot mark a story read, answer comprehension, save an expression, or schedule review implicitly.

### D7 — Integration verification and release

- [ ] Add `tests/e2e/dictation.spec.ts`: complete both sources, retry pass, reload mid-retry, return through context/settings, skip last item, and storage/playback failures using controlled fixtures.
- [ ] Run production build, unit suite, existing end-to-end regressions, and content health checks. Run story audit if content pipeline/catalog changes are made.
- [ ] Inspect desktop 1440px, 390px, and 320px in light/dark and Chinese help on/off; capture key answering/feedback/summary states.
- [ ] Check long English/Chinese, 200% text zoom, visible focus, overflow, reduced motion, high contrast, and stable controls.
- [ ] Manually verify audible playback and mobile keyboard behavior on a real browser/device, including Safari where available. Automated speech mocks do not establish real TTS quality.
- [ ] Record commands, outcomes, screenshots, content-review coverage, and any untested device/browser constraints in the delivery report.

Commands: `npm run build`, `npm test`, `npm run test:e2e`, `npm run content:health`; conditionally `npm run stories:audit`.

## 5. Release gates and ownership

| Gate | Accountable role | Evidence |
| --- | --- | --- |
| Content ready | Content reviewer | Every ready story audited; sentence/translation alignment and homophone exceptions reviewed |
| Logic ready | Development engineer | Grading, transitions, persistence, and speech regression tests pass |
| Experience ready | Development engineer + QA | Both complete flows, resume, keyboard, error recovery, and required layout matrix verified |
| Release ready | Project owner | Reviewable implementation, test report, content audit, and disclosed remaining limitations |

No fixed delivery date is asserted. Estimate after D1 inventories story content; content review and real-device audio checks are explicit dependencies, not incidental cleanup. Ship both requested entry points together after gates pass. Do not expand scope to unrelated page redesigns or storage migrations.

## 6. Handoff checklist

- [ ] Implement work packages in dependency order and check them off only with evidence.
- [ ] Keep production behavior unchanged outside the approved dictation interactions.
- [ ] Provide a short PR description explaining the new flows, data isolation, and validation.
- [ ] Deliver playable build, test results, responsive screenshots, and content inclusion/exclusion list.
- [ ] Do not claim pronunciation mastery or improved learning outcomes from session completion counts.

Planning verification: this document is based on inspected Flashcards, WordsPage, WordStory, story content/storage, SpeechProvider/service, and Playwright configuration. Implementation tests and rendered UI verification remain future work.
