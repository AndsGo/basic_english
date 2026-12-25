import type { CapabilityCheckAttempt } from '../domain/capabilityCheck';
import type { DictationSession } from '../domain/dictation';
import type { MasteryProgress, MasteryReviewSession } from '../domain/mastery';
import type { DayProgress } from '../domain/progress';
import type { ReviewItem } from '../domain/review';
import type { SkillAttempt, SkillDayProgress } from '../domain/skillTraining';
import type { SpeechLanguage, SpeechRate } from '../speech/speechService';
import type { ThemePreference } from '../theme';
import type {
  ExerciseAttempt,
  PictureDescription,
  ProgressDatabaseRecords,
  ProgressRepository,
  ReinforcementPracticeSession,
  SceneRemixAttempt,
  StepCompletion,
  StepProgress,
  StudyActivity,
  UserOutput,
  WordProgress,
} from './progressRepository';
import { loadStoryProgress, saveStoryProgress, type StoryProgress } from './storyProgress';
import { loadAllStoryDictationMemory, saveStoryDictationMemory } from '../domain/storyMemory';

export const LEARNING_SNAPSHOT_APP = 'basic-english' as const;
export const LEARNING_SNAPSHOT_VERSION = 1 as const;

export const PREFERENCE_STORAGE_KEYS = {
  showChineseHelp: 'basic-english-show-chinese-help',
  readingEnabled: 'basic-english-reading-enabled',
  speechRate: 'basic-english-reading-rate',
  speechLanguage: 'basic-english-reading-language',
  themePreference: 'basic-english-theme',
} as const;

const STORY_KEY_PATTERN = /^basic-english-story-(.+)-(progress|read)$/;
const DICTATION_KEY_PREFIX = 'basic-english-dictation-v1-';

export interface LearningPreferencesSnapshot {
  showChineseHelp?: boolean;
  readingEnabled?: boolean;
  speechRate?: SpeechRate;
  speechLanguage?: SpeechLanguage;
  themePreference?: ThemePreference;
}

export interface LearningSnapshotV1 {
  schemaVersion: typeof LEARNING_SNAPSHOT_VERSION;
  app: typeof LEARNING_SNAPSHOT_APP;
  exportedAt: string;
  database: ProgressDatabaseRecords;
  storyProgress: Record<string, StoryProgress>;
  dictationSessions: Record<string, DictationSession>;
  preferences: LearningPreferencesSnapshot;
}

export interface LearningMergeSummary {
  completedDayCount: number;
  storyReadCount: number;
  savedExpressionCount: number;
  activeReviewCount: number;
}

export class LearningBackupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LearningBackupError';
  }
}

export function createEmptyDatabaseRecords(): ProgressDatabaseRecords {
  return {
    dayProgress: [],
    stepProgress: [],
    stepCompletions: [],
    exerciseAttempts: [],
    sceneRemixAttempts: [],
    userOutputs: [],
    pictureDescriptions: [],
    wordProgress: [],
    reviewItems: [],
    studyActivities: [],
    masteryProgress: [],
    masteryReviewSessions: [],
    reinforcementPracticeSessions: [],
    skillDayProgress: [],
    skillAttempts: [],
    capabilityCheckAttempts: [],
  };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function hasNonEmptyString(record: Record<string, unknown>, field: string): boolean {
  return typeof record[field] === 'string' && (record[field] as string).trim().length > 0;
}

function compareIso(left: string | undefined, right: string | undefined): number {
  const leftMs = left ? Date.parse(left) : Number.NaN;
  const rightMs = right ? Date.parse(right) : Number.NaN;
  if (Number.isFinite(leftMs) && Number.isFinite(rightMs)) return leftMs - rightMs;
  if (Number.isFinite(leftMs)) return 1;
  if (Number.isFinite(rightMs)) return -1;
  return (left ?? '').localeCompare(right ?? '');
}

function mergeByKey<T>(
  localItems: T[],
  incomingItems: T[],
  getKey: (item: T) => string,
  mergePair: (localItem: T, incomingItem: T) => T,
): T[] {
  const map = new Map<string, T>();
  for (const item of localItems) {
    map.set(getKey(item), item);
  }
  for (const incoming of incomingItems) {
    const key = getKey(incoming);
    const existing = map.get(key);
    map.set(key, existing ? mergePair(existing, incoming) : incoming);
  }
  return Array.from(map.values());
}

function isCompletedDayRecord(day: DayProgress): boolean {
  return day.status === 'completed' || day.currentStep === 'done';
}

function hasMeaningfulDayProgress(day: DayProgress): boolean {
  return (
    isCompletedDayRecord(day) ||
    day.completedStepIds.length > 0 ||
    (day.currentStep !== 'mastery-review' && day.status !== 'not_started')
  );
}

function mergeDayProgressRecord(local: DayProgress, incoming: DayProgress): DayProgress {
  const completedStepIds = Array.from(new Set([...local.completedStepIds, ...incoming.completedStepIds]));
  const localCompleted = isCompletedDayRecord(local);
  const incomingCompleted = isCompletedDayRecord(incoming);

  let winner: DayProgress;
  if (localCompleted !== incomingCompleted) {
    winner = incomingCompleted ? incoming : local;
  } else {
    const localMeaningful = hasMeaningfulDayProgress(local);
    const incomingMeaningful = hasMeaningfulDayProgress(incoming);
    if (localMeaningful !== incomingMeaningful) {
      winner = incomingMeaningful ? incoming : local;
    } else {
      winner = compareIso(incoming.updatedAt, local.updatedAt) >= 0 ? incoming : local;
    }
  }

  const startedAt =
    compareIso(local.startedAt, incoming.startedAt) <= 0
      ? local.startedAt || incoming.startedAt
      : incoming.startedAt || local.startedAt;
  const updatedAt =
    compareIso(incoming.updatedAt, local.updatedAt) >= 0 ? incoming.updatedAt : local.updatedAt;
  const completedAt =
    winner.completedAt ??
    (compareIso(incoming.completedAt, local.completedAt) >= 0 ? incoming.completedAt : local.completedAt);

  return {
    ...winner,
    completedStepIds,
    ...(startedAt ? { startedAt } : {}),
    ...(completedAt ? { completedAt } : {}),
    updatedAt,
  };
}

function hasOutputContent(output: UserOutput): boolean {
  if (output.text?.trim()) return true;
  if (output.scene?.sceneText?.trim() || output.scene?.dialogue?.trim()) return true;
  return Boolean(output.scene?.sentences?.some((sentence) => sentence.trim().length > 0));
}

function mergeUserOutputRecord(local: UserOutput, incoming: UserOutput): UserOutput {
  const localHasContent = hasOutputContent(local);
  const incomingHasContent = hasOutputContent(incoming);
  if (localHasContent !== incomingHasContent) {
    return incomingHasContent ? incoming : local;
  }
  return compareIso(incoming.updatedAt, local.updatedAt) >= 0 ? incoming : local;
}

function mergePictureDescriptionRecord(local: PictureDescription, incoming: PictureDescription): PictureDescription {
  const localHasText = Boolean(local.text?.trim());
  const incomingHasText = Boolean(incoming.text?.trim());
  if (localHasText !== incomingHasText) {
    return incomingHasText ? incoming : local;
  }
  const localChecked = Boolean(local.checkedAt);
  const incomingChecked = Boolean(incoming.checkedAt);
  if (localChecked !== incomingChecked) {
    return incomingChecked ? incoming : local;
  }
  return compareIso(incoming.updatedAt, local.updatedAt) >= 0 ? incoming : local;
}

function mergeWordProgressRecord(local: WordProgress, incoming: WordProgress): WordProgress {
  const winner = compareIso(incoming.updatedAt, local.updatedAt) >= 0 ? incoming : local;
  const lastSeenAt =
    compareIso(incoming.lastSeenAt, local.lastSeenAt) >= 0
      ? incoming.lastSeenAt ?? local.lastSeenAt
      : local.lastSeenAt ?? incoming.lastSeenAt;
  const lastPracticedAt =
    compareIso(incoming.lastPracticedAt, local.lastPracticedAt) >= 0
      ? incoming.lastPracticedAt ?? local.lastPracticedAt
      : local.lastPracticedAt ?? incoming.lastPracticedAt;
  const attempts = Math.max(local.attempts ?? 0, incoming.attempts ?? 0);
  const firstTryCorrectCount = Math.max(local.firstTryCorrectCount ?? 0, incoming.firstTryCorrectCount ?? 0);
  const retryCorrectCount = Math.max(local.retryCorrectCount ?? 0, incoming.retryCorrectCount ?? 0);
  const wrongCount = Math.max(local.wrongCount ?? 0, incoming.wrongCount ?? 0);

  return {
    ...winner,
    seenCount: Math.max(local.seenCount ?? 0, incoming.seenCount ?? 0),
    correctCount: Math.max(local.correctCount ?? 0, incoming.correctCount ?? 0),
    ...(attempts > 0 ? { attempts } : {}),
    ...(firstTryCorrectCount > 0 ? { firstTryCorrectCount } : {}),
    ...(retryCorrectCount > 0 ? { retryCorrectCount } : {}),
    ...(wrongCount > 0 ? { wrongCount } : {}),
    ...(lastSeenAt ? { lastSeenAt } : {}),
    ...(lastPracticedAt ? { lastPracticedAt } : {}),
  };
}

function isAnsweredMastery(record: MasteryProgress): boolean {
  return Boolean(record.lastAnsweredAt) || record.status !== 'pending_validation';
}

function mergeMasteryProgressRecord(local: MasteryProgress, incoming: MasteryProgress): MasteryProgress {
  const localAnswered = isAnsweredMastery(local);
  const incomingAnswered = isAnsweredMastery(incoming);
  if (localAnswered !== incomingAnswered) {
    return incomingAnswered ? incoming : local;
  }
  const localStamp = local.lastAnsweredAt ?? local.updatedAt;
  const incomingStamp = incoming.lastAnsweredAt ?? incoming.updatedAt;
  return compareIso(incomingStamp, localStamp) >= 0 ? incoming : local;
}

function mergeMasterySessionRecord(
  local: MasteryReviewSession,
  incoming: MasteryReviewSession,
): MasteryReviewSession {
  const completedProgressIds = Array.from(
    new Set([...(local.completedProgressIds ?? []), ...(incoming.completedProgressIds ?? [])]),
  );
  const incorrectSet = new Set([
    ...(local.incorrectProgressIds ?? []),
    ...(incoming.incorrectProgressIds ?? []),
  ]);
  const winner = compareIso(incoming.updatedAt, local.updatedAt) >= 0 ? incoming : local;
  return {
    ...winner,
    completedProgressIds,
    ...(incorrectSet.size > 0 ? { incorrectProgressIds: Array.from(incorrectSet) } : {}),
  };
}

function mergeStudyActivityRecord(local: StudyActivity, incoming: StudyActivity): StudyActivity {
  return {
    ...local,
    ...incoming,
    id: incoming.id || local.id,
    localDate: incoming.localDate || local.localDate,
    completedDayIds: Array.from(new Set([...(local.completedDayIds ?? []), ...(incoming.completedDayIds ?? [])])),
  };
}

function mergeStoryProgressEntry(local: StoryProgress, incoming: StoryProgress): StoryProgress {
  const incomingIsNewer = compareIso(incoming.lastOpenedAt, local.lastOpenedAt) >= 0;
  const newer = incomingIsNewer ? incoming : local;
  const older = incomingIsNewer ? local : incoming;
  const sentence = newer.sentence?.trim() ? newer.sentence.trim() : older.sentence?.trim() ?? '';
  const answer = newer.answer ?? older.answer;
  const pageIndex = newer.pageIndex ?? older.pageIndex;
  const lastOpenedAt = newer.lastOpenedAt ?? older.lastOpenedAt;

  let dictation = local.dictation ?? incoming.dictation;
  if (local.dictation && incoming.dictation) {
    const incomingDictationNewer =
      compareIso(incoming.dictation.lastPracticedAt, local.dictation.lastPracticedAt) >= 0;
    const winnerDict = incomingDictationNewer ? incoming.dictation : local.dictation;
    dictation = {
      ...winnerDict,
      attempts: Math.max(local.dictation.attempts, incoming.dictation.attempts),
      bestAccuracy: Math.max(local.dictation.bestAccuracy, incoming.dictation.bestAccuracy),
      stage:
        local.dictation.stage === 'mastered' || incoming.dictation.stage === 'mastered'
          ? 'mastered'
          : 'practiced',
    };
  }

  return {
    read: Boolean(local.read || incoming.read),
    ...(answer ? { answer } : {}),
    sentence,
    ...(pageIndex !== undefined ? { pageIndex } : {}),
    ...(lastOpenedAt ? { lastOpenedAt } : {}),
    ...(dictation ? { dictation } : {}),
  };
}

function mergeDictationSessionEntry(local: DictationSession, incoming: DictationSession): DictationSession {
  const cmp = compareIso(incoming.updatedAt, local.updatedAt);
  if (cmp !== 0) return cmp > 0 ? incoming : local;
  if (Boolean(incoming.completedAt) !== Boolean(local.completedAt)) {
    return incoming.completedAt ? incoming : local;
  }
  return incoming.currentIndex >= local.currentIndex ? incoming : local;
}

export function buildMergeSummary(snapshot: LearningSnapshotV1): LearningMergeSummary {
  const completedDayCount = new Set(
    snapshot.database.dayProgress.filter(isCompletedDayRecord).map((day) => day.dayId),
  ).size;
  const storyReadCount = Object.values(snapshot.storyProgress).filter((progress) => progress.read).length;
  const storySentenceCount = Object.values(snapshot.storyProgress).filter((progress) =>
    Boolean(progress.sentence?.trim()),
  ).length;
  const checkedPictureCount = snapshot.database.pictureDescriptions.filter(
    (item) => Boolean(item.checkedAt && item.text?.trim()),
  ).length;
  const lessonOutputCount = snapshot.database.userOutputs.filter(hasOutputContent).length;
  const activeReviewCount = snapshot.database.reviewItems.filter((item) => item.status === 'active').length;

  return {
    completedDayCount,
    storyReadCount,
    savedExpressionCount: storySentenceCount + checkedPictureCount + lessonOutputCount,
    activeReviewCount,
  };
}

export function mergeLearningSnapshots(
  local: LearningSnapshotV1,
  incoming: LearningSnapshotV1,
  nowIso = new Date().toISOString(),
): { snapshot: LearningSnapshotV1; summary: LearningMergeSummary } {
  const database: ProgressDatabaseRecords = {
    dayProgress: mergeByKey(
      local.database.dayProgress,
      incoming.database.dayProgress,
      (item) => item.id,
      mergeDayProgressRecord,
    ),
    stepProgress: mergeByKey<StepProgress>(
      local.database.stepProgress,
      incoming.database.stepProgress,
      (item) => item.id,
      (a, b) => {
        if (a.status === 'completed' && b.status !== 'completed') return a;
        if (b.status === 'completed' && a.status !== 'completed') return b;
        return compareIso(b.updatedAt, a.updatedAt) >= 0 ? b : a;
      },
    ),
    stepCompletions: mergeByKey<StepCompletion>(
      local.database.stepCompletions,
      incoming.database.stepCompletions,
      (item) => item.id,
      (a, b) => {
        if (a.isComplete !== b.isComplete) return b.isComplete ? b : a;
        return compareIso(b.completedAt, a.completedAt) >= 0 ? b : a;
      },
    ),
    exerciseAttempts: mergeByKey<ExerciseAttempt>(
      local.database.exerciseAttempts,
      incoming.database.exerciseAttempts,
      (item) => item.id,
      (a, b) => (compareIso(b.createdAt, a.createdAt) >= 0 ? b : a),
    ),
    sceneRemixAttempts: mergeByKey<SceneRemixAttempt>(
      local.database.sceneRemixAttempts,
      incoming.database.sceneRemixAttempts,
      (item) => item.id,
      (a, b) => (compareIso(b.createdAt, a.createdAt) >= 0 ? b : a),
    ),
    userOutputs: mergeByKey(
      local.database.userOutputs,
      incoming.database.userOutputs,
      (item) => item.dayId,
      mergeUserOutputRecord,
    ),
    pictureDescriptions: mergeByKey(
      local.database.pictureDescriptions,
      incoming.database.pictureDescriptions,
      (item) => item.dayId,
      mergePictureDescriptionRecord,
    ),
    wordProgress: mergeByKey(
      local.database.wordProgress,
      incoming.database.wordProgress,
      (item) => item.id,
      mergeWordProgressRecord,
    ),
    reviewItems: mergeByKey<ReviewItem>(
      local.database.reviewItems,
      incoming.database.reviewItems,
      (item) => item.id,
      (a, b) => (compareIso(b.updatedAt, a.updatedAt) >= 0 ? b : a),
    ),
    studyActivities: mergeByKey(
      local.database.studyActivities,
      incoming.database.studyActivities,
      (item) => item.id,
      mergeStudyActivityRecord,
    ),
    masteryProgress: mergeByKey(
      local.database.masteryProgress,
      incoming.database.masteryProgress,
      (item) => item.id,
      mergeMasteryProgressRecord,
    ),
    masteryReviewSessions: mergeByKey(
      local.database.masteryReviewSessions,
      incoming.database.masteryReviewSessions,
      (item) => item.localDate,
      mergeMasterySessionRecord,
    ),
    reinforcementPracticeSessions: mergeByKey<ReinforcementPracticeSession>(
      local.database.reinforcementPracticeSessions,
      incoming.database.reinforcementPracticeSessions,
      (item) => item.id || `reinforcement-${item.localDate}-${item.insightId}`,
      (a, b) => (compareIso(b.updatedAt, a.updatedAt) >= 0 ? b : a),
    ),
    skillDayProgress: mergeByKey<SkillDayProgress>(
      local.database.skillDayProgress,
      incoming.database.skillDayProgress,
      (item) => item.dayId,
      (a, b) => (compareIso(b.updatedAt, a.updatedAt) >= 0 ? b : a),
    ),
    skillAttempts: mergeByKey<SkillAttempt>(
      local.database.skillAttempts,
      incoming.database.skillAttempts,
      (item) => item.id,
      (a, b) => (compareIso(b.createdAt, a.createdAt) >= 0 ? b : a),
    ),
    capabilityCheckAttempts: mergeByKey<CapabilityCheckAttempt>(
      local.database.capabilityCheckAttempts,
      incoming.database.capabilityCheckAttempts,
      (item) => item.id,
      (a, b) => (compareIso(b.createdAt, a.createdAt) >= 0 ? b : a),
    ),
  };

  const storyProgress: Record<string, StoryProgress> = { ...local.storyProgress };
  for (const [storyId, incomingStory] of Object.entries(incoming.storyProgress)) {
    const existing = storyProgress[storyId];
    storyProgress[storyId] = existing ? mergeStoryProgressEntry(existing, incomingStory) : incomingStory;
  }

  const dictationSessions: Record<string, DictationSession> = { ...local.dictationSessions };
  for (const [storageKey, incomingSession] of Object.entries(incoming.dictationSessions)) {
    const existing = dictationSessions[storageKey];
    dictationSessions[storageKey] = existing
      ? mergeDictationSessionEntry(existing, incomingSession)
      : incomingSession;
  }

  const preferences: LearningPreferencesSnapshot = {
    ...local.preferences,
    ...incoming.preferences,
  };

  const snapshot: LearningSnapshotV1 = {
    schemaVersion: LEARNING_SNAPSHOT_VERSION,
    app: LEARNING_SNAPSHOT_APP,
    exportedAt: nowIso,
    database,
    storyProgress,
    dictationSessions,
    preferences,
  };

  return {
    snapshot,
    summary: buildMergeSummary(snapshot),
  };
}

function readLocalStorageStoryProgress(storage: Storage | undefined): Record<string, StoryProgress> {
  if (!storage) return {};
  const storyIds = new Set<string>();
  try {
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (!key) continue;
      const match = STORY_KEY_PATTERN.exec(key);
      if (match?.[1]) storyIds.add(match[1]);
    }
  } catch {
    return {};
  }

  const dictationById = loadAllStoryDictationMemory(storage);
  for (const storyId of Object.keys(dictationById)) {
    storyIds.add(storyId);
  }

  const records: Record<string, StoryProgress> = {};
  for (const storyId of storyIds) {
    const base = loadStoryProgress(storyId);
    const dictation = dictationById[storyId] ?? base.dictation;
    records[storyId] = dictation ? { ...base, dictation } : base;
  }
  return records;
}

function readLocalStorageDictationSessions(storage: Storage | undefined): Record<string, DictationSession> {
  if (!storage) return {};
  const records: Record<string, DictationSession> = {};
  try {
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (!key || !key.startsWith(DICTATION_KEY_PREFIX)) continue;
      const raw = storage.getItem(key);
      if (!raw) continue;
      try {
        const parsed: unknown = JSON.parse(raw);
        if (
          isPlainObject(parsed) &&
          parsed.schemaVersion === 1 &&
          hasNonEmptyString(parsed, 'sessionId') &&
          hasNonEmptyString(parsed, 'updatedAt')
        ) {
          records[key] = parsed as unknown as DictationSession;
        }
      } catch {
        // Ignore malformed localStorage entries.
      }
    }
  } catch {
    return {};
  }
  return records;
}

function readLocalStoragePreferences(storage: Storage | undefined): LearningPreferencesSnapshot {
  if (!storage) return {};
  const preferences: LearningPreferencesSnapshot = {};
  try {
    const chinese = storage.getItem(PREFERENCE_STORAGE_KEYS.showChineseHelp);
    if (chinese === 'true' || chinese === 'false') {
      preferences.showChineseHelp = chinese === 'true';
    }
    const reading = storage.getItem(PREFERENCE_STORAGE_KEYS.readingEnabled);
    if (reading === 'true' || reading === 'false') {
      preferences.readingEnabled = reading === 'true';
    }
    const rate = storage.getItem(PREFERENCE_STORAGE_KEYS.speechRate);
    if (rate === 'normal' || rate === 'slow') {
      preferences.speechRate = rate;
    }
    const language = storage.getItem(PREFERENCE_STORAGE_KEYS.speechLanguage);
    if (language === 'en-US' || language === 'en-GB' || language === 'en-CA' || language === 'en-AU') {
      preferences.speechLanguage = language === 'en-GB' || language === 'en-AU' ? 'en-GB' : 'en-US';
    }
    const theme = storage.getItem(PREFERENCE_STORAGE_KEYS.themePreference);
    if (theme === 'system' || theme === 'light' || theme === 'dark') {
      preferences.themePreference = theme;
    }
  } catch {
    return {};
  }
  return preferences;
}

function writeLocalStoragePreferences(
  storage: Storage | undefined,
  preferences: LearningPreferencesSnapshot,
): void {
  if (!storage) return;
  try {
    if (preferences.showChineseHelp !== undefined) {
      storage.setItem(PREFERENCE_STORAGE_KEYS.showChineseHelp, String(preferences.showChineseHelp));
    }
    if (preferences.readingEnabled !== undefined) {
      storage.setItem(PREFERENCE_STORAGE_KEYS.readingEnabled, String(preferences.readingEnabled));
    }
    if (preferences.speechRate !== undefined) {
      storage.setItem(PREFERENCE_STORAGE_KEYS.speechRate, preferences.speechRate);
    }
    if (preferences.speechLanguage !== undefined) {
      storage.setItem(PREFERENCE_STORAGE_KEYS.speechLanguage, preferences.speechLanguage);
    }
    if (preferences.themePreference !== undefined) {
      storage.setItem(PREFERENCE_STORAGE_KEYS.themePreference, preferences.themePreference);
    }
  } catch {
    // Keep merged IndexedDB state even if localStorage is restricted.
  }
}

async function exportFallbackDatabaseRecords(repository: ProgressRepository): Promise<ProgressDatabaseRecords> {
  const empty = createEmptyDatabaseRecords();
  const [
    dayProgress,
    sceneRemixAttempts,
    userOutputs,
    pictureDescriptions,
    wordProgress,
    reviewItems,
    studyActivities,
    masteryProgress,
    reinforcementPracticeSessions,
    capabilityCheckAttempts,
  ] = await Promise.all([
    repository.listDayProgress(),
    repository.listSceneRemixAttempts(),
    repository.listUserOutputs(),
    repository.listPictureDescriptions(),
    repository.listWordProgress ? repository.listWordProgress() : repository.listReviewWords(),
    repository.listReviewItems(),
    repository.listStudyActivities(),
    repository.listMasteryProgress(),
    repository.listReinforcementPracticeSessions(),
    repository.listCapabilityCheckAttempts?.() ?? Promise.resolve([]),
  ]);

  return {
    ...empty,
    dayProgress: dayProgress ?? [],
    sceneRemixAttempts: sceneRemixAttempts ?? [],
    userOutputs: userOutputs ?? [],
    pictureDescriptions: pictureDescriptions ?? [],
    wordProgress: wordProgress ?? [],
    reviewItems: reviewItems ?? [],
    studyActivities: studyActivities ?? [],
    masteryProgress: masteryProgress ?? [],
    reinforcementPracticeSessions: reinforcementPracticeSessions ?? [],
    capabilityCheckAttempts: capabilityCheckAttempts ?? [],
  };
}

async function putFallbackDatabaseRecords(
  repository: ProgressRepository,
  records: ProgressDatabaseRecords,
): Promise<void> {
  await Promise.all([
    ...records.dayProgress.map((item) => repository.saveDayProgress(item)),
    ...records.stepProgress.map((item) => repository.saveStepProgress(item)),
    ...records.stepCompletions.map((item) => repository.saveStepCompletion(item)),
    ...records.exerciseAttempts.map((item) => repository.saveExerciseAttempt(item)),
    ...records.sceneRemixAttempts.map((item) => repository.saveSceneRemixAttempt(item)),
    ...records.userOutputs.map((item) => repository.saveUserOutput(item)),
    ...records.pictureDescriptions.map((item) => repository.savePictureDescription(item)),
    ...records.wordProgress.map((item) => repository.saveWordProgress(item)),
    ...records.reviewItems.map((item) => repository.saveReviewItem(item)),
    ...records.studyActivities.map((item) => repository.saveStudyActivity(item)),
    ...records.masteryProgress.map((item) => repository.saveMasteryProgress(item)),
    ...records.masteryReviewSessions.map((item) => repository.saveMasteryReviewSession(item)),
    ...records.reinforcementPracticeSessions.map((item) => repository.saveReinforcementPracticeSession(item)),
    ...(repository.saveSkillDayProgress
      ? records.skillDayProgress.map((item) => repository.saveSkillDayProgress!(item))
      : []),
    ...(repository.saveSkillAttempt
      ? records.skillAttempts.map((item) => repository.saveSkillAttempt!(item))
      : []),
    ...(repository.saveCapabilityCheckAttempt
      ? records.capabilityCheckAttempts.map((item) => repository.saveCapabilityCheckAttempt!(item))
      : []),
  ]);
}

function validateRecordArray<T>(
  raw: unknown,
  collectionName: string,
  requiredStringKey: string,
): T[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) {
    throw new LearningBackupError(`Invalid backup format: "${collectionName}" must be a list.`);
  }
  for (const item of raw) {
    if (!isPlainObject(item) || !hasNonEmptyString(item, requiredStringKey)) {
      throw new LearningBackupError(
        `Invalid backup format: an entry in "${collectionName}" is missing "${requiredStringKey}".`,
      );
    }
  }
  return raw as T[];
}

export function parseLearningBackup(rawInput: string | unknown): LearningSnapshotV1 {
  let parsed: unknown = rawInput;
  if (typeof rawInput === 'string') {
    try {
      parsed = JSON.parse(rawInput);
    } catch {
      throw new LearningBackupError('Please choose a valid Basic English backup (.json) file.');
    }
  }

  if (!isPlainObject(parsed)) {
    throw new LearningBackupError('Please choose a valid Basic English backup (.json) file.');
  }

  if (parsed.app !== LEARNING_SNAPSHOT_APP) {
    throw new LearningBackupError('This file is not a Basic English learning backup.');
  }

  if (typeof parsed.schemaVersion !== 'number' || !Number.isInteger(parsed.schemaVersion)) {
    throw new LearningBackupError('Invalid backup format: missing schema version.');
  }

  if (parsed.schemaVersion > LEARNING_SNAPSHOT_VERSION) {
    throw new LearningBackupError(
      'This backup was created by a newer version of Basic English. Refresh the app and try again.',
    );
  }

  if (parsed.schemaVersion !== LEARNING_SNAPSHOT_VERSION) {
    throw new LearningBackupError('Unsupported backup schema version.');
  }

  const rawDb = parsed.database;
  if (!isPlainObject(rawDb)) {
    throw new LearningBackupError('Invalid backup format: missing learning database records.');
  }

  const database: ProgressDatabaseRecords = {
    dayProgress: validateRecordArray(rawDb.dayProgress, 'dayProgress', 'id'),
    stepProgress: validateRecordArray(rawDb.stepProgress, 'stepProgress', 'id'),
    stepCompletions: validateRecordArray(rawDb.stepCompletions, 'stepCompletions', 'id'),
    exerciseAttempts: validateRecordArray(rawDb.exerciseAttempts, 'exerciseAttempts', 'id'),
    sceneRemixAttempts: validateRecordArray(rawDb.sceneRemixAttempts, 'sceneRemixAttempts', 'id'),
    userOutputs: validateRecordArray(rawDb.userOutputs, 'userOutputs', 'dayId'),
    pictureDescriptions: validateRecordArray(rawDb.pictureDescriptions, 'pictureDescriptions', 'dayId'),
    wordProgress: validateRecordArray(rawDb.wordProgress, 'wordProgress', 'id'),
    reviewItems: validateRecordArray(rawDb.reviewItems, 'reviewItems', 'id'),
    studyActivities: validateRecordArray(rawDb.studyActivities, 'studyActivities', 'id'),
    masteryProgress: validateRecordArray(rawDb.masteryProgress, 'masteryProgress', 'id'),
    masteryReviewSessions: validateRecordArray(rawDb.masteryReviewSessions, 'masteryReviewSessions', 'localDate'),
    reinforcementPracticeSessions: validateRecordArray(
      rawDb.reinforcementPracticeSessions,
      'reinforcementPracticeSessions',
      'localDate',
    ),
    skillDayProgress: validateRecordArray(rawDb.skillDayProgress, 'skillDayProgress', 'dayId'),
    skillAttempts: validateRecordArray(rawDb.skillAttempts, 'skillAttempts', 'id'),
    capabilityCheckAttempts: validateRecordArray(rawDb.capabilityCheckAttempts, 'capabilityCheckAttempts', 'id'),
  };

  const storyProgress: Record<string, StoryProgress> = {};
  if (parsed.storyProgress !== undefined) {
    if (!isPlainObject(parsed.storyProgress)) {
      throw new LearningBackupError('Invalid backup format: "storyProgress" must be an object.');
    }
    for (const [storyId, value] of Object.entries(parsed.storyProgress)) {
      if (!storyId.trim() || !isPlainObject(value)) continue;
      storyProgress[storyId] = {
        read: value.read === true,
        ...(isPlainObject(value.answer) &&
        typeof value.answer.question === 'string' &&
        typeof value.answer.text === 'string' &&
        typeof value.answer.correct === 'boolean'
          ? {
              answer: {
                question: value.answer.question,
                text: value.answer.text,
                correct: value.answer.correct,
              },
            }
          : {}),
        sentence: typeof value.sentence === 'string' ? value.sentence : '',
        ...(typeof value.pageIndex === 'number' && Number.isInteger(value.pageIndex) && value.pageIndex >= 0
          ? { pageIndex: value.pageIndex }
          : {}),
        ...(typeof value.lastOpenedAt === 'string' ? { lastOpenedAt: value.lastOpenedAt } : {}),
        ...(isPlainObject(value.dictation) &&
        typeof value.dictation.attempts === 'number' &&
        typeof value.dictation.firstCorrectPages === 'number' &&
        typeof value.dictation.totalPages === 'number' &&
        typeof value.dictation.lastAccuracy === 'number' &&
        typeof value.dictation.bestAccuracy === 'number' &&
        (value.dictation.stage === 'practiced' || value.dictation.stage === 'mastered') &&
        typeof value.dictation.lastPracticedAt === 'string'
          ? {
              dictation: {
                attempts: value.dictation.attempts,
                firstCorrectPages: value.dictation.firstCorrectPages,
                totalPages: value.dictation.totalPages,
                lastAccuracy: value.dictation.lastAccuracy,
                bestAccuracy: value.dictation.bestAccuracy,
                stage: value.dictation.stage,
                ...(typeof value.dictation.dueAt === 'string' ? { dueAt: value.dictation.dueAt } : {}),
                lastPracticedAt: value.dictation.lastPracticedAt,
              },
            }
          : {}),
      };
    }
  }

  const dictationSessions: Record<string, DictationSession> = {};
  if (parsed.dictationSessions !== undefined) {
    if (!isPlainObject(parsed.dictationSessions)) {
      throw new LearningBackupError('Invalid backup format: "dictationSessions" must be an object.');
    }
    for (const [key, value] of Object.entries(parsed.dictationSessions)) {
      if (!key.startsWith(DICTATION_KEY_PREFIX) || !isPlainObject(value)) continue;
      if (value.schemaVersion === 1 && hasNonEmptyString(value, 'sessionId') && hasNonEmptyString(value, 'updatedAt')) {
        dictationSessions[key] = value as unknown as DictationSession;
      }
    }
  }

  const preferences: LearningPreferencesSnapshot = {};
  if (isPlainObject(parsed.preferences)) {
    const rawPrefs = parsed.preferences;
    if (typeof rawPrefs.showChineseHelp === 'boolean') preferences.showChineseHelp = rawPrefs.showChineseHelp;
    if (typeof rawPrefs.readingEnabled === 'boolean') preferences.readingEnabled = rawPrefs.readingEnabled;
    if (rawPrefs.speechRate === 'normal' || rawPrefs.speechRate === 'slow') {
      preferences.speechRate = rawPrefs.speechRate;
    }
    if (
      rawPrefs.speechLanguage === 'en-US' ||
      rawPrefs.speechLanguage === 'en-GB' ||
      rawPrefs.speechLanguage === 'en-CA' ||
      rawPrefs.speechLanguage === 'en-AU'
    ) {
      preferences.speechLanguage =
        rawPrefs.speechLanguage === 'en-GB' || rawPrefs.speechLanguage === 'en-AU' ? 'en-GB' : 'en-US';
    }
    if (
      rawPrefs.themePreference === 'system' ||
      rawPrefs.themePreference === 'light' ||
      rawPrefs.themePreference === 'dark'
    ) {
      preferences.themePreference = rawPrefs.themePreference;
    }
  }

  return {
    schemaVersion: LEARNING_SNAPSHOT_VERSION,
    app: LEARNING_SNAPSHOT_APP,
    exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : new Date().toISOString(),
    database,
    storyProgress,
    dictationSessions,
    preferences,
  };
}

export async function exportLearningBackup(
  repository: ProgressRepository,
  nowIso = new Date().toISOString(),
): Promise<LearningSnapshotV1> {
  const storage = typeof window !== 'undefined' ? window.localStorage : undefined;
  const database = repository.exportDatabaseRecords
    ? await repository.exportDatabaseRecords()
    : await exportFallbackDatabaseRecords(repository);

  return {
    schemaVersion: LEARNING_SNAPSHOT_VERSION,
    app: LEARNING_SNAPSHOT_APP,
    exportedAt: nowIso,
    database,
    storyProgress: readLocalStorageStoryProgress(storage),
    dictationSessions: readLocalStorageDictationSessions(storage),
    preferences: readLocalStoragePreferences(storage),
  };
}

export function serializeLearningBackup(snapshot: LearningSnapshotV1): string {
  return JSON.stringify(snapshot, null, 2);
}

export async function importLearningBackup(
  repository: ProgressRepository,
  rawOrSnapshot: string | unknown,
  nowIso = new Date().toISOString(),
): Promise<{ snapshot: LearningSnapshotV1; summary: LearningMergeSummary }> {
  const incoming = parseLearningBackup(rawOrSnapshot);
  const local = await exportLearningBackup(repository, nowIso);
  const merged = mergeLearningSnapshots(local, incoming, nowIso);

  if (repository.putDatabaseRecords) {
    await repository.putDatabaseRecords(merged.snapshot.database);
  } else {
    await putFallbackDatabaseRecords(repository, merged.snapshot.database);
  }

  const storage = typeof window !== 'undefined' ? window.localStorage : undefined;
  for (const [storyId, progress] of Object.entries(merged.snapshot.storyProgress)) {
    const { dictation, ...readingProgress } = progress;
    if (dictation) {
      saveStoryDictationMemory(storyId, dictation, storage);
    }
    const hasReadingState =
      readingProgress.read ||
      Boolean(readingProgress.answer) ||
      Boolean(readingProgress.sentence?.trim()) ||
      readingProgress.pageIndex !== undefined ||
      Boolean(readingProgress.lastOpenedAt);
    if (hasReadingState) {
      saveStoryProgress(storyId, readingProgress);
    }
  }
  if (storage) {
    try {
      for (const [key, session] of Object.entries(merged.snapshot.dictationSessions)) {
        storage.setItem(key, JSON.stringify(session));
      }
    } catch {
      // Ignore localStorage quota failure after IndexedDB write succeeds.
    }
  }
  writeLocalStoragePreferences(storage, merged.snapshot.preferences);

  return merged;
}
