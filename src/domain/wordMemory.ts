import type { DictationOutcome } from './dictation';
import { addLocalCalendarDays, type MasteryProgress, type MasteryStatus } from './mastery';
import { hasActiveWordReviewItem, type ReviewItem } from './review';
import type { Course, Word } from './types';
import type { WordProgress } from '../storage/progressRepository';

export type WordMemoryStage = 'new' | 'learning' | 'familiar' | 'stable' | 'mastered';

export const DUE_BACKLOG_PAUSE_NEW_THRESHOLD = 10;
export const MAX_DUE_WORDS_WITH_NEW = 7;
export const DEFAULT_SMART_SESSION_SIZE = 10;

export const WORD_MEMORY_INTERVAL_DAYS: Record<Exclude<WordMemoryStage, 'new'>, number> = {
  learning: 1,
  familiar: 3,
  stable: 7,
  mastered: 21,
};

export interface WordMemorySnapshot {
  wordId: string;
  stage: WordMemoryStage;
  isWeak: boolean;
  consecutiveCorrect: number;
  attempts: number;
  firstTryCorrectCount: number;
  retryCorrectCount: number;
  wrongCount: number;
  dueAt?: string;
  lastPracticedAt?: string;
  lastWrongDraft?: string;
  manualMastered?: boolean;
  sourceDayId: string;
  updatedAt?: string;
}

export interface WordMemoryTransition {
  previousStage: WordMemoryStage;
  nextStage: WordMemoryStage;
  leveledUp: boolean;
  regressed: boolean;
  snapshot: WordMemorySnapshot;
}

export interface WordMemorySummaryStats {
  totalWords: number;
  newCount: number;
  learningCount: number;
  familiarCount: number;
  stableCount: number;
  masteredCount: number;
  inProgressCount: number;
  dueCount: number;
  weakCount: number;
  totalAttempts: number;
  totalFirstTryCorrect: number;
  accuracyPercent: number | null;
}

export type SmartSessionMode = 'smart' | 'weak' | 'due';

export interface SmartWordSessionPlan {
  mode: SmartSessionMode;
  sessionWords: Word[];
  previewNewWords: Word[];
  dueIncludedCount: number;
  newIncludedCount: number;
  weakIncludedCount: number;
  totalDueCount: number;
  backlogPausedNew: boolean;
  isAheadPractice: boolean;
}

const STAGE_RANK: Record<WordMemoryStage, number> = {
  new: 0,
  learning: 1,
  familiar: 2,
  stable: 3,
  mastered: 4,
};

export function getWordMemoryStageLabel(stage: WordMemoryStage): string {
  switch (stage) {
    case 'new':
      return 'New';
    case 'learning':
      return 'Learning';
    case 'familiar':
      return 'Familiar';
    case 'stable':
      return 'Stable';
    case 'mastered':
      return 'Mastered';
  }
}

export function scheduleWordMemoryDueAt(nowIso: string, days: number): string {
  return addLocalCalendarDays(new Date(nowIso), days).toISOString();
}

export function isWordMemoryDue(snapshot: WordMemorySnapshot, nowIso: string): boolean {
  if (snapshot.stage === 'new') return false;
  if (!snapshot.dueAt) return true;
  return snapshot.dueAt <= nowIso;
}

export function getWordAccuracyPercent(snapshot: Pick<WordMemorySnapshot, 'attempts' | 'firstTryCorrectCount'>): number | null {
  if (snapshot.attempts <= 0) return null;
  return Math.round((snapshot.firstTryCorrectCount / snapshot.attempts) * 100);
}

function compareIso(left: string | undefined, right: string | undefined): number {
  const leftMs = left ? Date.parse(left) : Number.NaN;
  const rightMs = right ? Date.parse(right) : Number.NaN;
  if (Number.isFinite(leftMs) && Number.isFinite(rightMs)) return leftMs - rightMs;
  if (Number.isFinite(leftMs)) return 1;
  if (Number.isFinite(rightMs)) return -1;
  return (left ?? '').localeCompare(right ?? '');
}

function stageFromLegacyWordStatus(status: WordProgress['status']): WordMemoryStage {
  switch (status) {
    case 'mastered':
      return 'mastered';
    case 'known':
      return 'familiar';
    case 'review':
    case 'seen':
      return 'learning';
    case 'new':
    default:
      return 'new';
  }
}

function stageFromMasteryStatus(status: MasteryStatus): WordMemoryStage {
  switch (status) {
    case 'mastered':
      return 'mastered';
    case 'stable':
      return 'stable';
    case 'learning':
    case 'pending_validation':
    case 'needs_reinforcement':
      return 'learning';
  }
}

function maxStage(left: WordMemoryStage, right: WordMemoryStage): WordMemoryStage {
  return STAGE_RANK[left] >= STAGE_RANK[right] ? left : right;
}

export function buildSourceDayByWordId(course: Course): Map<string, string> {
  const map = new Map<string, string>();
  for (const week of course.weeks) {
    for (const day of week.days) {
      for (const wordId of day.wordIds) {
        if (!map.has(wordId)) {
          map.set(wordId, day.id);
        }
      }
    }
  }
  return map;
}

export function buildCompletedCourseWordIds(course: Course, completedDayIds: string[]): Set<string> {
  const completedSet = new Set(completedDayIds);
  const studiedWordIds = new Set<string>();
  for (const week of course.weeks) {
    for (const day of week.days) {
      if (!completedSet.has(day.id)) continue;
      for (const wordId of day.wordIds) {
        studiedWordIds.add(wordId);
      }
    }
  }
  return studiedWordIds;
}

export function buildWordMemoryLedger(input: {
  course: Course;
  wordProgressList?: WordProgress[];
  masteryProgressList?: MasteryProgress[];
  activeReviewItems?: ReviewItem[];
  completedDayIds?: string[];
  now: string;
}): Map<string, WordMemorySnapshot> {
  const wordProgressById = new Map<string, WordProgress>();
  for (const record of input.wordProgressList ?? []) {
    wordProgressById.set(record.wordId || record.id, record);
  }

  const masteryByWordId = new Map<string, MasteryProgress>();
  for (const record of input.masteryProgressList ?? []) {
    if (record.contentType === 'word') {
      masteryByWordId.set(record.contentId, record);
    }
  }

  const activeReviews = input.activeReviewItems ?? [];
  const studiedInCourse = buildCompletedCourseWordIds(input.course, input.completedDayIds ?? []);
  const sourceDayByWordId = buildSourceDayByWordId(input.course);
  const ledger = new Map<string, WordMemorySnapshot>();

  for (const word of input.course.words) {
    const wp = wordProgressById.get(word.id);
    const mp = masteryByWordId.get(word.id);
    const hasActiveReview = hasActiveWordReviewItem(activeReviews, word.id);
    const sourceDayId = mp?.sourceDayId ?? sourceDayByWordId.get(word.id) ?? 'words-practice';

    if (wp?.memoryStage) {
      let stage: WordMemoryStage = wp.memoryStage;
      let isWeak = Boolean(wp.isWeak);
      let dueAt = wp.dueAt;

      if (mp && compareIso(mp.updatedAt, wp.updatedAt) > 0) {
        const masteryStage = stageFromMasteryStatus(mp.status);
        if (mp.status === 'needs_reinforcement') {
          isWeak = true;
          if (stage === 'mastered') stage = 'familiar';
          else if (stage === 'new') stage = 'learning';
          dueAt = dueAt && compareIso(dueAt, mp.dueAt) <= 0 ? dueAt : mp.dueAt;
        } else {
          stage = maxStage(stage, masteryStage);
          if (!dueAt || compareIso(mp.dueAt, dueAt) > 0) {
            dueAt = mp.dueAt;
          }
        }
      }

      if (hasActiveReview && stage !== 'mastered') {
        if (stage === 'new') stage = 'learning';
        isWeak = true;
        if (!dueAt || dueAt > input.now) {
          dueAt = input.now;
        }
      }

      if (stage === 'new' && studiedInCourse.has(word.id)) {
        stage = 'learning';
        dueAt = dueAt ?? input.now;
      }

      ledger.set(word.id, {
        wordId: word.id,
        stage,
        isWeak,
        consecutiveCorrect: wp.consecutiveCorrect ?? 0,
        attempts: wp.attempts ?? 0,
        firstTryCorrectCount: wp.firstTryCorrectCount ?? 0,
        retryCorrectCount: wp.retryCorrectCount ?? 0,
        wrongCount: wp.wrongCount ?? 0,
        dueAt,
        lastPracticedAt: wp.lastPracticedAt ?? wp.lastSeenAt,
        lastWrongDraft: wp.lastWrongDraft,
        manualMastered: wp.manualMastered,
        sourceDayId,
        updatedAt: wp.updatedAt,
      });
      continue;
    }

    let stage: WordMemoryStage = 'new';
    let isWeak = false;
    let dueAt: string | undefined;
    let consecutiveCorrect = 0;

    if (wp) {
      stage = maxStage(stage, stageFromLegacyWordStatus(wp.status));
      if (wp.status === 'review') {
        isWeak = true;
        dueAt = input.now;
      } else if (wp.status === 'known') {
        dueAt = scheduleWordMemoryDueAt(wp.updatedAt || input.now, WORD_MEMORY_INTERVAL_DAYS.familiar);
      } else if (wp.status === 'mastered') {
        dueAt = scheduleWordMemoryDueAt(wp.updatedAt || input.now, WORD_MEMORY_INTERVAL_DAYS.mastered);
      } else if (wp.status === 'seen') {
        dueAt = input.now;
      }
    }

    if (mp) {
      stage = maxStage(stage, stageFromMasteryStatus(mp.status));
      consecutiveCorrect = Math.max(consecutiveCorrect, mp.consecutiveCorrect);
      if (mp.status === 'needs_reinforcement') {
        isWeak = true;
      }
      if (!dueAt || (wp?.status !== 'review' && compareIso(mp.updatedAt, wp?.updatedAt) >= 0)) {
        dueAt = mp.dueAt;
      }
    }

    if (hasActiveReview) {
      stage = maxStage(stage, 'learning');
      isWeak = true;
      dueAt = input.now;
    }

    if (stage === 'new' && studiedInCourse.has(word.id)) {
      stage = 'learning';
      dueAt = input.now;
    }

    ledger.set(word.id, {
      wordId: word.id,
      stage,
      isWeak,
      consecutiveCorrect,
      attempts: 0,
      firstTryCorrectCount: 0,
      retryCorrectCount: 0,
      wrongCount: 0,
      dueAt,
      lastPracticedAt: wp?.lastSeenAt ?? mp?.lastAnsweredAt,
      sourceDayId,
      updatedAt: wp?.updatedAt ?? mp?.updatedAt,
    });
  }

  return ledger;
}

export function applyDictationOutcomeToWordMemory(
  current: WordMemorySnapshot,
  input: {
    outcome: DictationOutcome;
    draft?: string;
    now: string;
  },
): WordMemoryTransition {
  const previousStage = current.stage;

  if (input.outcome === 'first-correct') {
    const nextStage: WordMemoryStage =
      previousStage === 'new'
        ? 'learning'
        : previousStage === 'learning'
          ? 'familiar'
          : previousStage === 'familiar'
            ? 'stable'
            : 'mastered';
    const intervalDays = WORD_MEMORY_INTERVAL_DAYS[nextStage];
    const snapshot: WordMemorySnapshot = {
      ...current,
      stage: nextStage,
      isWeak: false,
      consecutiveCorrect: current.consecutiveCorrect + 1,
      attempts: current.attempts + 1,
      firstTryCorrectCount: current.firstTryCorrectCount + 1,
      dueAt: scheduleWordMemoryDueAt(input.now, intervalDays),
      lastPracticedAt: input.now,
      updatedAt: input.now,
    };
    return {
      previousStage,
      nextStage,
      leveledUp: STAGE_RANK[nextStage] > STAGE_RANK[previousStage],
      regressed: false,
      snapshot,
    };
  }

  if (input.outcome === 'retry-correct') {
    const nextStage: WordMemoryStage = 'learning';
    const snapshot: WordMemorySnapshot = {
      ...current,
      stage: nextStage,
      isWeak: true,
      consecutiveCorrect: 0,
      attempts: current.attempts + 1,
      retryCorrectCount: current.retryCorrectCount + 1,
      dueAt: scheduleWordMemoryDueAt(input.now, WORD_MEMORY_INTERVAL_DAYS.learning),
      lastPracticedAt: input.now,
      manualMastered: false,
      updatedAt: input.now,
    };
    return {
      previousStage,
      nextStage,
      leveledUp: false,
      regressed: STAGE_RANK[nextStage] < STAGE_RANK[previousStage],
      snapshot,
    };
  }

  // 'shown' | 'skipped'
  const nextStage: WordMemoryStage = previousStage === 'mastered' ? 'familiar' : 'learning';
  const trimmedDraft = input.draft?.trim();
  const snapshot: WordMemorySnapshot = {
    ...current,
    stage: nextStage,
    isWeak: true,
    consecutiveCorrect: 0,
    attempts: current.attempts + 1,
    wrongCount: current.wrongCount + 1,
    dueAt: scheduleWordMemoryDueAt(input.now, WORD_MEMORY_INTERVAL_DAYS.learning),
    lastPracticedAt: input.now,
    ...(trimmedDraft ? { lastWrongDraft: trimmedDraft } : {}),
    manualMastered: false,
    updatedAt: input.now,
  };
  return {
    previousStage,
    nextStage,
    leveledUp: false,
    regressed: STAGE_RANK[nextStage] < STAGE_RANK[previousStage],
    snapshot,
  };
}

export function applyManualWordMarkToMemory(
  current: WordMemorySnapshot,
  action: 'known' | 'review' | 'mastered',
  now: string,
): WordMemorySnapshot {
  if (action === 'mastered') {
    return {
      ...current,
      stage: 'mastered',
      isWeak: false,
      consecutiveCorrect: Math.max(3, current.consecutiveCorrect),
      dueAt: scheduleWordMemoryDueAt(now, WORD_MEMORY_INTERVAL_DAYS.mastered),
      manualMastered: true,
      updatedAt: now,
    };
  }

  if (action === 'known') {
    const nextStage = maxStage(current.stage, 'familiar');
    const interval = WORD_MEMORY_INTERVAL_DAYS[nextStage === 'new' ? 'familiar' : nextStage];
    return {
      ...current,
      stage: nextStage,
      isWeak: false,
      dueAt: scheduleWordMemoryDueAt(now, interval),
      updatedAt: now,
    };
  }

  return {
    ...current,
    stage: current.stage === 'mastered' ? 'familiar' : 'learning',
    isWeak: true,
    consecutiveCorrect: 0,
    dueAt: now,
    manualMastered: false,
    updatedAt: now,
  };
}

export function toWordProgressRecord(snapshot: WordMemorySnapshot, existing?: WordProgress | null): WordProgress {
  const status: WordProgress['status'] =
    snapshot.stage === 'mastered'
      ? 'mastered'
      : snapshot.stage === 'stable' || snapshot.stage === 'familiar'
        ? 'known'
        : snapshot.stage === 'learning'
          ? snapshot.isWeak
            ? 'review'
            : 'seen'
          : 'new';

  const totalCorrect = snapshot.firstTryCorrectCount + snapshot.retryCorrectCount;
  const seenCount = Math.max(existing?.seenCount ?? 0, snapshot.attempts, snapshot.stage === 'new' ? 0 : 1);
  const correctCount = Math.max(existing?.correctCount ?? 0, totalCorrect, status === 'known' || status === 'mastered' ? 1 : 0);
  const lastSeenAt = snapshot.lastPracticedAt ?? existing?.lastSeenAt ?? snapshot.updatedAt;
  const updatedAt = snapshot.updatedAt ?? new Date().toISOString();

  return {
    id: snapshot.wordId,
    wordId: snapshot.wordId,
    status,
    seenCount,
    correctCount,
    ...(lastSeenAt ? { lastSeenAt } : {}),
    updatedAt,
    memoryStage: snapshot.stage,
    isWeak: snapshot.isWeak,
    consecutiveCorrect: snapshot.consecutiveCorrect,
    attempts: snapshot.attempts,
    firstTryCorrectCount: snapshot.firstTryCorrectCount,
    retryCorrectCount: snapshot.retryCorrectCount,
    wrongCount: snapshot.wrongCount,
    ...(snapshot.dueAt ? { dueAt: snapshot.dueAt } : {}),
    ...(snapshot.lastPracticedAt ? { lastPracticedAt: snapshot.lastPracticedAt } : {}),
    ...(snapshot.lastWrongDraft ? { lastWrongDraft: snapshot.lastWrongDraft } : {}),
    ...(snapshot.manualMastered ? { manualMastered: true } : {}),
  };
}

export function toSyncedWordMasteryProgress(
  snapshot: WordMemorySnapshot,
  existing: MasteryProgress | null | undefined,
  now: string,
): MasteryProgress | null {
  if (snapshot.stage === 'new') return null;

  const status: MasteryStatus =
    snapshot.stage === 'mastered'
      ? 'mastered'
      : snapshot.stage === 'stable'
        ? 'stable'
        : snapshot.isWeak && existing && (existing.status === 'stable' || existing.status === 'mastered')
          ? 'needs_reinforcement'
          : 'learning';

  const consecutiveCorrect =
    snapshot.stage === 'mastered'
      ? Math.max(3, snapshot.consecutiveCorrect)
      : snapshot.stage === 'stable'
        ? Math.max(2, snapshot.consecutiveCorrect)
        : snapshot.stage === 'familiar'
          ? Math.max(1, snapshot.consecutiveCorrect)
          : 0;

  return {
    id: existing?.id ?? `mastery-word-${snapshot.wordId}`,
    contentType: 'word',
    contentId: snapshot.wordId,
    sourceDayId: existing?.sourceDayId ?? snapshot.sourceDayId,
    status,
    consecutiveCorrect,
    dueAt: snapshot.dueAt ?? scheduleWordMemoryDueAt(now, 1),
    lastAnsweredAt: snapshot.lastPracticedAt ?? existing?.lastAnsweredAt ?? now,
    updatedAt: snapshot.updatedAt ?? now,
  };
}

export function summarizeWordMemoryLedger(
  words: Word[],
  ledger: Map<string, WordMemorySnapshot>,
  nowIso: string,
): WordMemorySummaryStats {
  let newCount = 0;
  let learningCount = 0;
  let familiarCount = 0;
  let stableCount = 0;
  let masteredCount = 0;
  let dueCount = 0;
  let weakCount = 0;
  let totalAttempts = 0;
  let totalFirstTryCorrect = 0;

  for (const word of words) {
    const entry = ledger.get(word.id);
    const stage = entry?.stage ?? 'new';
    if (stage === 'new') newCount += 1;
    else if (stage === 'learning') learningCount += 1;
    else if (stage === 'familiar') familiarCount += 1;
    else if (stage === 'stable') stableCount += 1;
    else if (stage === 'mastered') masteredCount += 1;

    if (entry) {
      if (isWordMemoryDue(entry, nowIso)) dueCount += 1;
      if (entry.isWeak && entry.stage !== 'mastered') weakCount += 1;
      totalAttempts += entry.attempts;
      totalFirstTryCorrect += entry.firstTryCorrectCount;
    }
  }

  return {
    totalWords: words.length,
    newCount,
    learningCount,
    familiarCount,
    stableCount,
    masteredCount,
    inProgressCount: learningCount + familiarCount + stableCount,
    dueCount,
    weakCount,
    totalAttempts,
    totalFirstTryCorrect,
    accuracyPercent: totalAttempts > 0 ? Math.round((totalFirstTryCorrect / totalAttempts) * 100) : null,
  };
}

export function selectSmartWordSession(input: {
  words: Word[];
  ledger: Map<string, WordMemorySnapshot>;
  now: string;
  mode?: SmartSessionMode;
  sessionSize?: number;
  backlogThreshold?: number;
  maxDueWithNew?: number;
}): SmartWordSessionPlan {
  const mode = input.mode ?? 'smart';
  const sessionSize = Math.max(1, input.sessionSize ?? DEFAULT_SMART_SESSION_SIZE);
  const backlogThreshold = input.backlogThreshold ?? DUE_BACKLOG_PAUSE_NEW_THRESHOLD;
  const maxDueWithNew = Math.min(sessionSize, input.maxDueWithNew ?? MAX_DUE_WORDS_WITH_NEW);

  const indexById = new Map(input.words.map((word, index) => [word.id, index]));
  const getEntry = (word: Word): WordMemorySnapshot =>
    input.ledger.get(word.id) ?? {
      wordId: word.id,
      stage: 'new',
      isWeak: false,
      consecutiveCorrect: 0,
      attempts: 0,
      firstTryCorrectCount: 0,
      retryCorrectCount: 0,
      wrongCount: 0,
      sourceDayId: 'words-practice',
    };

  const compareUrgency = (left: Word, right: Word): number => {
    const leftEntry = getEntry(left);
    const rightEntry = getEntry(right);
    if (leftEntry.isWeak !== rightEntry.isWeak) {
      return leftEntry.isWeak ? -1 : 1;
    }
    const stageDiff = STAGE_RANK[leftEntry.stage] - STAGE_RANK[rightEntry.stage];
    if (stageDiff !== 0) return stageDiff;
    const dueDiff = (leftEntry.dueAt ?? '').localeCompare(rightEntry.dueAt ?? '');
    if (dueDiff !== 0) return dueDiff;
    if (leftEntry.wrongCount !== rightEntry.wrongCount) {
      return rightEntry.wrongCount - leftEntry.wrongCount;
    }
    if (left.weekIntroduced !== right.weekIntroduced) {
      return left.weekIntroduced - right.weekIntroduced;
    }
    return (indexById.get(left.id) ?? 0) - (indexById.get(right.id) ?? 0);
  };

  const compareCurriculumOrder = (left: Word, right: Word): number => {
    if (left.weekIntroduced !== right.weekIntroduced) {
      return left.weekIntroduced - right.weekIntroduced;
    }
    return (indexById.get(left.id) ?? 0) - (indexById.get(right.id) ?? 0);
  };

  const dueWords = input.words.filter((word) => isWordMemoryDue(getEntry(word), input.now)).sort(compareUrgency);
  const weakWords = input.words
    .filter((word) => {
      const entry = getEntry(word);
      return entry.isWeak && entry.stage !== 'mastered';
    })
    .sort(compareUrgency);
  const newWords = input.words.filter((word) => getEntry(word).stage === 'new').sort(compareCurriculumOrder);

  if (mode === 'weak') {
    const sessionWords = weakWords.slice(0, sessionSize);
    return {
      mode,
      sessionWords,
      previewNewWords: [],
      dueIncludedCount: sessionWords.filter((word) => isWordMemoryDue(getEntry(word), input.now)).length,
      newIncludedCount: 0,
      weakIncludedCount: sessionWords.length,
      totalDueCount: dueWords.length,
      backlogPausedNew: false,
      isAheadPractice: false,
    };
  }

  if (mode === 'due') {
    const sessionWords = dueWords.slice(0, sessionSize);
    return {
      mode,
      sessionWords,
      previewNewWords: [],
      dueIncludedCount: sessionWords.length,
      newIncludedCount: 0,
      weakIncludedCount: sessionWords.filter((word) => getEntry(word).isWeak).length,
      totalDueCount: dueWords.length,
      backlogPausedNew: false,
      isAheadPractice: false,
    };
  }

  const backlogPausedNew = dueWords.length >= backlogThreshold && newWords.length > 0;
  const dueQuota = dueWords.length >= backlogThreshold || newWords.length === 0 ? sessionSize : maxDueWithNew;
  const pickedDue = dueWords.slice(0, dueQuota);
  const remainingSlots = Math.max(0, sessionSize - pickedDue.length);
  const pickedNew = dueWords.length >= backlogThreshold ? [] : newWords.slice(0, remainingSlots);

  let sessionWords = [...pickedDue, ...pickedNew];
  let isAheadPractice = false;

  // If due + new is still fewer than sessionSize and there are more due words (e.g., newWords ran out), top up from dueWords.
  if (sessionWords.length < sessionSize && dueWords.length > pickedDue.length) {
    const selectedIds = new Set(sessionWords.map((word) => word.id));
    for (const extraDue of dueWords) {
      if (sessionWords.length >= sessionSize) break;
      if (!selectedIds.has(extraDue.id)) {
        sessionWords.push(extraDue);
        selectedIds.add(extraDue.id);
      }
    }
  }

  // If all words have been introduced and zero words are currently due, fall back to ahead-of-schedule reinforcement.
  if (sessionWords.length === 0 && input.words.length > 0) {
    isAheadPractice = true;
    sessionWords = [...input.words].sort(compareUrgency).slice(0, sessionSize);
  }

  const previewNewWords = sessionWords.filter((word) => getEntry(word).stage === 'new');

  return {
    mode,
    sessionWords,
    previewNewWords,
    dueIncludedCount: sessionWords.filter((word) => isWordMemoryDue(getEntry(word), input.now)).length,
    newIncludedCount: previewNewWords.length,
    weakIncludedCount: sessionWords.filter((word) => getEntry(word).isWeak).length,
    totalDueCount: dueWords.length,
    backlogPausedNew,
    isAheadPractice,
  };
}
