import type { UserOutput } from '../storage/progressRepository';
import type { ExerciseAnswer } from './exercises';
import { getSceneOutputCompletion } from './sceneOutput';
import type { SceneOutput } from './types';

export type WordMark = 'known' | 'review';
export type TranslationSelfMark = 'close' | 'review';

export interface TranslationDraft {
  answer?: string;
  selfMark?: TranslationSelfMark;
}

export interface CompletionGate {
  isComplete: boolean;
  missingRequirements: string[];
}

function done(missingRequirements: string[]): CompletionGate {
  return { isComplete: missingRequirements.length === 0, missingRequirements };
}

function hasAnswerInput(answer: ExerciseAnswer | undefined): answer is ExerciseAnswer {
  if (answer === undefined) return false;
  if (typeof answer === 'string') return answer.trim().length > 0;

  return answer.length > 0;
}

export function getWordsCompletion(
  wordIds: string[],
  marks: Record<string, WordMark | undefined>,
  wordLabels?: Record<string, string>,
): CompletionGate {
  const missing = wordIds.filter((wordId) => !marks[wordId]);
  return done(missing.map((wordId) => `Mark ${wordLabels?.[wordId] ?? wordId} as "I know this" or "Add to review".`));
}

export function getPatternsCompletion(
  patternIds: string[],
  practicedPatternIds: Set<string>,
  options?: { concise?: boolean },
): CompletionGate {
  const missing = patternIds.filter((patternId) => !practicedPatternIds.has(patternId));
  if (missing.length === 0) return done([]);
  if (options?.concise) {
    return done([
      missing.length === 1
        ? 'Practice 1 remaining pattern to continue.'
        : `Practice ${missing.length} remaining patterns to continue.`,
    ]);
  }
  return done(missing.map((patternId) => `Practice ${patternId}.`));
}

export function getDrillsCompletion(
  exerciseIds: string[],
  answers: Record<string, ExerciseAnswer | undefined>,
  options?: {
    concise?: boolean;
    requiredTokenCounts?: Record<string, number>;
  },
): CompletionGate {
  const missingIds: string[] = [];
  let partialOrderPrompt: string | undefined;

  for (const exerciseId of exerciseIds) {
    const answer = answers[exerciseId];
    const requiredTokens = options?.requiredTokenCounts?.[exerciseId];

    if (requiredTokens !== undefined) {
      const placedCount = Array.isArray(answer) ? answer.length : 0;
      if (placedCount < requiredTokens) {
        missingIds.push(exerciseId);
        if (placedCount > 0 && !partialOrderPrompt) {
          partialOrderPrompt = `Place all words in order (${placedCount}/${requiredTokens} placed).`;
        }
      }
      continue;
    }

    if (!hasAnswerInput(answer)) {
      missingIds.push(exerciseId);
    }
  }

  if (missingIds.length === 0) return done([]);
  if (options?.concise) {
    const summary =
      missingIds.length === 1
        ? partialOrderPrompt ?? 'Complete 1 remaining drill to continue.'
        : `Complete ${missingIds.length} remaining drills to continue.`;
    return done([summary]);
  }
  return done(missingIds.map((exerciseId) => `Answer ${exerciseId}.`));
}

export function getTranslationCompletion(
  exerciseIds: string[],
  drafts: Record<string, TranslationDraft | undefined>,
  options?: { concise?: boolean },
): CompletionGate {
  const missing: string[] = [];
  let missingTranslationCount = 0;
  let missingSelfMarkCount = 0;

  for (const exerciseId of exerciseIds) {
    const draft = drafts[exerciseId];
    if (!draft?.answer?.trim()) {
      missingTranslationCount += 1;
      missing.push(`Write an English sentence for ${exerciseId}.`);
    }
    if (!draft?.selfMark) {
      missingSelfMarkCount += 1;
      missing.push(`Self-mark ${exerciseId}.`);
    }
  }

  if (missing.length === 0) return done([]);
  if (options?.concise) {
    const conciseMessages: string[] = [];
    if (missingTranslationCount > 0) {
      conciseMessages.push(
        missingTranslationCount === 1
          ? 'Write your English translation to continue.'
          : `Write ${missingTranslationCount} remaining translations to continue.`,
      );
    }
    if (missingSelfMarkCount > 0) {
      conciseMessages.push('Show reference and self-mark your translation to continue.');
    }
    return done(conciseMessages);
  }
  return done(missing);
}

export function getOutputCompletion(output: UserOutput, requiredSentenceCount: number): CompletionGate {
  const missing: string[] = [];
  const checklist = output.checklist;

  if (output.sentenceCount < requiredSentenceCount) missing.push(`Write at least ${requiredSentenceCount} sentences.`);
  if (!checklist?.usedTargetPattern) missing.push("Check: I used today's pattern.");
  if (!checklist?.usedLessonWords) missing.push('Check: I used lesson words.');
  if (!checklist?.hasSubjects) missing.push('Check: Each sentence has a subject.');
  if (!checklist?.meaningIsClear) missing.push('Check: My meaning is clear.');
  if (!output.selfRating) missing.push('Choose a self rating.');
  return done(missing);
}

export function getSceneOutputStepCompletion(scene: SceneOutput): CompletionGate {
  return getSceneOutputCompletion(scene);
}
