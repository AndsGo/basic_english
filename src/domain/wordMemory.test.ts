import { describe, expect, it } from 'vitest';
import { week1Course } from '../content/week1';
import { createWordReviewItem } from './review';
import type { MasteryProgress } from './mastery';
import type { WordProgress } from '../storage/progressRepository';
import {
  applyDictationOutcomeToWordMemory,
  applyManualWordMarkToMemory,
  buildWordMemoryLedger,
  selectSmartWordSession,
  summarizeWordMemoryLedger,
  toSyncedWordMasteryProgress,
  toWordProgressRecord,
} from './wordMemory';

const NOW = '2026-10-28T10:00:00.000Z';

describe('wordMemory domain', () => {
  it('unifies Course day completions, MasteryProgress, WordProgress, and active ReviewItems into one ledger', () => {
    const day1 = week1Course.weeks[0].days[0];
    const [wordA, wordB, wordC, wordD] = day1.wordIds;

    const wordProgressList: WordProgress[] = [
      {
        id: wordB,
        wordId: wordB,
        status: 'known',
        seenCount: 2,
        correctCount: 2,
        updatedAt: '2026-10-27T10:00:00.000Z',
      },
    ];
    const masteryProgressList: MasteryProgress[] = [
      {
        id: `mastery-word-${wordC}`,
        contentType: 'word',
        contentId: wordC,
        sourceDayId: day1.id,
        status: 'stable',
        consecutiveCorrect: 2,
        dueAt: '2026-10-31T10:00:00.000Z',
        updatedAt: '2026-10-27T12:00:00.000Z',
      },
    ];
    const activeReviews = [
      createWordReviewItem({
        wordId: wordD,
        wordText: wordD,
        sourceDayId: day1.id,
        now: NOW,
      }),
    ];

    const ledger = buildWordMemoryLedger({
      course: week1Course,
      wordProgressList,
      masteryProgressList,
      activeReviewItems: activeReviews,
      completedDayIds: [day1.id],
      now: NOW,
    });

    // Completed course day word -> enters at least as Lv.1 learning (never restarted as unseen new)
    expect(ledger.get(wordA)?.stage).toBe('learning');
    expect(ledger.get(wordA)?.dueAt).toBe(NOW);

    // Known word from flashcards -> familiar (+3d)
    expect(ledger.get(wordB)?.stage).toBe('familiar');

    // Course mastery stable -> stable with future dueAt
    expect(ledger.get(wordC)?.stage).toBe('stable');
    expect(ledger.get(wordC)?.dueAt).toBe('2026-10-31T10:00:00.000Z');

    // Active word review item -> learning + weak + due now
    expect(ledger.get(wordD)?.stage).toBe('learning');
    expect(ledger.get(wordD)?.isWeak).toBe(true);
    expect(ledger.get(wordD)?.dueAt).toBe(NOW);
  });

  it('transitions stages and accuracy stats across first-correct, retry-correct, and shown/skipped outcomes', () => {
    const initial = buildWordMemoryLedger({ course: week1Course, now: NOW }).get(week1Course.words[0].id)!;
    expect(initial.stage).toBe('new');

    // New -> first-correct -> Learning (+1d)
    const step1 = applyDictationOutcomeToWordMemory(initial, { outcome: 'first-correct', now: NOW });
    expect(step1.leveledUp).toBe(true);
    expect(step1.nextStage).toBe('learning');
    expect(step1.snapshot.attempts).toBe(1);
    expect(step1.snapshot.firstTryCorrectCount).toBe(1);

    // Learning -> first-correct -> Familiar (+3d)
    const step2 = applyDictationOutcomeToWordMemory(step1.snapshot, {
      outcome: 'first-correct',
      now: '2026-10-29T10:00:00.000Z',
    });
    expect(step2.nextStage).toBe('familiar');

    // Familiar -> first-correct -> Stable (+7d)
    const step3 = applyDictationOutcomeToWordMemory(step2.snapshot, {
      outcome: 'first-correct',
      now: '2026-11-01T10:00:00.000Z',
    });
    expect(step3.nextStage).toBe('stable');

    // Stable -> first-correct -> Mastered (+21d)
    const step4 = applyDictationOutcomeToWordMemory(step3.snapshot, {
      outcome: 'first-correct',
      now: '2026-11-08T10:00:00.000Z',
    });
    expect(step4.nextStage).toBe('mastered');
    expect(step4.snapshot.attempts).toBe(4);
    expect(step4.snapshot.firstTryCorrectCount).toBe(4);

    // Mastered -> shown -> regresses to Familiar (+1d) and records lastWrongDraft + isWeak
    const miss = applyDictationOutcomeToWordMemory(step4.snapshot, {
      outcome: 'shown',
      draft: 'naem',
      now: '2026-11-29T10:00:00.000Z',
    });
    expect(miss.regressed).toBe(true);
    expect(miss.nextStage).toBe('familiar');
    expect(miss.snapshot.isWeak).toBe(true);
    expect(miss.snapshot.wrongCount).toBe(1);
    expect(miss.snapshot.lastWrongDraft).toBe('naem');

    // Retry-correct -> keeps/sets Learning (+1d) with isWeak=true so it must be confirmed tomorrow
    const retry = applyDictationOutcomeToWordMemory(step2.snapshot, {
      outcome: 'retry-correct',
      now: '2026-11-02T10:00:00.000Z',
    });
    expect(retry.nextStage).toBe('learning');
    expect(retry.snapshot.isWeak).toBe(true);
    expect(retry.snapshot.retryCorrectCount).toBe(1);
  });

  it('pauses new words automatically when due backlog reaches 10+ words (anti-avalanche rule)', () => {
    const words = week1Course.words;
    const dueProgress: WordProgress[] = words.slice(0, 11).map((word, index) => ({
      id: word.id,
      wordId: word.id,
      status: index % 2 === 0 ? 'review' : 'seen',
      seenCount: 1,
      correctCount: 0,
      memoryStage: 'learning',
      isWeak: index % 2 === 0,
      dueAt: '2026-10-28T08:00:00.000Z',
      attempts: 1,
      firstTryCorrectCount: 0,
      retryCorrectCount: 0,
      wrongCount: 1,
      updatedAt: '2026-10-27T08:00:00.000Z',
    }));

    const ledger = buildWordMemoryLedger({
      course: week1Course,
      wordProgressList: dueProgress,
      now: NOW,
    });

    const plan = selectSmartWordSession({
      words,
      ledger,
      now: NOW,
    });

    expect(plan.backlogPausedNew).toBe(true);
    expect(plan.sessionWords).toHaveLength(10);
    expect(plan.previewNewWords).toHaveLength(0);
    expect(plan.newIncludedCount).toBe(0);
    expect(plan.dueIncludedCount).toBe(10);
  });

  it('mixes due words with curriculum-ordered new words and advances to next words on subsequent rounds', () => {
    const words = week1Course.words;
    // Mark first 3 words as due learning, next 2 as already practiced today (due tomorrow)
    const progress: WordProgress[] = [
      ...words.slice(0, 3).map((word) => ({
        id: word.id,
        wordId: word.id,
        status: 'review' as const,
        seenCount: 1,
        correctCount: 0,
        memoryStage: 'learning' as const,
        isWeak: true,
        dueAt: '2026-10-28T09:00:00.000Z',
        attempts: 1,
        firstTryCorrectCount: 0,
        retryCorrectCount: 0,
        wrongCount: 1,
        updatedAt: '2026-10-27T09:00:00.000Z',
      })),
      ...words.slice(3, 5).map((word) => ({
        id: word.id,
        wordId: word.id,
        status: 'seen' as const,
        seenCount: 1,
        correctCount: 1,
        memoryStage: 'learning' as const,
        isWeak: false,
        dueAt: '2026-10-29T10:00:00.000Z',
        attempts: 1,
        firstTryCorrectCount: 1,
        retryCorrectCount: 0,
        wrongCount: 0,
        updatedAt: NOW,
      })),
    ];

    const ledger = buildWordMemoryLedger({
      course: week1Course,
      wordProgressList: progress,
      now: NOW,
    });

    const plan = selectSmartWordSession({
      words,
      ledger,
      now: NOW,
    });

    expect(plan.backlogPausedNew).toBe(false);
    expect(plan.dueIncludedCount).toBe(3);
    expect(plan.newIncludedCount).toBe(7);
    expect(plan.previewNewWords.map((word) => word.id)).toEqual(words.slice(5, 12).map((word) => word.id));
    // Never repeats words[3..4] which were already scheduled for tomorrow!
    expect(plan.sessionWords.some((word) => word.id === words[3].id || word.id === words[4].id)).toBe(false);
  });

  it('converts memory snapshots back to WordProgress and MasteryProgress and summarizes overall stats', () => {
    const ledger = buildWordMemoryLedger({ course: week1Course, now: NOW });
    const target = week1Course.words[0];
    const promoted = applyManualWordMarkToMemory(ledger.get(target.id)!, 'mastered', NOW);
    ledger.set(target.id, promoted);

    const wp = toWordProgressRecord(promoted);
    expect(wp.status).toBe('mastered');
    expect(wp.memoryStage).toBe('mastered');
    expect(wp.manualMastered).toBe(true);

    const mp = toSyncedWordMasteryProgress(promoted, null, NOW);
    expect(mp?.status).toBe('mastered');
    expect(mp?.contentId).toBe(target.id);

    const summary = summarizeWordMemoryLedger(week1Course.words, ledger, NOW);
    expect(summary.masteredCount).toBe(1);
    expect(summary.newCount).toBe(week1Course.words.length - 1);
  });
});
