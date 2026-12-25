import type { WordStoryContent } from '../content/wordStories';
import { addLocalCalendarDays } from './mastery';
import type { StoryDictationProgress, StoryProgress } from '../storage/storyProgress';

export type StoryTrainingStage = 'unread' | 'in_progress' | 'read' | 'practiced' | 'mastered';

export const STORY_DICTATION_MEMORY_STORAGE_KEY = 'basic-english-story-dictation-memory-v1';

export interface StoryRecommendation {
  story: WordStoryContent;
  action: 'reading' | 'dictation';
  stage: StoryTrainingStage;
  isDue: boolean;
  reason: string;
}

export function loadAllStoryDictationMemory(
  storage: Storage | undefined = typeof window !== 'undefined' ? window.localStorage : undefined,
): Record<string, StoryDictationProgress> {
  if (!storage) return {};
  try {
    const raw = storage.getItem(STORY_DICTATION_MEMORY_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const result: Record<string, StoryDictationProgress> = {};
    for (const [storyId, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
      const entry = value as Record<string, unknown>;
      if (
        typeof entry.attempts === 'number' &&
        typeof entry.firstCorrectPages === 'number' &&
        typeof entry.totalPages === 'number' &&
        typeof entry.lastAccuracy === 'number' &&
        typeof entry.bestAccuracy === 'number' &&
        (entry.stage === 'practiced' || entry.stage === 'mastered') &&
        typeof entry.lastPracticedAt === 'string'
      ) {
        result[storyId] = {
          attempts: entry.attempts,
          firstCorrectPages: entry.firstCorrectPages,
          totalPages: entry.totalPages,
          lastAccuracy: entry.lastAccuracy,
          bestAccuracy: entry.bestAccuracy,
          stage: entry.stage,
          ...(typeof entry.dueAt === 'string' ? { dueAt: entry.dueAt } : {}),
          lastPracticedAt: entry.lastPracticedAt,
        };
      }
    }
    return result;
  } catch {
    return {};
  }
}

export function saveStoryDictationMemory(
  storyId: string,
  dictation: StoryDictationProgress,
  storage: Storage | undefined = typeof window !== 'undefined' ? window.localStorage : undefined,
): boolean {
  if (!storage) return false;
  try {
    const current = loadAllStoryDictationMemory(storage);
    current[storyId] = dictation;
    storage.setItem(STORY_DICTATION_MEMORY_STORAGE_KEY, JSON.stringify(current));
    return true;
  } catch {
    return false;
  }
}

export function resolveStoryDictation(
  progress: StoryProgress,
  dictationMemory?: StoryDictationProgress,
): StoryDictationProgress | undefined {
  if (!dictationMemory) return progress.dictation;
  if (!progress.dictation) return dictationMemory;
  return dictationMemory.lastPracticedAt >= progress.dictation.lastPracticedAt
    ? dictationMemory
    : progress.dictation;
}

export function getStoryTrainingStage(
  progress: StoryProgress,
  dictationOverride?: StoryDictationProgress,
): StoryTrainingStage {
  const dictation = resolveStoryDictation(progress, dictationOverride);
  if (dictation?.stage === 'mastered') return 'mastered';
  if (dictation?.stage === 'practiced') return 'practiced';
  if (progress.read) return 'read';
  if (progress.pageIndex !== undefined && progress.pageIndex > 0) return 'in_progress';
  return 'unread';
}

export function isStoryDictationDue(
  progress: StoryProgress,
  nowIso: string,
  dictationOverride?: StoryDictationProgress,
): boolean {
  const dictation = resolveStoryDictation(progress, dictationOverride);
  if (!dictation?.dueAt) return false;
  return dictation.dueAt <= nowIso;
}

export function getStoryStatusBadgeLabel(
  progress: StoryProgress,
  nowIso: string,
  dictationOverride?: StoryDictationProgress,
): string {
  const dictation = resolveStoryDictation(progress, dictationOverride);
  const stage = getStoryTrainingStage(progress, dictation);
  if (stage === 'mastered') {
    return isStoryDictationDue(progress, nowIso, dictation) ? '★ Mastered · Due' : '★ Mastered';
  }
  if (stage === 'practiced') {
    const accuracy = dictation?.lastAccuracy ?? 0;
    return isStoryDictationDue(progress, nowIso, dictation)
      ? `Dictated ${accuracy}% · Due`
      : `Dictated ${accuracy}%`;
  }
  if (stage === 'read') return '✓ Read';
  if (stage === 'in_progress') return 'In progress';
  return 'Unread';
}

export function recordStoryDictationCompletion(
  previous: StoryDictationProgress | undefined,
  input: {
    firstCorrectPages: number;
    totalPages: number;
    now: string;
  },
): StoryDictationProgress {
  const safeTotal = Math.max(1, input.totalPages);
  const clampedCorrect = Math.max(0, Math.min(safeTotal, input.firstCorrectPages));
  const lastAccuracy = Math.round((clampedCorrect / safeTotal) * 100);
  const bestAccuracy = Math.max(previous?.bestAccuracy ?? 0, lastAccuracy);
  const isPerfect = clampedCorrect === safeTotal;
  const stage: 'practiced' | 'mastered' = isPerfect || previous?.stage === 'mastered' ? 'mastered' : 'practiced';
  const intervalDays = isPerfect ? 7 : 1;

  return {
    attempts: (previous?.attempts ?? 0) + 1,
    firstCorrectPages: clampedCorrect,
    totalPages: safeTotal,
    lastAccuracy,
    bestAccuracy,
    stage,
    dueAt: addLocalCalendarDays(new Date(input.now), intervalDays).toISOString(),
    lastPracticedAt: input.now,
  };
}

export function selectRecommendedStory(input: {
  stories: WordStoryContent[];
  progressById: Record<string, StoryProgress>;
  dictationById?: Record<string, StoryDictationProgress>;
  dictationEligibleIds?: Set<string>;
  currentWeek?: number;
  now: string;
}): StoryRecommendation | null {
  if (input.stories.length === 0) return null;

  const currentWeek = input.currentWeek ?? 1;
  const canDictate = (storyId: string) =>
    input.dictationEligibleIds ? input.dictationEligibleIds.has(storyId) : true;
  const getProgress = (storyId: string): StoryProgress =>
    input.progressById[storyId] ?? { read: false, sentence: '' };
  const getDictation = (storyId: string): StoryDictationProgress | undefined =>
    resolveStoryDictation(getProgress(storyId), input.dictationById?.[storyId]);

  // 1. Practiced stories whose dictation review is due now.
  const duePracticed = input.stories
    .filter((story) => {
      const dictation = getDictation(story.id);
      return (
        canDictate(story.id) &&
        dictation?.stage === 'practiced' &&
        isStoryDictationDue(getProgress(story.id), input.now, dictation)
      );
    })
    .sort((left, right) =>
      (getDictation(left.id)?.dueAt ?? '').localeCompare(getDictation(right.id)?.dueAt ?? ''),
    );
  if (duePracticed[0]) {
    const dictation = getDictation(duePracticed[0].id);
    return {
      story: duePracticed[0],
      action: 'dictation',
      stage: 'practiced',
      isDue: true,
      reason: `Dictation review due · Last score ${dictation?.lastAccuracy ?? 0}%`,
    };
  }

  // 2. Half-read story in progress (most recently opened first).
  const inProgress = input.stories
    .filter((story) => {
      const progress = getProgress(story.id);
      return !progress.read && progress.pageIndex !== undefined && progress.pageIndex > 0;
    })
    .sort((left, right) =>
      (getProgress(right.id).lastOpenedAt ?? '').localeCompare(getProgress(left.id).lastOpenedAt ?? ''),
    );
  if (inProgress[0]) {
    const progress = getProgress(inProgress[0].id);
    const pageNum = Math.min(inProgress[0].pages.length, (progress.pageIndex ?? 0) + 1);
    return {
      story: inProgress[0],
      action: 'reading',
      stage: 'in_progress',
      isDue: false,
      reason: `Continue reading from page ${pageNum}`,
    };
  }

  // 3. Read story not yet dictated (complete the Read -> Dictate training loop).
  const readNotDictated = input.stories.filter((story) => {
    const progress = getProgress(story.id);
    const dictation = getDictation(story.id);
    return progress.read && !dictation && canDictate(story.id) && story.courseWeek <= currentWeek + 4;
  });
  if (readNotDictated[0]) {
    return {
      story: readNotDictated[0],
      action: 'dictation',
      stage: 'read',
      isDue: false,
      reason: 'Story read · Ready for 4-page sentence dictation',
    };
  }

  // 4. Next unread story aligned with current course week (or earliest unread story).
  const unreadForCurrentStage =
    input.stories.find((story) => !getProgress(story.id).read && story.courseWeek <= currentWeek) ??
    input.stories.find((story) => !getProgress(story.id).read);
  if (unreadForCurrentStage) {
    return {
      story: unreadForCurrentStage,
      action: 'reading',
      stage: 'unread',
      isDue: false,
      reason:
        unreadForCurrentStage.courseWeek <= currentWeek
          ? `Recommended for Week ${currentWeek}`
          : `Read after Week ${unreadForCurrentStage.courseWeek}`,
    };
  }

  // 5. Any remaining read-not-dictated story across later weeks, or due mastered story.
  const anyReadNotDictated = input.stories.find((story) => {
    const progress = getProgress(story.id);
    return progress.read && !getDictation(story.id) && canDictate(story.id);
  });
  if (anyReadNotDictated) {
    return {
      story: anyReadNotDictated,
      action: 'dictation',
      stage: 'read',
      isDue: false,
      reason: 'Story read · Ready for 4-page sentence dictation',
    };
  }

  const dueMastered = input.stories.find((story) => {
    const dictation = getDictation(story.id);
    return (
      canDictate(story.id) &&
      dictation?.stage === 'mastered' &&
      isStoryDictationDue(getProgress(story.id), input.now, dictation)
    );
  });
  if (dueMastered) {
    return {
      story: dueMastered,
      action: 'dictation',
      stage: 'mastered',
      isDue: true,
      reason: 'Spaced review due · Keep sentences fresh',
    };
  }

  return null;
}
