# Dictation content audit

Date: 2026-11-09. Scope: AI editorial review of the 53 ready stories and isolated-word ambiguity rules. Real-device pronunciation checks remain part of release verification.

## Story coverage

Every currently ready story has 1–4 selected prompts. The explicit `selectedPages` map in [dictation.ts](../../src/content/dictation.ts) is the per-story inclusion inventory; zero stories are excluded. Page indexes there are zero-based. Selection uses existing source text, not runtime sentence segmentation.

All full-page selections contain one complete sentence and reuse that exact page's Chinese translation. All prompts are at most 12 space-separated words. Multi-sentence pages, digit notation, and unnecessary long clauses were omitted. The friend story uses its final sentence to avoid asking a beginner to infer the spelling of Li or Anna from audio.

The observation story also includes the exact excerpt “That is my observation.” from page 2, with the excerpt-specific Chinese translation “这是我的观察。” It does not reuse the page's first sentence or full-page translation. Quoted speech in repeat/why remains a complete sentence, including attribution, and punctuation is handled by the grading policy.

The art prompt accepts both “I make a picture with colors.” and “I make a picture with colours.” No other story alternatives are inferred. Story context establishes the intended meaning; ordinary word homophones are not interchangeable answers in sentences.

## Isolated-word review

`wordDictationRules` contains explicit exclusions for common homophones and pronunciation-ambiguous headwords. Exclusions apply only to isolated dictation, not Study or contextual sentence practice. This conservative approach avoids rewarding a different meaning as if it were the taught word. Rules also include known English homophone forms outside the current course so newly included forms do not accidentally become unfair prompts.

Regional alternatives are explicitly accepted for behavior/behaviour, color/colour, gray/grey, harbor/harbour, humor/humour, organization/organisation, and plough/plow. Audio alone cannot determine these spellings. Accent-dependent ambiguity and device-specific TTS pronunciation should be checked during real-device QA; add a reviewed exclusion if a prompt cannot be pronounced consistently.

## Verification

`npm test -- src/content/dictation.test.ts` passed: 4 tests. Checks cover all ready story IDs, 1–4 items per story, stable unique IDs, narrative order, verbatim source membership, length, absence of digits, sentence boundaries, full-page translation equality, the excerpt translation, ambiguous word exclusions, and explicit spelling alternatives.

No new English teaching sentences were authored: selected prompts remain verbatim existing story content. The existing story vocabulary policy remains applicable. If source pages change, rerun the content checks and editorial review; automatic test success alone does not certify the meaning or pronunciation of revised content.
