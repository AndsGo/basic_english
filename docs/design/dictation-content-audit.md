# Dictation content audit

Updated: 2026-11-10. Scope: all 53 ready stories and isolated-word ambiguity rules.

## Full-story coverage

The earlier 170-prompt selection omitted full-page coverage from 30 stories. Week 1 had only its last page. This did not match the learner expectation of practising a complete story.

Every ready story now uses all four reading pages in order: **53 stories, 212 full-page prompts**. [dictation.ts](../../src/content/dictation.ts) derives each prompt directly from its source page, including the complete English text, corresponding Chinese translation, and page index used to select the illustration. No sentence segmentation, excerpt selection, or omission based on length, names, or numeric notation remains. A page can contain more than one sentence, so the UI labels the count as pages.

Week 1, My new friend:

1. My name is Li.
2. This is Anna. She is kind.
3. Anna is my friend.
4. I study English with my friend.

The observation story now includes its complete pages and their full translations; its old isolated excerpt is no longer used. No original story prose, illustrations, or translations were changed.

## Accepted answers

The five numeric pages in equal, group, opinion, between, and if accept explicitly reviewed written-number equivalents (two or three) in addition to the original digits. The art prompt continues to accept colors/colours. Names retain their original spelling, Li and Anna; the original pictures provide context. Real-device pronunciation remains a separate check.

Isolated-word rules remain unchanged: ambiguous isolated pronunciations are excluded from word dictation, and explicitly reviewed regional spelling alternatives are accepted. These exclusions do not remove story pages.

## Existing sessions

Full-page prompts use new IDs. Old curated-subset sessions are incompatible and show the existing content-change notice with an option to start new practice. This prevents an old one-prompt session being mistaken for a complete story. Course, reading, review, Known, and comprehension records are unchanged.

## Verification

Content tests check every ready story against every source page: exactly four ordered, unique prompts; complete English text; matching Chinese translation; Week 1 regression coverage; digit/number-word equivalence; old-session incompatibility; unchanged word exclusions and regional alternatives. Source text equality makes accidental future omissions detectable. UI/browser tests additionally verify four-page completion and continuation to the next story.
