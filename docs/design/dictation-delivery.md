# Dictation implementation coordination and review

Date: 2026-11-09. Based on the [approved engineering plan](../superpowers/plans/2026-11-09-dictation-implementation.md).

Coverage correction 2026-11-10: all 53 ready stories now use every complete page, four prompts per story (212 total), instead of 170 selected prompts. The audit found 30 stories with incomplete page coverage. Week 1 now covers all four pages, including both sentences on its second page. The UI counts pages rather than sentences; full original translations and images remain aligned. Five numeric pages accept the explicit written-number equivalents as well as digits. New prompt IDs prevent shortened legacy sessions from resuming as complete coverage; users can start fresh when content changed. See the updated content audit for current coverage rules; original implementation counts below are historical.

Update requested 2026-11-10: active dictation now displays the existing flashcard illustration or the selected sentence's story-page image. This supersedes the original image-concealment decision; existing grammar artwork may include the keyword. Answer text, phonetics, translations, and semantic records remain hidden until resolution. Both answer fields now support Enter to check and Ctrl+Enter to replay, with a visible hint; story fields retain Shift+Enter for a newline. IME composition and held-key repeats do not trigger these shortcuts. No artwork is generated or modified.

Further update 2026-11-10: Stories now offers Reading / Dictation modes on the catalog. In Dictation mode, a cover opens practice setup/resume directly without writing reading progress. A completed session offers Next story in the full catalog's existing order (independent of search/status filters), skipping stories without eligible dictation content. The next story opens its own setup/resume screen without overwriting saved attempts or automatically playing audio. At the final eligible story, the summary explains that the sequence has ended; Back to stories returns to the retained catalog mode and filters. The existing Your turn entry remains available.

## Assignments and workflow

| Owner | Difficulty | Assignment | Review gate |
| --- | --- | --- | --- |
| Domain/storage agent | High | D1 state transitions, grading, token differences; D2 validated isolated persistence | Domain/storage tests, independent integration review, full unit suite |
| Speech agent | High | D3 per-request speed/restart and request-scoped errors | Existing speech behavior regression tests; subsequently browser QA |
| Content agent | Medium, with editorial judgment | Curated sentence metadata, ambiguity rules, coverage audit | Every ready story covered; exact source/translation matching; subsequently component/integration tests |
| Coordinator | High, cross-cutting | D4 shared practice UI, D5 Flashcards, D6 Stories, preference wiring, integration decisions | Build, reviewed agent outputs, failure-path fixes, responsive screenshots, release recommendation |

All specialists used the session's capable default model. Difficulty was handled through scope, ownership, and review rigor rather than unsupported claims that different model tiers had been benchmarked. Work used disjoint file ownership in the shared checkout. API contracts were agreed before integration. No agents edited the same production files concurrently.

Sequence: domain/content/speech contracts → parallel specialist implementation → shared UI and source integration → specialist tests → independent code review → full unit/browser regression → release assessment. The speech agent moved to browser QA and the content agent to component/integration QA after their first deliverables.

## Delivered behavior

- Flashcards has Study / Dictation modes with up to 10 eligible words from the current position.
- All 53 ready stories have 1–4 curated short sentence prompts; see the [content audit](dictation-content-audit.md).
- Answers, translations, phonetics, and illustrations stay concealed until checking succeeds or the answer is revealed.
- Two attempts, unlimited replay, explicit reveal/skip, word-level differences, separate outcome counts, and retry passes are implemented.
- Local sessions preserve drafts, attempts, and original retry summaries. Failed writes retain a visit-only fallback across component unmounts.
- Dictation storage is separate from word, review, story, and course progress. Existing explicit review/known actions remain available after reveal.
- Source-page context opens without changing story progress. Returning preserves the exercise and focus.

## Reviewed refinements

1. Enable speech is an explicit in-place action updating the existing preference. This avoids leaving the exercise to visit Me; it does not enable speech silently.
2. After an incorrect answer, the learner must edit before submitting again. Identical rapid submissions do not consume the second attempt; the UI explains the edit requirement.
3. Punctuation-only submissions receive empty-answer guidance and consume no attempt.
4. Repeated pointer clicks in a double-click do not skip two questions.
5. Setup focuses its heading, Start focuses the field, and context return focuses Next. Existing Study state is retained while switching modes.
6. Word input is capped at 200 characters and sentence input at 2,000 to bound correction work for pasted text. Existing curriculum prompts are much shorter.
7. Teaching actions have visible spacing, with natural wrapping on narrow screens.

## Verification evidence

| Check | Result |
| --- | --- |
| Production build | Passed; Vite reports a large main-chunk advisory |
| Full unit suite | 53 files / 648 tests passed using `npm test -- --maxWorkers=2`; subsequent focus refinements additionally checked in the targeted suite |
| Domain/storage | Pure transition/grading tests and persistence validation/fallback tests passed |
| Final targeted content/UI suite | 97 tests passed after focus refinements; TypeScript passed |
| Speech | 21 tests passed, covering existing defaults, per-request rate/restart, failures, stale callbacks, cancellation |
| Content health | Zero errors; four existing curriculum-density warnings |
| Final dictation browser scenarios | 10 passed across desktop/mobile Chromium with controlled speech, including enlarged-text accessibility regression |
| Responsive coverage | 1440px, 390px, 320px × light/dark × Chinese on/off; 48 screenshots captured; overflow assertions passed |
| Existing browser regressions | Full `npm run test:e2e`: 40/40 passed, including existing application scenarios and dictation |

The first unconstrained unit run had a TodayPage test failure. That test passed alone, then the entire suite passed with two workers. An early mobile screenshot matrix run was interrupted by Vite hot reload while production edits were still happening; the stable rerun passed. Neither was hidden or counted as a successful first run.

Screenshots and traces are in the Playwright `test-results` output. Computed typography and setup/input focus were also checked. An additional 200% text/forced-colors probe found narrow-screen overflow in mode controls/navigation and a fixed-navigation overlap. Scoped wrapping and text-scaled bottom spacing corrected both. The final regression verifies no overflow and that Skip sits fully above the fixed navigation and remains clickable. The full 40-case regression preceded this final CSS refinement; all 10 dictation cases were rerun afterward and passed. Automated speech uses controlled mocks: this verifies requests/state, not what a user actually hears. No new image assets or catalog source changes were made.

## Recommendations and remaining release checks

- Treat this as a local implementation ready for product review once the browser regression result is recorded. No deployment or publication has been performed.
- Before public release, manually listen to both normal and slow playback on supported device/voice combinations, including ambiguous spellings and quoted story speech.
- Verify real iOS Safari/Android keyboard behavior, audio permissions, and screen-reader announcements. Chromium mobile emulation does not substitute for those checks.
- Have a human English-content reviewer sample the AI-curated prompts and translations, particularly accent-sensitive exclusions. The content audit explicitly records its AI review scope.
- Pilot the short sessions with beginner learners. Observe whether they understand correction labels, find replay, and resume successfully; do not interpret completion counts as proof of mastery.
- Keep deferred features out of this release: automatic review scheduling, speech recognition, timers, account sync, and additional dashboards.

The coordinator accepts the implemented scope subject to the stated verification boundaries. No unresolved blocking code-review finding was reported by the independent domain/storage review after fixes.
