import { Button } from './ui/Button';
import { RadioGroup, Switch } from './ui/SelectionControls';
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { getCapabilityStates, getScenarioCapabilityMasteryState } from '../domain/capabilities';
import type { MasteryProgress, ScenarioMasteryState } from '../domain/mastery';
import type { DayProgress } from '../domain/progress';
import type { ReviewItem } from '../domain/review';
import { getCompletedSceneIds } from '../domain/sceneOutput';
import type { Course, PictureDescribeTask, ScenarioCapability, SceneGoal } from '../domain/types';
import { useOptionalSpeech } from '../speech/SpeechProvider';
import type { SpeechLanguage, SpeechRate } from '../speech/speechService';
import type { ThemePreference } from '../theme';
import type {
  PictureDescription,
  ProgressRepository,
  StudyActivity,
  UserOutput,
} from '../storage/progressRepository';
import { SceneMap } from './SceneMap';
import { SpeechButton } from './SpeechButton';
import { getLatestCapabilityAttempts, type CapabilityCheckAttempt } from '../domain/capabilityCheck';
import { capabilityChecksByDayId, type CapabilityCheckTask } from '../content/capabilityChecks';
import { loadStoryProgress } from '../storage/storyProgress';
import {
  exportLearningBackup,
  importLearningBackup,
  LearningBackupError,
  serializeLearningBackup,
  type LearningPreferencesSnapshot,
} from '../storage/learningBackup';
import { toLocalDateString } from '../domain/mastery';

const DEFAULT_TOTAL_DAY_COUNT = 7;
const VOICE_PREVIEW_ID = 'me-settings-voice-preview';
const VOICE_PREVIEW_TEXT = 'My name is Anna. I am from China. I am a student.';

type MeViewMode = 'all' | 'progress' | 'settings';
type ExpressionFilter = 'all' | 'story' | 'picture' | 'lesson';

function getCurrentStreakDays(activities: StudyActivity[]) {
  const dates = Array.from(new Set(activities.map((activity) => activity.localDate))).sort();
  if (dates.length === 0) return 0;

  let streak = 1;
  for (let index = dates.length - 1; index > 0; index -= 1) {
    const current = new Date(`${dates[index]}T00:00:00`).getTime();
    const previous = new Date(`${dates[index - 1]}T00:00:00`).getTime();
    if (current - previous !== 24 * 60 * 60 * 1000) break;
    streak += 1;
  }

  return streak;
}

function isCompletedDay(day: DayProgress) {
  return day.status === 'completed' || day.currentStep === 'done';
}

function formatDayId(dayId: string) {
  const dayNumber = Number(dayId.replace('day-', ''));
  return Number.isFinite(dayNumber) ? `Day ${dayNumber}` : dayId;
}

function formatScenarioMasteryStatus(status: ScenarioMasteryState['status']) {
  return {
    not_started: 'Not started',
    building: 'Building',
    ready: 'Ready',
    strong: 'Strong',
  }[status];
}

function getCapabilityNextAction(state: ScenarioMasteryState, missingDayIds: string[]) {
  if (missingDayIds.length > 0) return `Complete ${formatDayId(missingDayIds[0])}`;
  if (state.status === 'strong') return 'Keep it strong with future review.';

  const reviewCount = Math.max(0, state.totalCount - state.verifiedCount);
  return `Review ${reviewCount} item${reviewCount === 1 ? '' : 's'}`;
}

const capabilityChecksByCapabilityId: Record<string, CapabilityCheckTask> = Object.fromEntries(
  Object.values(capabilityChecksByDayId)
    .filter((task): task is CapabilityCheckTask => Boolean(task))
    .map((task) => [task.capabilityId, task]),
);

const capabilityResultLabel = {
  independent: 'Independent',
  'with-help': 'With help',
  'practice-again': 'Practice again',
} as const;

export function MePage({
  repository,
  course,
  scenarioCapabilities,
  sceneGoalsByDayId,
  pictureDescribeTasksByDayId = {},
  showChineseHelp = false,
  onShowChineseHelpChange,
  readingEnabled = true,
  onReadingEnabledChange,
  speechRate = 'normal',
  onSpeechRateChange,
  speechLanguage = 'en-US',
  onSpeechLanguageChange,
  themePreference = 'system',
  onThemePreferenceChange,
  onBackupImported,
  totalDayCount = DEFAULT_TOTAL_DAY_COUNT,
}: {
  repository: ProgressRepository;
  course: Course;
  scenarioCapabilities?: ScenarioCapability[];
  sceneGoalsByDayId?: Partial<Record<string, SceneGoal>>;
  pictureDescribeTasksByDayId?: Partial<Record<string, PictureDescribeTask>>;
  showChineseHelp?: boolean;
  onShowChineseHelpChange?: (showChineseHelp: boolean) => void;
  readingEnabled?: boolean;
  onReadingEnabledChange?: (readingEnabled: boolean) => void;
  speechRate?: SpeechRate;
  onSpeechRateChange?: (speechRate: SpeechRate) => void;
  speechLanguage?: SpeechLanguage;
  onSpeechLanguageChange?: (speechLanguage: SpeechLanguage) => void;
  themePreference?: ThemePreference;
  onThemePreferenceChange?: (themePreference: ThemePreference) => void;
  onBackupImported?: (preferences: LearningPreferencesSnapshot) => void;
  totalDayCount?: number;
}) {
  const optionalSpeech = useOptionalSpeech();
  const backupInputRef = useRef<HTMLInputElement | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [isExportingBackup, setIsExportingBackup] = useState(false);
  const [isImportingBackup, setIsImportingBackup] = useState(false);
  const [backupStatus, setBackupStatus] = useState<string | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<MeViewMode>('all');
  const [showAllCapabilities, setShowAllCapabilities] = useState(false);
  const [expressionFilter, setExpressionFilter] = useState<ExpressionFilter>('all');
  const [days, setDays] = useState<DayProgress[]>([]);
  const [outputs, setOutputs] = useState<UserOutput[]>([]);
  const [pictureDescriptions, setPictureDescriptions] = useState<PictureDescription[]>([]);
  const [reviewItems, setReviewItems] = useState<ReviewItem[]>([]);
  const [activities, setActivities] = useState<StudyActivity[]>([]);
  const [masteryProgress, setMasteryProgress] = useState<MasteryProgress[]>([]);
  const [capabilityAttempts, setCapabilityAttempts] = useState<CapabilityCheckAttempt[]>([]);
  const [loadError, setLoadError] = useState(false);
  const [hasLoadedProgress, setHasLoadedProgress] = useState(false);
  const [storySentences, setStorySentences] = useState<
    Array<{ id: string; title: string; wordId: string; sentence: string }>
  >([]);

  useEffect(() => {
    let active = true;
    void import('../content/wordStories').then(({ wordStories }) => {
      if (active) {
        setStorySentences(
          wordStories.flatMap((story) => {
            const sentence = loadStoryProgress(story.id).sentence;
            return sentence ? [{ id: story.id, title: story.title, wordId: story.wordId, sentence }] : [];
          }),
        );
      }
    });
    return () => {
      active = false;
    };
  }, [reloadNonce]);

  useEffect(() => {
    let isMounted = true;
    setHasLoadedProgress(false);

    async function loadProgress() {
      try {
        const [
          savedDays,
          savedOutputs,
          savedPictureDescriptions,
          activeReviewItems,
          savedActivities,
          savedMasteryProgress,
          savedCapabilityAttempts,
        ] = await Promise.all([
          repository.listDayProgress(),
          repository.listUserOutputs(),
          repository.listPictureDescriptions(),
          repository.listReviewItems('active'),
          repository.listStudyActivities(),
          repository.listMasteryProgress(),
          repository.listCapabilityCheckAttempts?.() ?? Promise.resolve([]),
        ]);

        if (!isMounted) return;
        setDays(savedDays);
        setOutputs(savedOutputs);
        setPictureDescriptions(savedPictureDescriptions);
        setReviewItems(activeReviewItems);
        setActivities(savedActivities);
        setMasteryProgress(savedMasteryProgress);
        setCapabilityAttempts(savedCapabilityAttempts);
        setLoadError(false);
        setHasLoadedProgress(true);
      } catch {
        if (!isMounted) return;
        setDays([]);
        setOutputs([]);
        setPictureDescriptions([]);
        setReviewItems([]);
        setActivities([]);
        setMasteryProgress([]);
        setCapabilityAttempts([]);
        setLoadError(true);
        setHasLoadedProgress(true);
      }
    }

    void loadProgress();

    return () => {
      isMounted = false;
    };
  }, [repository, reloadNonce]);

  const handleExportBackup = async () => {
    setIsExportingBackup(true);
    setBackupError(null);
    setBackupStatus(null);
    try {
      const snapshot = await exportLearningBackup(repository);
      const json = serializeLearningBackup(snapshot);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `basic-english-backup-${toLocalDateString(new Date())}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 0);
      setBackupStatus('Backup file downloaded.');
    } catch {
      setBackupError('Could not export backup. Please try again.');
    } finally {
      setIsExportingBackup(false);
    }
  };

  const handleImportFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setIsImportingBackup(true);
    setBackupError(null);
    setBackupStatus(null);
    try {
      const rawText = await file.text();
      const { snapshot, summary } = await importLearningBackup(repository, rawText);
      setReloadNonce((current) => current + 1);
      onBackupImported?.(snapshot.preferences);
      setBackupStatus(
        `Backup merged: ${summary.completedDayCount} completed day${summary.completedDayCount === 1 ? '' : 's'}, ` +
          `${summary.storyReadCount} stor${summary.storyReadCount === 1 ? 'y' : 'ies'} read, ` +
          `${summary.savedExpressionCount} saved expression${summary.savedExpressionCount === 1 ? '' : 's'}.`,
      );
    } catch (error) {
      setBackupError(
        error instanceof LearningBackupError
          ? error.message
          : 'Could not import backup. Your existing progress was not changed.',
      );
    } finally {
      setIsImportingBackup(false);
    }
  };

  const completedDayIds = useMemo(() => days.filter(isCompletedDay).map((day) => day.dayId), [days]);
  const completedDayCount = completedDayIds.length;
  const currentStreakDays = useMemo(() => getCurrentStreakDays(activities), [activities]);
  const hasSettings = Boolean(
    onShowChineseHelpChange ||
      onReadingEnabledChange ||
      onSpeechRateChange ||
      onSpeechLanguageChange ||
      onThemePreferenceChange,
  );
  const supportsCapabilityChecks = Boolean(repository.listCapabilityCheckAttempts);
  const hasUnifiedCapabilitiesSection = Boolean(scenarioCapabilities || supportsCapabilityChecks);

  const capabilityStates = useMemo(
    () =>
      scenarioCapabilities && hasLoadedProgress && !loadError
        ? getCapabilityStates(scenarioCapabilities, completedDayIds)
        : null,
    [completedDayIds, hasLoadedProgress, loadError, scenarioCapabilities],
  );

  const latestCapabilityAttempts = useMemo(
    () => getLatestCapabilityAttempts(capabilityAttempts),
    [capabilityAttempts],
  );
  const independentAttempts = useMemo(
    () => latestCapabilityAttempts.filter((attempt) => attempt.result === 'independent'),
    [latestCapabilityAttempts],
  );

  const unifiedCapabilities = useMemo(() => {
    if (!hasLoadedProgress || loadError) return [];
    const attemptByCapabilityId = new Map(
      latestCapabilityAttempts.map((attempt) => [attempt.capabilityId, attempt]),
    );
    const seenIds = new Set<string>();
    const nextTargetId = capabilityStates?.next?.id;

    const rows: Array<{
      id: string;
      title: string;
      checkTitle?: string;
      attempt?: CapabilityCheckAttempt;
      state?: ScenarioMasteryState;
      missingDayIds: string[];
      isUnlocked: boolean;
      isNextTarget: boolean;
    }> = [];

    for (const capability of scenarioCapabilities ?? []) {
      seenIds.add(capability.id);
      const attempt = attemptByCapabilityId.get(capability.id);
      const checkTask =
        (attempt ? capabilityChecksByDayId[attempt.dayId] : undefined) ??
        capabilityChecksByCapabilityId[capability.id];
      const missingDayIds = capability.unlockedByDayIds.filter((dayId) => !completedDayIds.includes(dayId));
      const state = getScenarioCapabilityMasteryState(
        course,
        capability,
        completedDayIds,
        masteryProgress,
      );
      rows.push({
        id: capability.id,
        title: capability.title,
        checkTitle: checkTask?.title,
        attempt,
        state,
        missingDayIds,
        isUnlocked: missingDayIds.length === 0,
        isNextTarget: capability.id === nextTargetId,
      });
    }

    for (const attempt of latestCapabilityAttempts) {
      if (seenIds.has(attempt.capabilityId)) continue;
      const checkTitle = capabilityChecksByDayId[attempt.dayId]?.title ?? attempt.capabilityId;
      rows.push({
        id: attempt.capabilityId,
        title: checkTitle,
        checkTitle,
        attempt,
        missingDayIds: [],
        isUnlocked: true,
        isNextTarget: false,
      });
    }

    return rows;
  }, [
    capabilityStates?.next?.id,
    completedDayIds,
    course,
    hasLoadedProgress,
    latestCapabilityAttempts,
    loadError,
    masteryProgress,
    scenarioCapabilities,
  ]);

  const focusedCapabilities = useMemo(
    () =>
      unifiedCapabilities.filter(
        (item) =>
          item.isUnlocked ||
          Boolean(item.attempt) ||
          Boolean(item.state && item.state.verifiedCount > 0) ||
          item.isNextTarget,
      ),
    [unifiedCapabilities],
  );
  const visibleCapabilities = showAllCapabilities ? unifiedCapabilities : focusedCapabilities;
  const hiddenCapabilityCount = Math.max(0, unifiedCapabilities.length - focusedCapabilities.length);

  const sceneGoals = sceneGoalsByDayId
    ? Object.values(sceneGoalsByDayId).filter((goal): goal is SceneGoal => Boolean(goal))
    : [];
  const completedSceneIds = getCompletedSceneIds(days, outputs);
  const checkedPictureDescriptions = useMemo(
    () => pictureDescriptions.filter((description) => Boolean(description.checkedAt)),
    [pictureDescriptions],
  );

  const expressionEntries = useMemo(() => {
    const storyEntries = storySentences.map((story) => ({
      key: `story-${story.id}`,
      kind: 'story' as const,
      sourceLabel: `Story · ${story.wordId}`,
      title: story.title,
      lines: [story.sentence],
      speakText: story.sentence,
      badge: undefined as string | undefined,
    }));

    const pictureEntries = checkedPictureDescriptions.map((description) => {
      const task = pictureDescribeTasksByDayId[description.dayId];
      return {
        key: `picture-${description.dayId}`,
        kind: 'picture' as const,
        sourceLabel: formatDayId(description.dayId),
        title: task?.title ?? description.taskId,
        lines: [description.text],
        speakText: description.text,
        badge: description.feedback?.status,
      };
    });

    const lessonEntries = outputs.flatMap((output) => {
      const sceneLines = output.scene
        ? [output.scene.sceneText.trim(), output.scene.dialogue.trim()].filter(Boolean)
        : [];
      const lines = sceneLines.length > 0 ? sceneLines : [output.text.trim()].filter(Boolean);
      if (lines.length === 0) return [];
      return [
        {
          key: `lesson-${output.dayId}`,
          kind: 'lesson' as const,
          sourceLabel: formatDayId(output.dayId),
          title: 'Lesson output',
          lines,
          speakText: lines.join(' '),
          badge: undefined as string | undefined,
        },
      ];
    });

    return [...storyEntries, ...pictureEntries, ...lessonEntries];
  }, [checkedPictureDescriptions, outputs, pictureDescribeTasksByDayId, storySentences]);

  const activeExpressionKinds = useMemo(
    () => new Set(expressionEntries.map((entry) => entry.kind)),
    [expressionEntries],
  );
  const filteredExpressions = useMemo(
    () =>
      expressionFilter === 'all'
        ? expressionEntries
        : expressionEntries.filter((entry) => entry.kind === expressionFilter),
    [expressionEntries, expressionFilter],
  );

  const effectiveLanguage: SpeechLanguage =
    speechLanguage === 'en-GB' || speechLanguage === 'en-AU' ? 'en-GB' : 'en-US';
  const showProgressSections = !hasSettings || viewMode !== 'settings';
  const showSettingsSection = hasSettings && viewMode !== 'progress';
  const isPreviewPlaying = optionalSpeech?.activeId === VOICE_PREVIEW_ID;

  return (
    <section className="panel me-page">
      <header className="me-header">
        <div>
          <p className="eyebrow">Your English, growing every day</p>
          <h2>My Progress</h2>
          {showChineseHelp && <p lang="zh" className="muted">查看学习积累与个人偏好设置。</p>}
        </div>
        {hasSettings && (
          <div className="segmented-control me-view-switch" role="group" aria-label="Me page view">
            <Button
              variant="secondary"
              type="button"
              aria-pressed={viewMode === 'all'}
              onClick={() => setViewMode('all')}
            >
              All
            </Button>
            <Button
              variant="secondary"
              type="button"
              aria-pressed={viewMode === 'progress'}
              onClick={() => setViewMode('progress')}
            >
              Progress
            </Button>
            <Button
              variant="secondary"
              type="button"
              aria-pressed={viewMode === 'settings'}
              onClick={() => setViewMode('settings')}
            >
              Settings
            </Button>
          </div>
        )}
      </header>

      {loadError && <p role="alert">Progress could not be loaded.</p>}

      {showProgressSections && (
        <>
          <div className="me-summary-grid" aria-label="Learning overview">
            <div className="me-stat-card">
              <p>
                <span>Completed days: {completedDayCount}</span> / {totalDayCount}
              </p>
              {showChineseHelp && <small lang="zh" className="muted">已完成天数</small>}
            </div>
            <div className="me-stat-card">
              <p>Current streak: {currentStreakDays} days</p>
              {showChineseHelp && <small lang="zh" className="muted">连续学习</small>}
            </div>
            <div className="me-stat-card">
              <p>Review items: {reviewItems.length}</p>
              {showChineseHelp && <small lang="zh" className="muted">待复习项</small>}
            </div>
          </div>

          {hasUnifiedCapabilitiesSection && !hasLoadedProgress && (
            <section className="capability-outcomes panel-skeleton" aria-busy="true">
              <h3>I Can Say</h3>
              <p className="muted">Loading capabilities...</p>
              <div className="skeleton-lines" aria-hidden="true">
                <span />
                <span />
              </div>
            </section>
          )}

          {hasUnifiedCapabilitiesSection && hasLoadedProgress && !loadError && (
            <section className="capability-outcomes">
              <div className="section-header">
                <h3>I Can Say</h3>
                {supportsCapabilityChecks ? (
                  <span className="muted">{independentAttempts.length} independent</span>
                ) : (
                  capabilityStates && (
                    <span className="muted">
                      {capabilityStates.unlocked.length} / {unifiedCapabilities.length} unlocked
                    </span>
                  )
                )}
              </div>
              {showChineseHelp && (
                <p lang="zh" className="muted">已解锁与通过检验的生活场景表达能力。</p>
              )}

              {visibleCapabilities.length === 0 ? (
                <p className="muted">
                  Complete a capability check without help to add a scene here.
                </p>
              ) : (
                <div className="capability-status-list">
                  {visibleCapabilities.map((item) => (
                    <article className="capability-status" key={item.id}>
                      <div className="me-capability-header">
                        <strong>{item.title}</strong>
                        {item.attempt && (
                          <span
                            className={`capability-result capability-result--${item.attempt.result}`}
                          >
                            {capabilityResultLabel[item.attempt.result]}
                          </span>
                        )}
                      </div>
                      {item.checkTitle && item.checkTitle !== item.title && (
                        <p className="muted">{item.checkTitle}</p>
                      )}
                      {item.state && (
                        <>
                          <p>
                            <span>{formatScenarioMasteryStatus(item.state.status)}</span> ·{' '}
                            <span>
                              Verified: {item.state.verifiedCount} / {item.state.totalCount}
                            </span>
                          </p>
                          <p className="capability-next-action">
                            {getCapabilityNextAction(item.state, item.missingDayIds)}
                          </p>
                        </>
                      )}
                    </article>
                  ))}
                </div>
              )}

              {hiddenCapabilityCount > 0 && (
                <Button
                  variant="secondary"
                  type="button"
                  onClick={() => setShowAllCapabilities((current) => !current)}
                >
                  {showAllCapabilities
                    ? 'Show current capabilities'
                    : `Show all ${unifiedCapabilities.length} capabilities`}
                </Button>
              )}
            </section>
          )}

          {hasLoadedProgress && !loadError && !hasUnifiedCapabilitiesSection && sceneGoals.length > 0 && (
            <SceneMap goals={sceneGoals} completedSceneIds={completedSceneIds} />
          )}

          <section className="me-expressions">
            <div className="section-header">
              <h3>My Expressions</h3>
              <span className="muted">{expressionEntries.length} saved</span>
            </div>
            {showChineseHelp && (
              <p lang="zh" className="muted">你在绘本造句、看图描述与每日课程中保存的英语表达。</p>
            )}

            {activeExpressionKinds.size > 1 && (
              <div className="segmented-control me-expression-filters" role="group" aria-label="Filter expressions">
                <Button
                  variant="secondary"
                  type="button"
                  aria-pressed={expressionFilter === 'all'}
                  onClick={() => setExpressionFilter('all')}
                >
                  All
                </Button>
                {activeExpressionKinds.has('story') && (
                  <Button
                    variant="secondary"
                    type="button"
                    aria-pressed={expressionFilter === 'story'}
                    onClick={() => setExpressionFilter('story')}
                  >
                    Stories
                  </Button>
                )}
                {activeExpressionKinds.has('picture') && (
                  <Button
                    variant="secondary"
                    type="button"
                    aria-pressed={expressionFilter === 'picture'}
                    onClick={() => setExpressionFilter('picture')}
                  >
                    Pictures
                  </Button>
                )}
                {activeExpressionKinds.has('lesson') && (
                  <Button
                    variant="secondary"
                    type="button"
                    aria-pressed={expressionFilter === 'lesson'}
                    onClick={() => setExpressionFilter('lesson')}
                  >
                    Lessons
                  </Button>
                )}
              </div>
            )}

            {filteredExpressions.length > 0 ? (
              <div className="output-list">
                {filteredExpressions.map((entry) => (
                  <article className="output-card" key={entry.key}>
                    <div className="me-expression-header">
                      <div>
                        <strong>{entry.title}</strong>
                        <small className="muted"> · {entry.sourceLabel}</small>
                      </div>
                      <div className="me-expression-actions">
                        {entry.badge && <span className="status-pill">{entry.badge}</span>}
                        {optionalSpeech && (
                          <SpeechButton
                            text={entry.speakText}
                            label={`Read expression ${entry.title} ${entry.sourceLabel}`}
                          />
                        )}
                      </div>
                    </div>
                    <div className="saved-output">
                      {entry.lines.map((line, idx) => (
                        <p key={`${entry.key}-${idx}`}>{line}</p>
                      ))}
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <p className="muted">
                No saved expressions yet. Save a story sentence, picture description, or lesson output to keep it here.
              </p>
            )}
          </section>
        </>
      )}

      {showSettingsSection && (
        <section className="settings-section" id="me-settings" aria-label="Settings">
          <div className="section-header">
            <h3>Settings</h3>
            {showChineseHelp && <span lang="zh" className="muted">学习与界面偏好</span>}
          </div>

          <div className="settings-card" aria-label="Language and reading help">
            <h4 className="settings-card-title">Reading &amp; Language Help</h4>
            {onShowChineseHelpChange && (
              <Switch
                label="Show Chinese help"
                hint="显示中文辅助说明"
                checked={showChineseHelp}
                onChange={(event) => onShowChineseHelpChange(event.target.checked)}
              />
            )}

            {onReadingEnabledChange && (
              <Switch
                label="Enable reading aloud"
                hint={showChineseHelp ? '开启英语语音朗读' : undefined}
                checked={readingEnabled}
                onChange={(event) => onReadingEnabledChange(event.target.checked)}
              />
            )}
          </div>

          {(onSpeechRateChange || onSpeechLanguageChange) && (
            <div className="settings-card settings-card--voice" aria-label="Voice options">
              {readingEnabled ? (
                <div className="settings-voice-expanded">
                  <h4 className="settings-card-title">Voice Options</h4>
                  {onSpeechRateChange && (
                    <RadioGroup
                      label="Voice speed"
                      name="speech-rate"
                      value={speechRate}
                      onValueChange={(value) => onSpeechRateChange(value as SpeechRate)}
                      options={[
                        { value: 'normal', label: 'Normal' },
                        { value: 'slow', label: 'Slow' },
                      ]}
                    />
                  )}

                  {onSpeechLanguageChange && (
                    <RadioGroup
                      label="Voice language"
                      name="speech-language"
                      value={effectiveLanguage}
                      onValueChange={(value) => onSpeechLanguageChange(value as SpeechLanguage)}
                      options={[
                        { value: 'en-US', label: 'American English' },
                        { value: 'en-GB', label: 'British English' },
                      ]}
                    />
                  )}

                  {optionalSpeech && optionalSpeech.isSupported && (
                    <div className="me-voice-preview">
                      <Button
                        variant="secondary"
                        type="button"
                        onClick={() =>
                          isPreviewPlaying
                            ? optionalSpeech.stop()
                            : optionalSpeech.speak(VOICE_PREVIEW_TEXT, VOICE_PREVIEW_ID, { restart: true })
                        }
                      >
                        {isPreviewPlaying ? 'Stop preview' : 'Preview voice'}
                      </Button>
                    </div>
                  )}
                </div>
              ) : (
                <details className="settings-voice-details">
                  <summary>
                    Voice options · {effectiveLanguage === 'en-GB' ? 'British English' : 'American English'} ·{' '}
                    {speechRate === 'slow' ? 'Slow' : 'Normal'}
                  </summary>
                  <div className="settings-voice-expanded">
                    {onSpeechRateChange && (
                      <RadioGroup
                        label="Voice speed"
                        name="speech-rate"
                        value={speechRate}
                        hint="Saved for when reading aloud is enabled."
                        onValueChange={(value) => onSpeechRateChange(value as SpeechRate)}
                        options={[
                          { value: 'normal', label: 'Normal' },
                          { value: 'slow', label: 'Slow' },
                        ]}
                      />
                    )}

                    {onSpeechLanguageChange && (
                      <RadioGroup
                        label="Voice language"
                        name="speech-language"
                        value={effectiveLanguage}
                        hint="Saved for when reading aloud is enabled."
                        onValueChange={(value) => onSpeechLanguageChange(value as SpeechLanguage)}
                        options={[
                          { value: 'en-US', label: 'American English' },
                          { value: 'en-GB', label: 'British English' },
                        ]}
                      />
                    )}
                  </div>
                </details>
              )}
            </div>
          )}

          <div className="settings-card" aria-label="Appearance and backup">
            <h4 className="settings-card-title">Appearance &amp; Backup</h4>
            {onThemePreferenceChange && (
              <RadioGroup
                label="Theme"
                name="theme"
                value={themePreference}
                onValueChange={(value) => onThemePreferenceChange(value as ThemePreference)}
                options={[
                  { value: 'system', label: 'System' },
                  { value: 'light', label: 'Light' },
                  { value: 'dark', label: 'Dark' },
                ]}
              />
            )}

            <div className="me-backup-box" aria-label="Learning backup">
              <div className="me-backup-copy">
                <h4>Data &amp; Backup</h4>
                <p className="muted">
                  Export your learning progress as a JSON file, or merge a backup from another device without losing existing records.
                </p>
                {showChineseHelp && (
                  <p lang="zh" className="muted">
                    将学习记录导出为本地备份文件，或导入合并其他设备的备份（保留较新进度，不会清空当前记录）。
                  </p>
                )}
              </div>
              <input
                ref={backupInputRef}
                type="file"
                accept="application/json,.json"
                className="sr-only"
                aria-label="Choose backup file"
                onChange={(event) => void handleImportFileChange(event)}
              />
              <div className="me-backup-actions">
                <Button
                  variant="secondary"
                  type="button"
                  loading={isExportingBackup}
                  loadingLabel="Exporting..."
                  disabled={isImportingBackup}
                  onClick={() => void handleExportBackup()}
                >
                  Export backup
                </Button>
                <Button
                  variant="secondary"
                  type="button"
                  loading={isImportingBackup}
                  loadingLabel="Importing..."
                  disabled={isExportingBackup}
                  onClick={() => backupInputRef.current?.click()}
                >
                  Import backup
                </Button>
              </div>
              {backupStatus && (
                <p className="helper-text" role="status">
                  {backupStatus}
                </p>
              )}
              {backupError && (
                <p className="ui-field-error" role="alert">
                  {backupError}
                </p>
              )}
            </div>
          </div>
        </section>
      )}

      <footer className="me-oss-footer" aria-label="About and feedback">
        <p className="muted">
          Your progress stays on this device. Free &amp; open-source under the MIT License.
        </p>
        {showChineseHelp && (
          <p lang="zh" className="muted">
            学习记录仅保存在当前设备本地 · MIT 开源免费项目。
          </p>
        )}
        <div className="me-oss-links">
          <a
            href="https://github.com/AndsGo/basic_english"
            target="_blank"
            rel="noopener noreferrer"
          >
            GitHub Repository
          </a>
          <span aria-hidden="true">·</span>
          <a
            href="https://github.com/AndsGo/basic_english/issues/new/choose"
            target="_blank"
            rel="noopener noreferrer"
          >
            Report feedback
          </a>
        </div>
      </footer>
    </section>
  );
}
