import { describe, expect, it } from 'vitest';
import { wordStories } from '../content/wordStories';
import type { StoryProgress } from '../storage/storyProgress';
import {
  getStoryStatusBadgeLabel,
  getStoryTrainingStage,
  recordStoryDictationCompletion,
  selectRecommendedStory,
} from './storyMemory';

const NOW = '2026-10-28T10:00:00.000Z';

describe('storyMemory domain', () => {
  it('tracks 3-stage story progression from unread -> read -> practiced -> mastered', () => {
    expect(getStoryTrainingStage({ read: false })).toBe('unread');
    expect(getStoryTrainingStage({ read: false, pageIndex: 2 })).toBe('in_progress');
    expect(getStoryTrainingStage({ read: true })).toBe('read');

    const practiced = recordStoryDictationCompletion(undefined, {
      firstCorrectPages: 3,
      totalPages: 4,
      now: NOW,
    });
    expect(practiced.stage).toBe('practiced');
    expect(practiced.lastAccuracy).toBe(75);
    expect(getStoryStatusBadgeLabel({ read: true, dictation: practiced }, NOW)).toBe('Dictated 75%');

    const mastered = recordStoryDictationCompletion(practiced, {
      firstCorrectPages: 4,
      totalPages: 4,
      now: '2026-10-29T10:00:00.000Z',
    });
    expect(mastered.stage).toBe('mastered');
    expect(mastered.lastAccuracy).toBe(100);
    expect(mastered.bestAccuracy).toBe(100);
    expect(mastered.attempts).toBe(2);
    expect(getStoryStatusBadgeLabel({ read: true, dictation: mastered }, '2026-10-29T10:00:00.000Z')).toBe('★ Mastered');
  });

  it('recommends due dictation stories first, then half-read, then read-not-dictated, then next unread story', () => {
    const sampleStories = wordStories.slice(0, 4);
    const [s1, s2, s3] = sampleStories;

    // Fresh user -> recommends first unread story aligned with course week
    const freshRec = selectRecommendedStory({
      stories: sampleStories,
      progressById: {},
      currentWeek: 1,
      now: NOW,
    });
    expect(freshRec?.story.id).toBe(s1.id);
    expect(freshRec?.action).toBe('reading');

    // Read s1 -> recommends sentence dictation on s1 to complete Read -> Dictate loop
    const afterReadMap: Record<string, StoryProgress> = {
      [s1.id]: { read: true },
    };
    const dictateRec = selectRecommendedStory({
      stories: sampleStories,
      progressById: afterReadMap,
      currentWeek: s1.courseWeek,
      now: NOW,
    });
    expect(dictateRec?.story.id).toBe(s1.id);
    expect(dictateRec?.action).toBe('dictation');

    // Half-read s2 takes priority over starting new unread s3 once s1 is dictated
    const inProgressMap: Record<string, StoryProgress> = {
      [s1.id]: {
        read: true,
        dictation: recordStoryDictationCompletion(undefined, { firstCorrectPages: 4, totalPages: 4, now: NOW }),
      },
      [s2.id]: { read: false, pageIndex: 2, lastOpenedAt: NOW },
    };
    const continueRec = selectRecommendedStory({
      stories: sampleStories,
      progressById: inProgressMap,
      currentWeek: s2.courseWeek,
      now: NOW,
    });
    expect(continueRec?.story.id).toBe(s2.id);
    expect(continueRec?.action).toBe('reading');

    // Overdue practiced dictation on s3 takes top priority
    const overdueMap: Record<string, StoryProgress> = {
      ...inProgressMap,
      [s3.id]: {
        read: true,
        dictation: {
          attempts: 1,
          firstCorrectPages: 2,
          totalPages: 4,
          lastAccuracy: 50,
          bestAccuracy: 50,
          stage: 'practiced',
          dueAt: '2026-10-28T08:00:00.000Z',
          lastPracticedAt: '2026-10-27T08:00:00.000Z',
        },
      },
    };
    const dueRec = selectRecommendedStory({
      stories: sampleStories,
      progressById: overdueMap,
      currentWeek: s3.courseWeek,
      now: NOW,
    });
    expect(dueRec?.story.id).toBe(s3.id);
    expect(dueRec?.action).toBe('dictation');
    expect(dueRec?.isDue).toBe(true);
  });
});
