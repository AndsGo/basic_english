import { Button } from './ui/Button';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { checkExerciseAnswer, type ExerciseAnswer, type ExerciseResult } from '../domain/exercises';
import { createPendingMasteryProgress, selectDueMasteryProgress } from '../domain/mastery';
import { buildDailyLearningInsight, type DailyLearningInsight } from '../domain/dailyLearningInsights';
import { buildMasteryQuestion } from '../domain/masteryQuestions';
import { completeStep, getCurrentDayId, normalizeDayProgress, type DayProgress, startDay, type StepId } from '../domain/progress';
import {
  createExerciseReviewItem,
  createOutputReviewItem,
  createPictureDescriptionReviewItem,
  createSceneRemixReviewItem,
  createTranslationReviewItem,
  createWordReviewItem,
  hasActivePictureDescriptionReviewItem,
  hasActiveSceneRemixReviewItem,
  type ReviewItem,
} from '../domain/review';
import { createInitialSceneOutput, normalizeSceneOutput } from '../domain/sceneOutput';
import { buildStudyActivity, toLocalDateString } from '../domain/studyActivity';
import {
  getDrillsCompletion,
  getOutputCompletion,
  getPatternsCompletion,
  getSceneOutputStepCompletion,
  getTranslationCompletion,
  getWordsCompletion,
  type TranslationDraft,
  type WordMark,
} from '../domain/stepCompletion';
import type { Course, Day, Exercise, PictureDescribeTask, ScenarioCapability, SceneGoal, SceneOutput, SceneRemixTask, TranslationExercise, Word } from '../domain/types';
import { useSpeech } from '../speech/SpeechProvider';
import type { PictureDescription, ProgressRepository, UserOutput } from '../storage/progressRepository';
import { CompletionSummary } from './CompletionSummary';
import { DailyLearningReport } from './DailyLearningReport';
import { ExerciseRenderer } from './ExerciseRenderer';
import { MasteryReviewPanel } from './MasteryReviewPanel';
import { OutputTaskEditor } from './OutputTaskEditor';
import { PatternCards } from './PatternCards';
import { PictureDescribeStep } from './PictureDescribeStep';
import { SceneGoalBanner } from './SceneGoalBanner';
import { SceneMap } from './SceneMap';
import { SceneOutputEditor } from './SceneOutputEditor';
import { SceneRemixCard, type SceneRemixSubmitResult } from './SceneRemixCard';
import { Stepper } from './Stepper';
import { TranslationTask } from './TranslationTask';
import { WordCards } from './WordCards';
import { SkillPilotPanel } from './SkillPilotPanel';
import { skillLessonsByDayId } from '../content/skillLessons';
import { capabilityChecksByDayId } from '../content/capabilityChecks';
import { CapabilityCheckPanel } from './CapabilityCheckPanel';
import { isImeComposing, isInteractiveControlTarget, useMobileTextFocus } from '../utils/interaction';

const emptyScenarioCapabilities: ScenarioCapability[] = [];

function createInitialOutput(dayId: string): UserOutput {
  return {
    id: `output-${dayId}`,
    dayId,
    text: '',
    sentenceCount: 0,
    selfRating: 'ok',
    checklist: {
      usedTargetPattern: false,
      usedLessonWords: false,
      hasSubjects: false,
      meaningIsClear: false,
    },
    updatedAt: new Date().toISOString(),
  };
}

function createInitialPictureDescription(dayId: string, taskId = `picture-${dayId}`): PictureDescription {
  return {
    id: `picture-description-${dayId}`,
    dayId,
    taskId,
    text: '',
    updatedAt: new Date().toISOString(),
  };
}

function withSceneOutput(output: UserOutput, sceneGoal: SceneGoal | undefined): UserOutput {
  if (!sceneGoal) return output;
  return {
    ...output,
    scene: normalizeSceneOutput(output.scene ?? createInitialSceneOutput(sceneGoal.id), sceneGoal.id),
  };
}

function getReferenceAnswer(exercise: Exercise): string | undefined {
  if (exercise.type === 'choice') return exercise.correctOption;
  if (exercise.type === 'fill_blank') return exercise.acceptedAnswers[0];
  if (exercise.type === 'sentence_order') return exercise.finalSentence;
  if (exercise.type === 'replacement') return exercise.referenceAnswer;
  return exercise.referenceAnswers[0];
}

function getExercisePrompt(exercise: Exercise): string {
  if (exercise.type === 'choice' || exercise.type === 'fill_blank') return exercise.prompt;
  if (exercise.type === 'sentence_order') return 'Put the words in order';
  if (exercise.type === 'replacement') return Object.values(exercise.slotValues).join(', ');
  return exercise.chinesePrompt;
}

function formatAnswer(answer: ExerciseAnswer): string {
  return Array.isArray(answer) ? answer.join(' ') : answer;
}

function hasAnswerInput(answer: ExerciseAnswer | undefined): answer is ExerciseAnswer {
  if (answer === undefined) return false;
  if (typeof answer === 'string') return answer.trim().length > 0;
  return answer.length > 0;
}

function makeStepCompletionId(dayId: string, stepId: StepId): string {
  return `completion-${dayId}-${stepId}`;
}

function makeAttemptId(dayId: string, exerciseId: string, now: string): string {
  return `attempt-${dayId}-${exerciseId}-${now}`;
}

function makeSceneRemixAttemptId(dayId: string, taskId: string, now: string): string {
  return `scene-remix-attempt-${dayId}-${taskId}-${now}`;
}

async function seedMasteryProgressForDays(repository: ProgressRepository, days: Day[], now: string) {
  const existingRecords = await repository.listMasteryProgress();
  const existing = new Set(existingRecords.map((record) => `${record.contentType}:${record.contentId}`));

  for (const courseDay of days) {
    const records = [
      ...Array.from(new Set(courseDay.wordIds)).map((contentId) => ({ contentType: 'word' as const, contentId })),
      ...Array.from(new Set(courseDay.patternIds)).map((contentId) => ({ contentType: 'pattern' as const, contentId })),
    ];

    for (const record of records) {
      const key = `${record.contentType}:${record.contentId}`;
      if (existing.has(key)) continue;
      await repository.saveMasteryProgress(
        createPendingMasteryProgress({
          contentType: record.contentType,
          contentId: record.contentId,
          sourceDayId: courseDay.id,
          now,
        }),
      );
      existing.add(key);
    }
  }
}

export function TodayPage({
  course,
  repository,
  sceneGoalsByDayId = {},
  sceneRemixTasksByDayId = {},
  pictureDescribeTasksByDayId = {},
  scenarioCapabilities = emptyScenarioCapabilities,
  showChineseHelp = false,
  enableCapabilityChecks = false,
  onProgressChange,
  onOpenStarterStory,
}: {
  course: Course;
  repository: ProgressRepository;
  sceneGoalsByDayId?: Partial<Record<string, SceneGoal>>;
  sceneRemixTasksByDayId?: Partial<Record<string, SceneRemixTask[]>>;
  pictureDescribeTasksByDayId?: Partial<Record<string, PictureDescribeTask>>;
  scenarioCapabilities?: ScenarioCapability[];
  showChineseHelp?: boolean;
  enableCapabilityChecks?: boolean;
  onProgressChange?: () => void;
  onOpenStarterStory?: () => void;
}) {
  const allDays = useMemo(() => course.weeks.flatMap((week) => week.days), [course.weeks]);
  const orderedDayIds = useMemo(() => allDays.map((courseDay) => courseDay.id), [allDays]);
  const [selectedDayId, setSelectedDayId] = useState(() => orderedDayIds[0]);
  const day = allDays.find((courseDay) => courseDay.id === selectedDayId) ?? allDays[0];
  const sceneGoal = sceneGoalsByDayId[day.id];
  const remixTask = sceneRemixTasksByDayId[day.id]?.[0];
  const pictureTask = pictureDescribeTasksByDayId[day.id];
  const skillLesson = skillLessonsByDayId[day.id];
  const capabilityCheckTask = enableCapabilityChecks && repository.saveCapabilityCheckAttempt && repository.listCapabilityCheckAttempts
    ? capabilityChecksByDayId[day.id]
    : undefined;
  const isSkillPilotAvailable = Boolean(repository.saveSkillAttempt && repository.saveLocalRecording && repository.saveSkillDayProgress);
  const allSceneGoals = useMemo(
    () => Object.values(sceneGoalsByDayId).filter((goal): goal is SceneGoal => Boolean(goal)),
    [sceneGoalsByDayId],
  );
  const [dayProgress, setDayProgress] = useState<DayProgress>(() =>
    startDay(day.id, course.contentVersion, new Date().toISOString()),
  );
  const [completedDayIds, setCompletedDayIds] = useState<string[]>([]);
  const [outputDraft, setOutputDraft] = useState<UserOutput>(() => createInitialOutput(day.id));
  const [pictureDescriptionDraft, setPictureDescriptionDraft] = useState<PictureDescription>(() =>
    createInitialPictureDescription(day.id, pictureTask?.id),
  );
  const [wordMarks, setWordMarks] = useState<Record<string, WordMark | undefined>>({});
  const [reviewWordMarks, setReviewWordMarks] = useState<Record<string, WordMark | undefined>>({});
  const [practicedPatternIds, setPracticedPatternIds] = useState<Set<string>>(() => new Set());
  const [reviewPracticedPatternIds, setReviewPracticedPatternIds] = useState<Set<string>>(() => new Set());
  const [drillAnswers, setDrillAnswers] = useState<Record<string, ExerciseAnswer | undefined>>({});
  const [translationDrafts, setTranslationDrafts] = useState<Record<string, TranslationDraft | undefined>>({});
  const [isSceneRemixSubmitted, setIsSceneRemixSubmitted] = useState(false);
  const [isMasteryReviewComplete, setIsMasteryReviewComplete] = useState(false);
  const [isCapabilityCheckComplete, setIsCapabilityCheckComplete] = useState(false);
  const [hasMasterySeedingError, setHasMasterySeedingError] = useState(false);
  const [activeReviewItems, setActiveReviewItems] = useState<ReviewItem[]>([]);
  const [dailyLearningReport, setDailyLearningReport] = useState<DailyLearningInsight | null>(null);
  const [dailyLearningReportState, setDailyLearningReportState] = useState<'idle' | 'loaded' | 'error'>('idle');
  const [isCourseHydrating, setIsCourseHydrating] = useState(true);
  const [isDayHydrating, setIsDayHydrating] = useState(true);
  const [isAdvancing, setIsAdvancing] = useState(false);
  const selectedDayIdRef = useRef(selectedDayId);
  const todayTopRef = useRef<HTMLElement | null>(null);
  const stepPanelRef = useRef<HTMLDivElement | null>(null);
  const previousStepPositionRef = useRef({ dayId: day.id, step: dayProgress.currentStep });
  const outputSaveQueue = useRef<Promise<void>>(Promise.resolve());
  const masteryRefreshVersion = useRef(0);
  const isMobileTextFocused = useMobileTextFocus();
  const { stop: stopSpeech } = useSpeech();
  const words = useMemo(() => course.words.filter((word) => day.wordIds.includes(word.id)), [course.words, day.wordIds]);
  const patterns = useMemo(() => course.patterns.filter((pattern) => day.patternIds.includes(pattern.id)), [course.patterns, day.patternIds]);
  const previousDay = useMemo(() => allDays[allDays.findIndex((courseDay) => courseDay.id === day.id) - 1], [allDays, day.id]);
  const reviewWords = useMemo(() => {
    const wordIds = previousDay?.wordIds.slice(0, day.review.wordCount) ?? [];
    return course.words.filter((word) => wordIds.includes(word.id));
  }, [course.words, day.review.wordCount, previousDay]);
  const reviewPatterns = useMemo(() => {
    const patternIds = previousDay?.patternIds.slice(0, day.review.patternCount) ?? [];
    return course.patterns.filter((pattern) => patternIds.includes(pattern.id));
  }, [course.patterns, day.review.patternCount, previousDay]);
  const hasQuickReviewWork = Boolean(previousDay && (reviewWords.length > 0 || reviewPatterns.length > 0));
  const currentWeek = useMemo(() => course.weeks.find((week) => week.id === day.weekId) ?? course.weeks[0], [course.weeks, day.weekId]);
  const drillExercises = useMemo(() => day.exercises.filter((exercise) => exercise.type !== 'translation'), [day.exercises]);
  const translationExercises = useMemo(
    () => day.exercises.filter((exercise): exercise is TranslationExercise => exercise.type === 'translation'),
    [day.exercises],
  );
  const currentStep = dayProgress.currentStep;
  const isHydrating = isCourseHydrating || isDayHydrating;
  const completedSceneIds = useMemo(
    () =>
      Array.from(
        new Set(
          completedDayIds
            .map((completedDayId) => sceneGoalsByDayId[completedDayId]?.id)
            .filter((sceneId): sceneId is string => Boolean(sceneId)),
        ),
      ),
    [completedDayIds, sceneGoalsByDayId],
  );

  const refreshMasteryReviewCompletion = useCallback(async () => {
    const refreshVersion = masteryRefreshVersion.current + 1;
    masteryRefreshVersion.current = refreshVersion;
    const now = new Date();
    const localDate = toLocalDateString(now);
    try {
      const [records, session] = await Promise.all([
        repository.listMasteryProgress(),
        repository.getMasteryReviewSession(localDate),
      ]);
      const completedProgressIds = session?.completedProgressIds ?? [];
      const due = selectDueMasteryProgress(records, {
        now: now.toISOString(),
        completedProgressIds,
        limit: Math.max(0, 8 - completedProgressIds.length),
      });
      due.forEach((progress) => buildMasteryQuestion(progress, course));
      if (refreshVersion === masteryRefreshVersion.current) setIsMasteryReviewComplete(due.length === 0);
    } catch {
      if (refreshVersion === masteryRefreshVersion.current) setIsMasteryReviewComplete(true);
    }
  }, [course, repository]);

  const refreshDailyLearningReport = useCallback(async () => {
    const localDate = toLocalDateString(new Date());
    try {
      const [progress, reviews, masteryProgress, masterySession] = await Promise.all([
        repository.listDayProgress(),
        repository.listReviewItems('active'),
        repository.listMasteryProgress(),
        repository.getMasteryReviewSession(localDate),
      ]);
      setDailyLearningReport(buildDailyLearningInsight({
        course,
        capabilities: scenarioCapabilities,
        completedDayIds: progress
          .filter((item) => item.status === 'completed' || item.currentStep === 'done')
          .map((item) => item.dayId),
        masteryProgress,
        activeReviewItems: reviews,
        masterySessions: masterySession ? [masterySession] : [],
        localDate,
      }));
      setDailyLearningReportState('loaded');
    } catch {
      setDailyLearningReportState('error');
    }
  }, [course, repository, scenarioCapabilities]);

  useEffect(() => {
    if (currentStep !== 'mastery-review') return;

    setIsMasteryReviewComplete(false);
    void refreshMasteryReviewCompletion();

    return () => {
      masteryRefreshVersion.current += 1;
    };
  }, [currentStep, refreshMasteryReviewCompletion]);

  useEffect(() => {
    setIsCapabilityCheckComplete(!capabilityCheckTask);
  }, [capabilityCheckTask]);

  const handleCapabilityCheckCompletion = useCallback((isComplete: boolean) => {
    setIsCapabilityCheckComplete(isComplete);
    if (isComplete) onProgressChange?.();
  }, [onProgressChange]);

  useEffect(() => {
    if (currentStep !== 'done') return;
    void refreshDailyLearningReport();
  }, [currentStep, refreshDailyLearningReport]);

  useEffect(() => {
    selectedDayIdRef.current = selectedDayId;
  }, [selectedDayId]);

  useEffect(() => {
    let isMounted = true;

    async function loadCourseProgress() {
      setIsCourseHydrating(true);
      const [allProgress, activeReviews] = await Promise.all([
        repository.listDayProgress(),
        repository.listReviewItems('active'),
      ]);
      if (!isMounted) return;

      const completedDayIds = allProgress
        .filter((progress) => progress.status === 'completed' || progress.currentStep === 'done')
        .map((progress) => progress.dayId);
      try {
        await seedMasteryProgressForDays(
          repository,
          allDays.filter((courseDay) => completedDayIds.includes(courseDay.id)),
          new Date().toISOString(),
        );
      } catch {
        if (isMounted) setHasMasterySeedingError(true);
      }
      if (!isMounted) return;
      setCompletedDayIds(completedDayIds);
      setActiveReviewItems(activeReviews);
      const nextDayId = getCurrentDayId(completedDayIds, orderedDayIds);
      if (nextDayId !== selectedDayIdRef.current) setIsDayHydrating(true);
      setSelectedDayId(nextDayId);
      setIsCourseHydrating(false);
    }

    void loadCourseProgress();

    return () => {
      isMounted = false;
    };
  }, [allDays, orderedDayIds, repository]);

  useEffect(() => {
    let isMounted = true;

    async function loadSavedProgress() {
      setIsDayHydrating(true);
      const [savedProgress, savedOutput, savedPictureDescription] = await Promise.all([
        repository.getDayProgress(day.id),
        repository.getUserOutput(day.id),
        repository.getPictureDescription(day.id),
      ]);

      if (!isMounted) return;
      const now = new Date();
      let initialProgress = normalizeDayProgress(savedProgress ?? startDay(day.id, course.contentVersion, now.toISOString()));

      if (!savedProgress && initialProgress.currentStep === 'mastery-review') {
        const localDate = toLocalDateString(now);
        let dueCount = 0;
        let completedMasteryCount = 0;
        let hasMasteryLoadError = false;
        try {
          const [records, session] = await Promise.all([
            repository.listMasteryProgress(),
            repository.getMasteryReviewSession(localDate),
          ]);
          const completedProgressIds = session?.completedProgressIds ?? [];
          completedMasteryCount = completedProgressIds.length;
          const due = selectDueMasteryProgress(records, {
            now: now.toISOString(),
            completedProgressIds,
            limit: Math.max(0, 8 - completedProgressIds.length),
          });
          due.forEach((progress) => buildMasteryQuestion(progress, course));
          dueCount = due.length;
        } catch {
          hasMasteryLoadError = true;
        }
        if (!isMounted) return;
        setIsMasteryReviewComplete(dueCount === 0);

        if (!hasMasteryLoadError) {
          const hasMasteryWork = dueCount > 0 || completedMasteryCount > 0 || Boolean(capabilityCheckTask);
          if (!hasMasteryWork) {
            initialProgress = completeStep(initialProgress, 'mastery-review', now.toISOString());
          }
          if (initialProgress.currentStep === 'review' && !hasQuickReviewWork) {
            initialProgress = completeStep(initialProgress, 'review', now.toISOString());
          }
        }
      }

      setDayProgress(initialProgress);
      const nextOutput = savedOutput ?? createInitialOutput(day.id);
      setOutputDraft(withSceneOutput(nextOutput, sceneGoal));
      setPictureDescriptionDraft(savedPictureDescription ?? createInitialPictureDescription(day.id, pictureTask?.id));
      setWordMarks({});
      setReviewWordMarks({});
      setPracticedPatternIds(new Set());
      setReviewPracticedPatternIds(new Set());
      setDrillAnswers({});
      setTranslationDrafts({});
      setIsSceneRemixSubmitted(false);
      setIsDayHydrating(false);
    }

    void loadSavedProgress();

    return () => {
      isMounted = false;
    };
  }, [capabilityCheckTask, course, day.id, hasQuickReviewWork, pictureTask?.id, repository, sceneGoal]);

  const wordLabels = useMemo(
    () => Object.fromEntries(words.map((word) => [word.id, word.text])),
    [words],
  );
  const drillCompletionOptions = useMemo(() => {
    const requiredTokenCounts: Record<string, number> = {};
    for (const exercise of drillExercises) {
      if (exercise.type === 'sentence_order') {
        requiredTokenCounts[exercise.id] = exercise.tokens.length;
      }
    }
    return { concise: true, requiredTokenCounts };
  }, [drillExercises]);

  const currentGate = useMemo(() => {
    if (currentStep === 'mastery-review') {
      return isMasteryReviewComplete && isCapabilityCheckComplete
        ? { isComplete: true, missingRequirements: [] }
        : {
            isComplete: false,
            missingRequirements: [
              ...(!isMasteryReviewComplete ? ['Complete today\'s mastery review.'] : []),
              ...(!isCapabilityCheckComplete ? ['Complete today\'s capability check.'] : []),
            ],
          };
    }
    if (currentStep === 'words') return getWordsCompletion(day.wordIds, wordMarks, wordLabels);
    if (currentStep === 'patterns') return getPatternsCompletion(day.patternIds, practicedPatternIds, { concise: true });
    if (currentStep === 'drills') return getDrillsCompletion(drillExercises.map((exercise) => exercise.id), drillAnswers, drillCompletionOptions);
    if (currentStep === 'translate') return getTranslationCompletion(translationExercises.map((exercise) => exercise.id), translationDrafts, { concise: true });
    if (currentStep === 'scene-remix') {
      if (!remixTask) return { isComplete: true, missingRequirements: [] };
      return isSceneRemixSubmitted
        ? { isComplete: true, missingRequirements: [] }
        : { isComplete: false, missingRequirements: ['Submit the scene remix.'] };
    }
    if (currentStep === 'picture') {
      if (!pictureTask) return { isComplete: true, missingRequirements: [] };
      return pictureDescriptionDraft.checkedAt
        ? { isComplete: true, missingRequirements: [] }
        : { isComplete: false, missingRequirements: ['Check your picture description.'] };
    }
    if (currentStep === 'output' && sceneGoal && outputDraft.scene) return getSceneOutputStepCompletion(outputDraft.scene);
    if (currentStep === 'output') return getOutputCompletion(outputDraft, day.outputTask.requiredSentenceCount);
    return { isComplete: true, missingRequirements: [] };
  }, [
    currentStep,
    day.wordIds,
    day.patternIds,
    day.outputTask.requiredSentenceCount,
    wordMarks,
    practicedPatternIds,
    drillExercises,
    drillAnswers,
    translationExercises,
    translationDrafts,
    outputDraft,
    sceneGoal,
    remixTask,
    isSceneRemixSubmitted,
    pictureTask,
    pictureDescriptionDraft.checkedAt,
    isMasteryReviewComplete,
    isCapabilityCheckComplete,
    wordLabels,
    drillCompletionOptions,
  ]);

  const nextDay = useMemo(() => allDays[allDays.findIndex((courseDay) => courseDay.id === day.id) + 1], [allDays, day.id]);

  const saveReviewItem = async (item: ReviewItem) => {
    await repository.saveReviewItem(item);
    setActiveReviewItems(await repository.listReviewItems('active'));
    onProgressChange?.();
  };

  const dayReviewCount = activeReviewItems.filter((item) => item.sourceDayId === day.id).length;

  const enqueueOutputSave = (output: UserOutput) => {
    const save = outputSaveQueue.current
      .catch(() => undefined)
      .then(() => repository.saveUserOutput(output));
    outputSaveQueue.current = save.catch(() => undefined);
    return save;
  };

  const saveOutputDraft = (output: UserOutput) => {
    setOutputDraft(output);
    void enqueueOutputSave(output);
  };

  const saveSceneOutputDraft = (scene: SceneOutput) => {
    saveOutputDraft({
      ...outputDraft,
      scene,
      updatedAt: new Date().toISOString(),
    });
  };

  const savePictureDescriptionDraft = (description: PictureDescription) => {
    setPictureDescriptionDraft(description);
    void repository.savePictureDescription(description);
  };

  const handlePictureChecked = (description: PictureDescription) => {
    savePictureDescriptionDraft(description);
  };

  const handleAddPictureReview = async (description: PictureDescription) => {
    if (!pictureTask || description.text.trim().length === 0) return;

    const now = new Date().toISOString();
    const activeItems = await repository.listReviewItems('active');
    if (!hasActivePictureDescriptionReviewItem(activeItems, pictureTask.id)) {
      await repository.saveReviewItem(
        createPictureDescriptionReviewItem({
          sourceDayId: day.id,
          taskId: pictureTask.id,
          title: pictureTask.title,
          image: pictureTask.image,
          targetWords: pictureTask.targetWords,
          userAnswer: description.text,
          simpleVersion: description.feedback?.simpleVersion ?? pictureTask.simpleVersion,
          now,
        }),
      );
    }
    const nextDescription = { ...description, addedToReviewAt: description.addedToReviewAt ?? now, updatedAt: now };
    await repository.savePictureDescription(nextDescription);
    setPictureDescriptionDraft(nextDescription);
    setActiveReviewItems(await repository.listReviewItems('active'));
    onProgressChange?.();
  };

  const markWord = (word: Word, mark: WordMark) => {
    const now = new Date().toISOString();
    setWordMarks((current) => ({ ...current, [word.id]: mark }));
    void repository.saveWordProgress({
      id: word.id,
      wordId: word.id,
      status: mark,
      seenCount: 1,
      correctCount: mark === 'known' ? 1 : 0,
      lastSeenAt: now,
      updatedAt: now,
    });
    if (mark === 'review') {
      void saveReviewItem(createWordReviewItem({ wordId: word.id, wordText: word.text, sourceDayId: day.id, now }));
    }
  };

  const markReviewWord = (word: Word, mark: WordMark) => {
    const now = new Date().toISOString();
    const sourceDayId = previousDay?.id ?? day.id;
    setReviewWordMarks((current) => ({ ...current, [word.id]: mark }));
    void repository.saveWordProgress({
      id: word.id,
      wordId: word.id,
      status: mark,
      seenCount: 1,
      correctCount: mark === 'known' ? 1 : 0,
      lastSeenAt: now,
      updatedAt: now,
    });
    if (mark === 'review') {
      void saveReviewItem(createWordReviewItem({ wordId: word.id, wordText: word.text, sourceDayId, now }));
    }
  };

  const handleDrillAnswer = (exerciseId: string, answer: ExerciseAnswer, _result: ExerciseResult) => {
    setDrillAnswers((current) => ({ ...current, [exerciseId]: answer }));
  };

  const persistIncorrectDrillReviews = async (now: string) => {
    let createdReviewCount = 0;

    for (const exercise of drillExercises) {
      const answer = drillAnswers[exercise.id];
      if (!hasAnswerInput(answer) || checkExerciseAnswer(exercise, answer) !== 'incorrect') continue;

      await repository.saveExerciseAttempt({
        id: makeAttemptId(day.id, exercise.id, now),
        exerciseId: exercise.id,
        dayId: day.id,
        answer,
        result: 'incorrect',
        createdAt: now,
      });
      await saveReviewItem(
        createExerciseReviewItem({
          exerciseId: exercise.id,
          sourceDayId: day.id,
          prompt: getExercisePrompt(exercise),
          userAnswer: formatAnswer(answer),
          referenceAnswer: getReferenceAnswer(exercise),
          now,
        }),
      );
      createdReviewCount += 1;
    }

    return createdReviewCount;
  };

  const handleTranslationDraftChange = (exerciseId: string, draft: TranslationDraft) => {
    const exercise = translationExercises.find((item) => item.id === exerciseId);
    const previous = translationDrafts[exerciseId];
    const now = new Date().toISOString();
    setTranslationDrafts((current) => ({ ...current, [exerciseId]: draft }));

    if (!exercise || draft.selfMark !== 'review' || previous?.selfMark === 'review') return;

    void saveReviewItem(
      createTranslationReviewItem({
        exerciseId,
        sourceDayId: day.id,
        prompt: exercise.chinesePrompt,
        userAnswer: draft.answer ?? '',
        referenceAnswer: exercise.referenceAnswers[0],
        now,
      }),
    );
  };

  const handleSceneRemixSubmit = async (task: SceneRemixTask, result: SceneRemixSubmitResult) => {
    const now = new Date().toISOString();
    await repository.saveSceneRemixAttempt({
      id: makeSceneRemixAttemptId(day.id, task.id, now),
      dayId: day.id,
      taskId: task.id,
      userAnswer: result.userAnswer,
      selfMark: result.selfMark,
      createdAt: now,
    });

    if (result.selfMark === 'review') {
      const activeItems = await repository.listReviewItems('active');
      if (!hasActiveSceneRemixReviewItem(activeItems, task.id)) {
        await repository.saveReviewItem(
          createSceneRemixReviewItem({
            sourceDayId: day.id,
            taskId: task.id,
            prompt: task.prompt,
            source: task.source,
            userAnswer: result.userAnswer,
            referenceAnswer: task.referenceAnswers[0],
            now,
          }),
        );
      }
      setActiveReviewItems(await repository.listReviewItems('active'));
      onProgressChange?.();
    }
    setIsSceneRemixSubmitted(true);
  };

  const moveNext = async () => {
    if (isHydrating || isAdvancing || !currentGate.isComplete) return;

    const now = new Date().toISOString();
    let updatedProgress = completeStep(dayProgress, currentStep, now);
    const shouldSkipEmptyQuickReview = updatedProgress.currentStep === 'review' && !hasQuickReviewWork;
    if (shouldSkipEmptyQuickReview) {
      updatedProgress = completeStep(updatedProgress, 'review', now);
    }
    stopSpeech();
    setIsAdvancing(true);
    try {
      let newlyCreatedReviewCount = 0;
      if (currentStep === 'drills') {
        newlyCreatedReviewCount = await persistIncorrectDrillReviews(now);
      }
      if (updatedProgress.currentStep === 'done') {
        await enqueueOutputSave(outputDraft);
        try {
          await seedMasteryProgressForDays(repository, [day], now);
        } catch {
          setHasMasterySeedingError(true);
        }
        if (outputDraft.selfRating === 'hard') {
          await saveReviewItem(createOutputReviewItem({ sourceDayId: day.id, text: outputDraft.text, now }));
        }
        const localDate = toLocalDateString(new Date());
        const activities = await repository.listStudyActivities();
        const existingToday = activities.find((activity) => activity.localDate === localDate);
        await repository.saveStudyActivity(buildStudyActivity(existingToday, day.id, localDate));
      }
      await repository.saveStepCompletion({
        id: makeStepCompletionId(day.id, currentStep),
        dayId: day.id,
        stepId: currentStep,
        isComplete: currentGate.isComplete,
        completedAt: now,
        summary: {
          practicedCount:
            currentStep === 'words'
              ? Object.values(wordMarks).filter(Boolean).length
              : currentStep === 'patterns'
                ? practicedPatternIds.size
                : undefined,
          reviewCreatedCount: dayReviewCount + newlyCreatedReviewCount,
          missingRequirements: currentGate.missingRequirements,
        },
      });
      if (shouldSkipEmptyQuickReview) {
        await repository.saveStepCompletion({
          id: makeStepCompletionId(day.id, 'review'),
          dayId: day.id,
          stepId: 'review',
          isComplete: true,
          completedAt: now,
          summary: {
            missingRequirements: [],
          },
        });
      }
      await repository.saveDayProgress(updatedProgress);
      setDayProgress(updatedProgress);
      if (updatedProgress.currentStep === 'done') {
        setCompletedDayIds((current) => Array.from(new Set([...current, day.id])));
        onProgressChange?.();
      }
    } finally {
      setIsAdvancing(false);
    }
  };

  const startNextDay = async () => {
    if (!nextDay) return;
    const nextProgress = startDay(nextDay.id, course.contentVersion, new Date().toISOString());
    await repository.saveDayProgress(nextProgress);
    setIsDayHydrating(true);
    setSelectedDayId(nextDay.id);
  };

  const hasStickyNext = currentStep !== 'done';

  useEffect(() => {
    if (!hasStickyNext || isHydrating || isAdvancing || !currentGate.isComplete) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (isImeComposing(event) || event.repeat) return;
      if (document.querySelector('[role="dialog"]')) return;
      if (event.key !== 'Enter') return;

      const hasPrimaryModifier = (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey;
      const isPlainIdleEnter = !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey && !isInteractiveControlTarget(event.target);

      if (hasPrimaryModifier || isPlainIdleEnter) {
        event.preventDefault();
        void moveNext();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  });

  useEffect(() => {
    if (isHydrating) {
      previousStepPositionRef.current = { dayId: day.id, step: currentStep };
      return;
    }

    const previous = previousStepPositionRef.current;
    previousStepPositionRef.current = { dayId: day.id, step: currentStep };
    if (previous.dayId === day.id && previous.step === currentStep) return;

    const isSameDayAdvance = previous.dayId === day.id && currentStep !== 'mastery-review' && currentStep !== 'done';
    const scrollTarget = isSameDayAdvance ? (stepPanelRef.current ?? todayTopRef.current) : todayTopRef.current;
    if (typeof scrollTarget?.scrollIntoView !== 'function') return;
    scrollTarget.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, [currentStep, day.id, isHydrating]);

  useEffect(
    () => () => {
      stopSpeech();
    },
    [stopSpeech],
  );

  const todayClassName = [
    'today',
    hasStickyNext ? 'today--with-sticky-next' : '',
    isMobileTextFocused ? 'today--keyboard-open' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <section ref={todayTopRef} className={todayClassName}>
      <div className="today-header panel">
        <p className="eyebrow">Week {currentWeek.number} / Day {day.dayNumber}</p>
        <h2>{day.title}</h2>
        <p>{day.goal}</p>
        <p className="time-label">{day.estimatedMinutes} minutes</p>
        {sceneGoal && <SceneGoalBanner goal={sceneGoal} mission={capabilityCheckTask?.mission} />}
        <Stepper currentStep={currentStep} />
      </div>

      <div ref={stepPanelRef} className="panel today-step-panel">
        {isHydrating ? (
          <section className="panel-skeleton" aria-busy="true">
            <h3>Loading today...</h3>
            <div className="skeleton-lines" aria-hidden="true">
              <span />
              <span />
              <span />
            </div>
          </section>
        ) : (
          <>
            {currentStep === 'drills' && skillLesson && isSkillPilotAvailable && <SkillPilotPanel lesson={skillLesson} repository={repository} />}
            {currentStep === 'mastery-review' && (
              <div className="mastery-stack">
                <MasteryReviewPanel
                  course={course}
                  repository={repository}
                  hideWhenEmpty={Boolean(capabilityCheckTask)}
                  onChange={() => {
                    void refreshMasteryReviewCompletion();
                    onProgressChange?.();
                  }}
                />
                {day.id === orderedDayIds[0] && capabilityCheckTask && !isCapabilityCheckComplete && onOpenStarterStory && (
                  <aside className="starter-story-callout" aria-label="Beginner story warm-up">
                    <div className="starter-story-copy">
                      <p className="eyebrow">New to English?</p>
                      <p>Warm up with a 1-minute illustrated audio story before writing full sentences.</p>
                      {showChineseHelp && (
                        <p lang="zh" className="muted">
                          刚开始学英语觉得直接写句子有难度？可以先听读一本 1 分钟有声小绘本找找语感。
                        </p>
                      )}
                    </div>
                    <Button variant="secondary" type="button" onClick={onOpenStarterStory}>
                      Read a 1-minute story first
                    </Button>
                  </aside>
                )}
                {capabilityCheckTask && (
                  <CapabilityCheckPanel
                    task={capabilityCheckTask}
                    repository={repository}
                    onCompletionChange={handleCapabilityCheckCompletion}
                  />
                )}
              </div>
            )}
            {currentStep === 'review' && (
              <section>
                <h3>Quick Review</h3>
                {previousDay && (reviewWords.length > 0 || reviewPatterns.length > 0) ? (
                  <>
                    <p>
                      Review Day {previousDay.dayNumber}: {previousDay.title}
                    </p>
                    {reviewWords.length > 0 && (
                      <WordCards
                        words={reviewWords}
                        showChineseHelp={showChineseHelp}
                        marks={reviewWordMarks}
                        onReview={(wordId) => {
                          const word = reviewWords.find((item) => item.id === wordId);
                          if (word) markReviewWord(word, 'review');
                        }}
                        onKnow={(wordId) => {
                          const word = reviewWords.find((item) => item.id === wordId);
                          if (word) markReviewWord(word, 'known');
                        }}
                      />
                    )}
                    {reviewPatterns.length > 0 && (
                      <PatternCards
                        patterns={reviewPatterns}
                        practicedPatternIds={reviewPracticedPatternIds}
                        onPractice={(patternId) => setReviewPracticedPatternIds((current) => new Set([...current, patternId]))}
                      />
                    )}
                  </>
                ) : (
                  <p>Day 1 has no review. Start with today&apos;s words.</p>
                )}
              </section>
            )}
            {currentStep === 'words' && (
              <WordCards
                words={words}
                showChineseHelp={showChineseHelp}
                marks={wordMarks}
                onReview={(wordId) => {
                  const word = words.find((item) => item.id === wordId);
                  if (word) markWord(word, 'review');
                }}
                onKnow={(wordId) => {
                  const word = words.find((item) => item.id === wordId);
                  if (word) markWord(word, 'known');
                }}
              />
            )}
            {currentStep === 'patterns' && (
              <PatternCards
                patterns={patterns}
                practicedPatternIds={practicedPatternIds}
                onPractice={(patternId) => setPracticedPatternIds((current) => new Set([...current, patternId]))}
              />
            )}
            {currentStep === 'drills' && <ExerciseRenderer exercises={drillExercises} answers={drillAnswers} onAnswer={handleDrillAnswer} />}
            {currentStep === 'translate' && (
              <TranslationTask exercises={translationExercises} drafts={translationDrafts} onDraftChange={handleTranslationDraftChange} />
            )}
            {currentStep === 'scene-remix' &&
              (remixTask ? (
                <SceneRemixCard task={remixTask} title="Scene Remix" onSubmit={(result) => handleSceneRemixSubmit(remixTask, result)} />
              ) : (
                <section>
                  <h3>Scene Remix</h3>
                  <p>No scene remix task today.</p>
                </section>
              ))}
            {currentStep === 'picture' &&
              (pictureTask ? (
                <PictureDescribeStep
                  task={pictureTask}
                  value={pictureDescriptionDraft}
                  onChange={savePictureDescriptionDraft}
                  onChecked={handlePictureChecked}
                  onAddToReview={handleAddPictureReview}
                  isReviewAdded={hasActivePictureDescriptionReviewItem(activeReviewItems, pictureTask.id)}
                />
              ) : (
                <section>
                  <h3>Describe the picture</h3>
                  <p>No picture task today.</p>
                </section>
              ))}
            {currentStep === 'output' &&
              (sceneGoal && outputDraft.scene ? (
                <SceneOutputEditor goal={sceneGoal} value={outputDraft.scene} onChange={saveSceneOutputDraft} />
              ) : (
                <OutputTaskEditor task={day.outputTask} value={outputDraft} onChange={saveOutputDraft} />
              ))}
            {currentStep === 'done' && (
              <CompletionSummary
                day={day}
                output={outputDraft}
                reviewCount={dayReviewCount}
                nextDay={nextDay}
                onStartNextDay={startNextDay}
                learningReport={
                  dailyLearningReportState === 'error' ? (
                    <p role="alert">Learning report is unavailable today.</p>
                  ) : dailyLearningReportState === 'loaded' ? (
                    <DailyLearningReport
                      insight={dailyLearningReport}
                      course={course}
                      repository={repository}
                      onPracticeChange={() => void refreshDailyLearningReport()}
                    />
                  ) : undefined
                }
              />
            )}
          </>
        )}
      </div>

      {(hasMasterySeedingError || (!isHydrating && !currentGate.isComplete) || hasStickyNext) && (
        <div className="today-action-footer">
          {hasMasterySeedingError && <p role="alert">Mastery review could not be updated. You can continue with today&apos;s lesson.</p>}

          {!isHydrating && !currentGate.isComplete && (
            <div className="requirement-list" role="status">
              {currentGate.missingRequirements.map((requirement) => (
                <p key={requirement}>{requirement}</p>
              ))}
            </div>
          )}

          {hasStickyNext && (
            <Button variant="primary"
              type="button"
              className="sticky-next"
              onClick={moveNext}
              disabled={isHydrating || isAdvancing || !currentGate.isComplete}
              loading={isAdvancing} loadingLabel="Saving...">
              Continue
            </Button>
          )}
        </div>
      )}

      {currentStep === 'mastery-review' && allSceneGoals.length > 0 && sceneGoal && (
        <details className="panel today-scene-map-disclosure">
          <summary>
            <span>Course scene map</span>
            <span className="muted">{completedSceneIds.length} / {allSceneGoals.length} scenes completed</span>
          </summary>
          <SceneMap goals={allSceneGoals} completedSceneIds={completedSceneIds} currentSceneId={sceneGoal.id} />
        </details>
      )}
    </section>
  );
}
