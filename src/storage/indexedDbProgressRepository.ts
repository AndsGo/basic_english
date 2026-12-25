import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { MasteryContentType, MasteryProgress, MasteryReviewSession } from '../domain/mastery';
import type { DayProgress } from '../domain/progress';
import type { ReviewItem } from '../domain/review';
import { normalizeSceneOutput } from '../domain/sceneOutput';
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
import type { LocalRecording, SkillAttempt, SkillDayProgress } from '../domain/skillTraining';
import type { CapabilityCheckAttempt } from '../domain/capabilityCheck';

const DB_VERSION = 9;

interface ProgressDb extends DBSchema {
  dayProgress: {
    key: string;
    value: DayProgress;
  };
  stepProgress: {
    key: string;
    value: StepProgress;
  };
  stepCompletions: {
    key: string;
    value: StepCompletion;
    indexes: { byDayId: string };
  };
  exerciseAttempts: {
    key: string;
    value: ExerciseAttempt;
    indexes: { byDayId: string };
  };
  sceneRemixAttempts: {
    key: string;
    value: SceneRemixAttempt;
    indexes: { byDayId: string };
  };
  userOutputs: {
    key: string;
    value: UserOutput;
  };
  pictureDescriptions: {
    key: string;
    value: PictureDescription;
  };
  wordProgress: {
    key: string;
    value: WordProgress;
  };
  reviewItems: {
    key: string;
    value: ReviewItem;
    indexes: { byStatus: ReviewItem['status']; bySourceDayId: string };
  };
  studyActivities: {
    key: string;
    value: StudyActivity;
  };
  masteryProgress: {
    key: string;
    value: MasteryProgress;
    indexes: { byContentId: string; byDueAt: string };
  };
  masteryReviewSessions: {
    key: string;
    value: MasteryReviewSession;
  };
  reinforcementPracticeSessions: {
    key: string;
    value: ReinforcementPracticeSession;
    indexes: { byLocalDate: string };
  };
  skillDayProgress: { key: string; value: SkillDayProgress; };
  skillAttempts: { key: string; value: SkillAttempt; indexes: { byDayId: string }; };
  localRecordings: { key: string; value: LocalRecording; indexes: { byDayId: string; byTaskId: string }; };
  capabilityCheckAttempts: {
    key: string;
    value: CapabilityCheckAttempt;
    indexes: { byCapabilityId: string; byDayId: string; byDueAt: string };
  };
}

async function openProgressDb(name: string): Promise<IDBPDatabase<ProgressDb>> {
  return openDB<ProgressDb>(name, DB_VERSION, {
    upgrade(db, _oldVersion, _newVersion, transaction) {
      if (!db.objectStoreNames.contains('dayProgress')) {
        db.createObjectStore('dayProgress', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('stepProgress')) {
        db.createObjectStore('stepProgress', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('stepCompletions')) {
        const store = db.createObjectStore('stepCompletions', { keyPath: 'id' });
        store.createIndex('byDayId', 'dayId');
      }
      if (!db.objectStoreNames.contains('exerciseAttempts')) {
        const store = db.createObjectStore('exerciseAttempts', { keyPath: 'id' });
        store.createIndex('byDayId', 'dayId');
      }
      if (!db.objectStoreNames.contains('sceneRemixAttempts')) {
        const store = db.createObjectStore('sceneRemixAttempts', { keyPath: 'id' });
        store.createIndex('byDayId', 'dayId');
      }
      if (db.objectStoreNames.contains('userOutputs')) {
        const userOutputsStore = transaction.objectStore('userOutputs');
        if (userOutputsStore.keyPath !== 'dayId') {
          // Pre-release migration: discard the v1 id-keyed store so dayId can be the single durable key.
          db.deleteObjectStore('userOutputs');
          db.createObjectStore('userOutputs', { keyPath: 'dayId' });
        }
      } else {
        db.createObjectStore('userOutputs', { keyPath: 'dayId' });
      }
      if (!db.objectStoreNames.contains('wordProgress')) {
        db.createObjectStore('wordProgress', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('pictureDescriptions')) {
        db.createObjectStore('pictureDescriptions', { keyPath: 'dayId' });
      }
      if (!db.objectStoreNames.contains('reviewItems')) {
        const store = db.createObjectStore('reviewItems', { keyPath: 'id' });
        store.createIndex('byStatus', 'status');
        store.createIndex('bySourceDayId', 'sourceDayId');
      }
      if (!db.objectStoreNames.contains('studyActivities')) {
        db.createObjectStore('studyActivities', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('masteryProgress')) {
        const store = db.createObjectStore('masteryProgress', { keyPath: 'id' });
        store.createIndex('byContentId', 'contentId');
        store.createIndex('byDueAt', 'dueAt');
      }
      if (!db.objectStoreNames.contains('masteryReviewSessions')) {
        db.createObjectStore('masteryReviewSessions', { keyPath: 'localDate' });
      }
      if (!db.objectStoreNames.contains('reinforcementPracticeSessions')) {
        const store = db.createObjectStore('reinforcementPracticeSessions', { keyPath: 'id' });
        store.createIndex('byLocalDate', 'localDate');
      }
      if (!db.objectStoreNames.contains('skillDayProgress')) {
        db.createObjectStore('skillDayProgress', { keyPath: 'dayId' });
      }
      if (!db.objectStoreNames.contains('skillAttempts')) {
        const store = db.createObjectStore('skillAttempts', { keyPath: 'id' });
        store.createIndex('byDayId', 'dayId');
      }
      if (!db.objectStoreNames.contains('localRecordings')) {
        const store = db.createObjectStore('localRecordings', { keyPath: 'id' });
        store.createIndex('byDayId', 'dayId');
        store.createIndex('byTaskId', 'taskId');
      }
      if (!db.objectStoreNames.contains('capabilityCheckAttempts')) {
        const store = db.createObjectStore('capabilityCheckAttempts', { keyPath: 'id' });
        store.createIndex('byCapabilityId', 'capabilityId');
        store.createIndex('byDayId', 'dayId');
        store.createIndex('byDueAt', 'dueAt');
      }
    },
  });
}

function normalizeUserOutput(output: UserOutput): UserOutput {
  return {
    ...output,
    sentenceCount: output.sentenceCount ?? 0,
    scene: output.scene ? normalizeSceneOutput(output.scene) : undefined,
  };
}

function reinforcementPracticeSessionId(localDate: string, insightId: string): string {
  return `reinforcement-${localDate}-${insightId}`;
}

export function createIndexedDbProgressRepository(dbName = 'basic-english-progress'): ProgressRepository {
  const dbPromise = openProgressDb(dbName);

  return {
    async getDayProgress(dayId) {
      const db = await dbPromise;
      return (await db.get('dayProgress', dayId)) ?? null;
    },

    async listDayProgress() {
      const db = await dbPromise;
      return db.getAll('dayProgress');
    },

    async saveDayProgress(progress) {
      const db = await dbPromise;
      await db.put('dayProgress', progress);
    },

    async saveStepProgress(progress) {
      const db = await dbPromise;
      await db.put('stepProgress', progress);
    },

    async saveStepCompletion(completion) {
      const db = await dbPromise;
      await db.put('stepCompletions', completion);
    },

    async listStepCompletions(dayId) {
      const db = await dbPromise;
      return (await db.getAll('stepCompletions')).filter((completion) => completion.dayId === dayId);
    },

    async saveExerciseAttempt(attempt) {
      const db = await dbPromise;
      await db.put('exerciseAttempts', attempt);
    },

    async listExerciseAttempts(dayId) {
      const db = await dbPromise;
      return (await db.getAll('exerciseAttempts')).filter((attempt) => attempt.dayId === dayId);
    },

    async saveSceneRemixAttempt(attempt) {
      const db = await dbPromise;
      await db.put('sceneRemixAttempts', attempt);
    },

    async listSceneRemixAttempts(dayId) {
      const db = await dbPromise;
      const attempts = await db.getAll('sceneRemixAttempts');
      return attempts
        .filter((attempt) => (dayId ? attempt.dayId === dayId : true))
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    },

    async saveUserOutput(output) {
      const db = await dbPromise;
      await db.put(
        'userOutputs',
        normalizeUserOutput({
          ...output,
          id: output.id || `output-${output.dayId}`,
          sentenceCount: output.sentenceCount ?? 0,
        }),
      );
    },

    async getUserOutput(dayId) {
      const db = await dbPromise;
      const output = await db.get('userOutputs', dayId);
      return output ? normalizeUserOutput(output) : null;
    },

    async listUserOutputs() {
      const db = await dbPromise;
      return (await db.getAll('userOutputs')).map(normalizeUserOutput);
    },

    async savePictureDescription(description) {
      const db = await dbPromise;
      await db.put('pictureDescriptions', description);
    },

    async getPictureDescription(dayId) {
      const db = await dbPromise;
      return (await db.get('pictureDescriptions', dayId)) ?? null;
    },

    async listPictureDescriptions() {
      const db = await dbPromise;
      return db.getAll('pictureDescriptions');
    },

    async saveWordProgress(progress) {
      const db = await dbPromise;
      await db.put('wordProgress', progress);
    },

    async listWordProgress() {
      const db = await dbPromise;
      return db.getAll('wordProgress');
    },

    async listReviewWords() {
      const db = await dbPromise;
      const words = await db.getAll('wordProgress');
      return words
        .filter((word) => word.status === 'review' || word.status === 'seen')
        .sort((a, b) => {
          if (a.status !== b.status) return a.status === 'review' ? -1 : 1;
          return a.id.localeCompare(b.id);
        });
    },

    async saveReviewItem(item) {
      const db = await dbPromise;
      await db.put('reviewItems', item);
    },

    async listReviewItems(status) {
      const db = await dbPromise;
      const items = await db.getAll('reviewItems');
      return items
        .filter((item) => (status ? item.status === status : true))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    },

    async getReviewItem(id) {
      const db = await dbPromise;
      return (await db.get('reviewItems', id)) ?? null;
    },

    async saveStudyActivity(activity) {
      const db = await dbPromise;
      await db.put('studyActivities', activity);
    },

    async listStudyActivities() {
      const db = await dbPromise;
      return db.getAll('studyActivities');
    },

    async saveMasteryProgress(progress) {
      const db = await dbPromise;
      await db.put('masteryProgress', progress);
    },

    async getMasteryProgress(contentType, contentId) {
      const db = await dbPromise;
      const records = await db.getAllFromIndex('masteryProgress', 'byContentId', contentId);
      return records.find((record) => record.contentType === contentType) ?? null;
    },

    async listMasteryProgress() {
      const db = await dbPromise;
      return (await db.getAll('masteryProgress')).sort(
        (left, right) => left.dueAt.localeCompare(right.dueAt) || left.id.localeCompare(right.id),
      );
    },

    async saveMasteryReviewSession(session) {
      const db = await dbPromise;
      await db.put('masteryReviewSessions', session);
    },

    async saveMasteryReviewResult(progress, session) {
      const db = await dbPromise;
      const transaction = db.transaction(['masteryProgress', 'masteryReviewSessions'], 'readwrite');
      const transactionDone = transaction.done;
      const progressWrite = transaction.objectStore('masteryProgress').put(progress);

      try {
        const sessionWrite = transaction.objectStore('masteryReviewSessions').put(session);
        await Promise.all([progressWrite, sessionWrite, transactionDone]);
      } catch (error) {
        try {
          transaction.abort();
        } catch {
          // IndexedDB may have already aborted the transaction after a request failure.
        }
        await Promise.allSettled([progressWrite, transactionDone]);
        throw error;
      }
    },

    async getMasteryReviewSession(localDate) {
      const db = await dbPromise;
      return (await db.get('masteryReviewSessions', localDate)) ?? null;
    },

    async saveReinforcementPracticeSession(session) {
      const db = await dbPromise;
      await db.put('reinforcementPracticeSessions', {
        ...session,
        id: reinforcementPracticeSessionId(session.localDate, session.insightId),
      });
    },

    async getReinforcementPracticeSession(localDate, insightId) {
      const db = await dbPromise;
      return (await db.get('reinforcementPracticeSessions', reinforcementPracticeSessionId(localDate, insightId))) ?? null;
    },

    async listReinforcementPracticeSessions() {
      const db = await dbPromise;
      return (await db.getAll('reinforcementPracticeSessions')).sort(
        (left, right) => left.localDate.localeCompare(right.localDate) || left.id.localeCompare(right.id),
      );
    },
    async getSkillDayProgress(dayId) {
      const db = await dbPromise;
      return (await db.get('skillDayProgress', dayId)) ?? null;
    },
    async saveSkillDayProgress(progress) {
      const db = await dbPromise;
      await db.put('skillDayProgress', progress);
    },
    async listSkillAttempts(dayId) {
      const db = await dbPromise;
      return (await db.getAllFromIndex('skillAttempts', 'byDayId', dayId)).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    },
    async saveSkillAttempt(attempt) {
      const db = await dbPromise;
      await db.put('skillAttempts', attempt);
    },
    async saveLocalRecording(recording) {
      const db = await dbPromise;
      await db.put('localRecordings', recording);
    },
    async getLocalRecording(id) {
      const db = await dbPromise;
      return (await db.get('localRecordings', id)) ?? null;
    },
    async deleteLocalRecording(id) {
      const db = await dbPromise;
      await db.delete('localRecordings', id);
    },
    async saveCapabilityCheckAttempt(attempt) {
      const db = await dbPromise;
      await db.put('capabilityCheckAttempts', attempt);
    },
    async listCapabilityCheckAttempts(capabilityId) {
      const db = await dbPromise;
      const attempts = capabilityId
        ? await db.getAllFromIndex('capabilityCheckAttempts', 'byCapabilityId', capabilityId)
        : await db.getAll('capabilityCheckAttempts');
      return attempts.sort((left, right) => left.createdAt.localeCompare(right.createdAt));
    },
    async exportDatabaseRecords(): Promise<ProgressDatabaseRecords> {
      const db = await dbPromise;
      const tx = db.transaction(
        [
          'dayProgress',
          'stepProgress',
          'stepCompletions',
          'exerciseAttempts',
          'sceneRemixAttempts',
          'userOutputs',
          'pictureDescriptions',
          'wordProgress',
          'reviewItems',
          'studyActivities',
          'masteryProgress',
          'masteryReviewSessions',
          'reinforcementPracticeSessions',
          'skillDayProgress',
          'skillAttempts',
          'capabilityCheckAttempts',
        ],
        'readonly',
      );
      const [
        dayProgress,
        stepProgress,
        stepCompletions,
        exerciseAttempts,
        sceneRemixAttempts,
        userOutputs,
        pictureDescriptions,
        wordProgress,
        reviewItems,
        studyActivities,
        masteryProgress,
        masteryReviewSessions,
        reinforcementPracticeSessions,
        skillDayProgress,
        skillAttempts,
        capabilityCheckAttempts,
      ] = await Promise.all([
        tx.objectStore('dayProgress').getAll(),
        tx.objectStore('stepProgress').getAll(),
        tx.objectStore('stepCompletions').getAll(),
        tx.objectStore('exerciseAttempts').getAll(),
        tx.objectStore('sceneRemixAttempts').getAll(),
        tx.objectStore('userOutputs').getAll(),
        tx.objectStore('pictureDescriptions').getAll(),
        tx.objectStore('wordProgress').getAll(),
        tx.objectStore('reviewItems').getAll(),
        tx.objectStore('studyActivities').getAll(),
        tx.objectStore('masteryProgress').getAll(),
        tx.objectStore('masteryReviewSessions').getAll(),
        tx.objectStore('reinforcementPracticeSessions').getAll(),
        tx.objectStore('skillDayProgress').getAll(),
        tx.objectStore('skillAttempts').getAll(),
        tx.objectStore('capabilityCheckAttempts').getAll(),
      ]);
      await tx.done;

      return {
        dayProgress,
        stepProgress,
        stepCompletions,
        exerciseAttempts,
        sceneRemixAttempts,
        userOutputs: userOutputs.map(normalizeUserOutput),
        pictureDescriptions,
        wordProgress,
        reviewItems,
        studyActivities,
        masteryProgress,
        masteryReviewSessions,
        reinforcementPracticeSessions,
        skillDayProgress,
        skillAttempts,
        capabilityCheckAttempts,
      };
    },
    async putDatabaseRecords(records) {
      const db = await dbPromise;
      const tx = db.transaction(
        [
          'dayProgress',
          'stepProgress',
          'stepCompletions',
          'exerciseAttempts',
          'sceneRemixAttempts',
          'userOutputs',
          'pictureDescriptions',
          'wordProgress',
          'reviewItems',
          'studyActivities',
          'masteryProgress',
          'masteryReviewSessions',
          'reinforcementPracticeSessions',
          'skillDayProgress',
          'skillAttempts',
          'capabilityCheckAttempts',
        ],
        'readwrite',
      );
      for (const item of records.dayProgress ?? []) void tx.objectStore('dayProgress').put(item);
      for (const item of records.stepProgress ?? []) void tx.objectStore('stepProgress').put(item);
      for (const item of records.stepCompletions ?? []) void tx.objectStore('stepCompletions').put(item);
      for (const item of records.exerciseAttempts ?? []) void tx.objectStore('exerciseAttempts').put(item);
      for (const item of records.sceneRemixAttempts ?? []) void tx.objectStore('sceneRemixAttempts').put(item);
      for (const item of records.userOutputs ?? []) {
        void tx.objectStore('userOutputs').put(
          normalizeUserOutput({
            ...item,
            id: item.id || `output-${item.dayId}`,
            sentenceCount: item.sentenceCount ?? 0,
          }),
        );
      }
      for (const item of records.pictureDescriptions ?? []) void tx.objectStore('pictureDescriptions').put(item);
      for (const item of records.wordProgress ?? []) void tx.objectStore('wordProgress').put(item);
      for (const item of records.reviewItems ?? []) void tx.objectStore('reviewItems').put(item);
      for (const item of records.studyActivities ?? []) void tx.objectStore('studyActivities').put(item);
      for (const item of records.masteryProgress ?? []) void tx.objectStore('masteryProgress').put(item);
      for (const item of records.masteryReviewSessions ?? []) void tx.objectStore('masteryReviewSessions').put(item);
      for (const item of records.reinforcementPracticeSessions ?? []) {
        void tx.objectStore('reinforcementPracticeSessions').put({
          ...item,
          id: item.id || reinforcementPracticeSessionId(item.localDate, item.insightId),
        });
      }
      for (const item of records.skillDayProgress ?? []) void tx.objectStore('skillDayProgress').put(item);
      for (const item of records.skillAttempts ?? []) void tx.objectStore('skillAttempts').put(item);
      for (const item of records.capabilityCheckAttempts ?? []) void tx.objectStore('capabilityCheckAttempts').put(item);
      await tx.done;
    },
  };
}
