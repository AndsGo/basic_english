import { afterEach, describe, expect, it } from 'vitest';
import { createCapabilityCheckAttempt } from '../domain/capabilityCheck';
import { createPendingMasteryProgress } from '../domain/mastery';
import { createWordReviewItem, resolveReviewItem } from '../domain/review';
import { createIndexedDbProgressRepository } from './indexedDbProgressRepository';
import {
  exportLearningBackup,
  importLearningBackup,
  LearningBackupError,
  mergeLearningSnapshots,
  parseLearningBackup,
  PREFERENCE_STORAGE_KEYS,
  serializeLearningBackup,
} from './learningBackup';
import { loadStoryProgress, saveStoryProgress } from './storyProgress';

let dbSeq = 0;
function nextDb(prefix: string) {
  dbSeq += 1;
  return `backup-test-${prefix}-${dbSeq}`;
}

afterEach(() => {
  window.localStorage.clear();
});

describe('learningBackup snapshot, validation, and smart merge', () => {
  it('exports and round-trips IndexedDB stores, story progress, and user preferences', async () => {
    const sourceRepo = createIndexedDbProgressRepository(nextDb('source'));
    await sourceRepo.saveDayProgress({
      id: 'day-001',
      dayId: 'day-001',
      status: 'completed',
      currentStep: 'done',
      completedStepIds: ['mastery-review', 'review', 'words', 'patterns', 'drills', 'translate', 'output'],
      startedAt: '2026-12-20T08:00:00.000Z',
      completedAt: '2026-12-20T08:20:00.000Z',
      updatedAt: '2026-12-20T08:20:00.000Z',
      contentVersion: '1.2.0',
    });
    await sourceRepo.saveUserOutput({
      id: 'output-day-001',
      dayId: 'day-001',
      text: 'My name is Lin. I am from China.',
      sentenceCount: 2,
      selfRating: 'easy',
      checklist: {
        usedTargetPattern: true,
        usedLessonWords: true,
        hasSubjects: true,
        meaningIsClear: true,
      },
      updatedAt: '2026-12-20T08:19:00.000Z',
    });
    await sourceRepo.saveCapabilityCheckAttempt!(
      createCapabilityCheckAttempt({
        capabilityId: 'introduce-myself',
        taskId: 'check-self',
        dayId: 'day-001',
        listeningCorrect: true,
        writtenText: 'My name is Lin. I am from China. I am a student.',
        usedHints: [],
        meaningComplete: true,
        clarity: 'clear',
        now: '2026-12-20T08:05:00.000Z',
      }),
    );
    saveStoryProgress('give-the-pen', {
      read: true,
      sentence: 'Please give me that book.',
      pageIndex: 4,
      lastOpenedAt: '2026-12-20T09:00:00.000Z',
    });
    window.localStorage.setItem(PREFERENCE_STORAGE_KEYS.showChineseHelp, 'true');
    window.localStorage.setItem(PREFERENCE_STORAGE_KEYS.speechRate, 'slow');
    window.localStorage.setItem(PREFERENCE_STORAGE_KEYS.speechLanguage, 'en-GB');
    window.localStorage.setItem(PREFERENCE_STORAGE_KEYS.themePreference, 'dark');

    const snapshot = await exportLearningBackup(sourceRepo, '2026-12-20T10:00:00.000Z');
    const json = serializeLearningBackup(snapshot);

    window.localStorage.clear();
    const targetRepo = createIndexedDbProgressRepository(nextDb('target'));
    const result = await importLearningBackup(targetRepo, json, '2026-12-21T10:00:00.000Z');

    expect(result.summary).toEqual({
      completedDayCount: 1,
      storyReadCount: 1,
      savedExpressionCount: 2,
      activeReviewCount: 0,
    });
    expect((await targetRepo.getDayProgress('day-001'))?.status).toBe('completed');
    expect((await targetRepo.getUserOutput('day-001'))?.text).toBe('My name is Lin. I am from China.');
    expect(await targetRepo.listCapabilityCheckAttempts!()).toHaveLength(1);
    expect(loadStoryProgress('give-the-pen')).toMatchObject({
      read: true,
      sentence: 'Please give me that book.',
    });
    expect(window.localStorage.getItem(PREFERENCE_STORAGE_KEYS.showChineseHelp)).toBe('true');
    expect(window.localStorage.getItem(PREFERENCE_STORAGE_KEYS.speechRate)).toBe('slow');
    expect(window.localStorage.getItem(PREFERENCE_STORAGE_KEYS.speechLanguage)).toBe('en-GB');
    expect(window.localStorage.getItem(PREFERENCE_STORAGE_KEYS.themePreference)).toBe('dark');
  });

  it('non-destructively merges diverging laptop and phone progress without letting fresh placeholders overwrite real work', async () => {
    // Laptop completed Day 1 yesterday, answered mastery item, created review item, and wrote a story sentence.
    const laptopRepo = createIndexedDbProgressRepository(nextDb('laptop'));
    await laptopRepo.saveDayProgress({
      id: 'day-001',
      dayId: 'day-001',
      status: 'completed',
      currentStep: 'done',
      completedStepIds: ['words', 'patterns', 'output'],
      startedAt: '2026-12-21T08:00:00.000Z',
      completedAt: '2026-12-21T08:25:00.000Z',
      updatedAt: '2026-12-21T08:25:00.000Z',
      contentVersion: '1.2.0',
    });
    await laptopRepo.saveUserOutput({
      id: 'output-day-001',
      dayId: 'day-001',
      text: 'My name is Mei.',
      sentenceCount: 1,
      selfRating: 'ok',
      checklist: {
        usedTargetPattern: true,
        usedLessonWords: true,
        hasSubjects: true,
        meaningIsClear: true,
      },
      updatedAt: '2026-12-21T08:24:00.000Z',
    });
    const pendingMastery = createPendingMasteryProgress({
      contentType: 'word',
      contentId: 'name',
      sourceDayId: 'day-001',
      now: '2026-12-21T08:00:00.000Z',
    });
    await laptopRepo.saveMasteryProgress({
      ...pendingMastery,
      status: 'stable',
      consecutiveCorrect: 2,
      lastAnsweredAt: '2026-12-21T09:00:00.000Z',
      updatedAt: '2026-12-21T09:00:00.000Z',
    });
    const activeReview = createWordReviewItem({
      wordId: 'friend',
      wordText: 'friend',
      sourceDayId: 'day-001',
      now: '2026-12-21T08:30:00.000Z',
    });
    await laptopRepo.saveReviewItem(activeReview);
    await laptopRepo.saveStudyActivity({
      id: 'activity-2026-12-21',
      localDate: '2026-12-21',
      completedDayIds: ['day-001'],
    });
    saveStoryProgress('give-the-pen', {
      read: true,
      sentence: 'I give my friend tea.',
      lastOpenedAt: '2026-12-21T09:10:00.000Z',
    });
    const laptopBackup = await exportLearningBackup(laptopRepo, '2026-12-21T10:00:00.000Z');

    // Phone opened fresh today (auto-seeded Day 1 pending_validation & blank draft), resolved the review item later,
    // completed Day 2, and read a second story + re-opened give-the-pen without typing a new sentence.
    window.localStorage.clear();
    const phoneRepo = createIndexedDbProgressRepository(nextDb('phone'));
    await phoneRepo.saveDayProgress({
      id: 'day-001',
      dayId: 'day-001',
      status: 'in_progress',
      currentStep: 'mastery-review',
      completedStepIds: [],
      startedAt: '2026-12-22T09:00:00.000Z',
      updatedAt: '2026-12-22T09:00:00.000Z',
      contentVersion: '1.2.0',
    });
    await phoneRepo.saveDayProgress({
      id: 'day-002',
      dayId: 'day-002',
      status: 'completed',
      currentStep: 'done',
      completedStepIds: ['words', 'output'],
      startedAt: '2026-12-22T09:05:00.000Z',
      completedAt: '2026-12-22T09:20:00.000Z',
      updatedAt: '2026-12-22T09:20:00.000Z',
      contentVersion: '1.2.0',
    });
    await phoneRepo.saveUserOutput({
      id: 'output-day-001',
      dayId: 'day-001',
      text: '   ',
      sentenceCount: 0,
      selfRating: 'ok',
      checklist: {
        usedTargetPattern: false,
        usedLessonWords: false,
        hasSubjects: false,
        meaningIsClear: false,
      },
      updatedAt: '2026-12-22T09:00:00.000Z',
    });
    await phoneRepo.saveMasteryProgress(
      createPendingMasteryProgress({
        contentType: 'word',
        contentId: 'name',
        sourceDayId: 'day-001',
        now: '2026-12-22T09:00:00.000Z',
      }),
    );
    await phoneRepo.saveReviewItem(resolveReviewItem(activeReview, '2026-12-22T09:15:00.000Z'));
    await phoneRepo.saveStudyActivity({
      id: 'activity-2026-12-21',
      localDate: '2026-12-21',
      completedDayIds: ['day-002'],
    });
    saveStoryProgress('give-the-pen', {
      read: true,
      sentence: '',
      pageIndex: 2,
      lastOpenedAt: '2026-12-22T09:30:00.000Z',
    });
    saveStoryProgress('under-the-chair', {
      read: true,
      sentence: 'The cat is under the chair.',
      lastOpenedAt: '2026-12-22T09:35:00.000Z',
    });

    const phoneSnapshot = await exportLearningBackup(phoneRepo, '2026-12-22T10:00:00.000Z');
    const { snapshot: merged, summary } = mergeLearningSnapshots(
      phoneSnapshot,
      laptopBackup,
      '2026-12-22T10:05:00.000Z',
    );

    expect(summary.completedDayCount).toBe(2);
    expect(summary.storyReadCount).toBe(2);
    expect(summary.savedExpressionCount).toBe(3); // Day 1 output + 2 story sentences
    expect(summary.activeReviewCount).toBe(0); // Newer resolved review on phone wins

    const day1 = merged.database.dayProgress.find((d) => d.dayId === 'day-001');
    expect(day1?.status).toBe('completed');
    expect(merged.database.userOutputs.find((o) => o.dayId === 'day-001')?.text).toBe('My name is Mei.');
    expect(merged.database.masteryProgress.find((m) => m.contentId === 'name')?.status).toBe('stable');
    expect(merged.database.studyActivities[0].completedDayIds).toEqual(['day-002', 'day-001']);
    expect(merged.storyProgress['give-the-pen'].sentence).toBe('I give my friend tea.');
  });

  it('rejects malformed or incompatible backup files with clear user-facing errors', () => {
    expect(() => parseLearningBackup('{not valid json')).toThrow(LearningBackupError);
    expect(() => parseLearningBackup(JSON.stringify({ app: 'other-app', schemaVersion: 1 }))).toThrow(
      /not a Basic English learning backup/,
    );
    expect(() =>
      parseLearningBackup(
        JSON.stringify({
          app: 'basic-english',
          schemaVersion: 99,
          database: {},
        }),
      ),
    ).toThrow(/newer version of Basic English/);
    expect(() =>
      parseLearningBackup(
        JSON.stringify({
          app: 'basic-english',
          schemaVersion: 1,
          database: { dayProgress: [{ wrongKey: true }] },
        }),
      ),
    ).toThrow(/missing "id"/);
  });
});
