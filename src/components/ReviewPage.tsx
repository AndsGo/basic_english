import { Button } from './ui/Button';
import { useCallback, useEffect, useState } from 'react';
import {
  REVIEW_INTERVAL_DAYS,
  rescheduleReviewItem,
  resolveReviewItem,
  selectDueReviewItems,
  type ReviewItem,
} from '../domain/review';
import type { Course, SceneRemixTask } from '../domain/types';
import type { ProgressRepository } from '../storage/progressRepository';
import { MasteryReviewPanel, type MasteryReviewStatus } from './MasteryReviewPanel';
import { PictureDescriptionReviewCard } from './PictureDescriptionReviewCard';
import { SceneRemixCard, type SceneRemixSubmitResult } from './SceneRemixCard';
import { selectDueCapabilityAttempts, type CapabilityCheckAttempt } from '../domain/capabilityCheck';
import { capabilityChecksByDayId } from '../content/capabilityChecks';
import { CapabilityCheckPanel } from './CapabilityCheckPanel';

const REVIEW_TYPE_LABELS: Record<ReviewItem['type'], string> = {
  word: 'Word',
  pattern: 'Sentence pattern',
  exercise: 'Practice drill',
  translation: 'Translation',
  output: 'Daily expression',
  scene_remix: 'Scene remix',
  picture_description: 'Picture description',
};

function formatReviewSourceLabel(sourceDayId: string): string {
  if (sourceDayId === 'words-page' || sourceDayId === 'words-practice') {
    return 'Words practice';
  }
  const dayMatch = /^day-(\d+)$/.exec(sourceDayId);
  if (dayMatch) {
    return `Day ${Number(dayMatch[1])}`;
  }
  return sourceDayId.replace(/[_-]+/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function formatReviewItemEyebrow(item: Pick<ReviewItem, 'type' | 'sourceDayId'>): string {
  const typeLabel = REVIEW_TYPE_LABELS[item.type] ?? item.type.replace(/[_-]+/g, ' ');
  const sourceLabel = formatReviewSourceLabel(item.sourceDayId);
  return `${typeLabel} · ${sourceLabel}`;
}

function makeSceneRemixTaskFromReviewItem(item: ReviewItem): SceneRemixTask {
  return {
    id: item.taskId ?? item.id,
    type: 'replace',
    prompt: item.prompt,
    source: item.source,
    referenceAnswers: item.referenceAnswer ? [item.referenceAnswer] : [],
  };
}

function makeSceneRemixReviewAttemptId(dayId: string, taskId: string, now: string): string {
  return `scene-remix-review-attempt-${dayId}-${taskId}-${now}`;
}

export function ReviewPage({
  course,
  repository,
  onStartToday,
  onReviewChange,
}: {
  course: Course;
  repository: ProgressRepository;
  onStartToday?: () => void;
  onReviewChange?: () => void;
}) {
  const [items, setItems] = useState<ReviewItem[]>([]);
  const [itemsLoading, setItemsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [capabilityAttempts, setCapabilityAttempts] = useState<CapabilityCheckAttempt[]>([]);
  const [masteryStatus, setMasteryStatus] = useState<MasteryReviewStatus>({
    loading: true,
    dueCount: 0,
    completedCount: 0,
    hasError: false,
  });

  const loadItems = useCallback(async () => {
    try {
      const [reviewItems, attempts] = await Promise.all([
        repository.listReviewItems('active'),
        repository.listCapabilityCheckAttempts?.() ?? Promise.resolve([]),
      ]);
      setItems(reviewItems);
      setCapabilityAttempts(attempts);
      setLoadError(false);
    } catch {
      setItems([]);
      setCapabilityAttempts([]);
      setLoadError(true);
    } finally {
      setItemsLoading(false);
    }
  }, [repository]);

  useEffect(() => {
    let isMounted = true;
    setItemsLoading(true);

    async function loadActiveItems() {
      try {
        const [activeItems, attempts] = await Promise.all([
          repository.listReviewItems('active'),
          repository.listCapabilityCheckAttempts?.() ?? Promise.resolve([]),
        ]);
        if (!isMounted) return;
        setItems(activeItems);
        setCapabilityAttempts(attempts);
        setLoadError(false);
      } catch {
        if (!isMounted) return;
        setItems([]);
        setLoadError(true);
      } finally {
        if (isMounted) setItemsLoading(false);
      }
    }

    void loadActiveItems();

    return () => {
      isMounted = false;
    };
  }, [repository]);

  const markKnown = async (item: ReviewItem) => {
    await repository.saveReviewItem(resolveReviewItem(item, new Date().toISOString()));
    await loadItems();
    onReviewChange?.();
  };

  const reviewAgain = async (item: ReviewItem) => {
    const now = new Date().toISOString();
    const days = REVIEW_INTERVAL_DAYS[Math.min(item.reviewStage ?? 0, REVIEW_INTERVAL_DAYS.length - 1)];
    await repository.saveReviewItem(rescheduleReviewItem(item, now));
    setFeedback(`Saved for later — back in ${days} day${days === 1 ? '' : 's'}.`);
    await loadItems();
    onReviewChange?.();
  };

  const markSceneRemix = async (item: ReviewItem, result: SceneRemixSubmitResult) => {
    const now = new Date().toISOString();
    const taskId = item.taskId ?? item.id;
    await repository.saveSceneRemixAttempt({
      id: makeSceneRemixReviewAttemptId(item.sourceDayId, taskId, now),
      dayId: item.sourceDayId,
      taskId,
      userAnswer: result.userAnswer,
      selfMark: result.selfMark,
      createdAt: now,
    });

    if (result.selfMark === 'close') {
      await repository.saveReviewItem(resolveReviewItem(item, now));
    } else {
      await repository.saveReviewItem({
        ...item,
        userAnswer: result.userAnswer,
        status: 'active',
        updatedAt: now,
      });
    }
    await loadItems();
    onReviewChange?.();
  };

  const dueItems = selectDueReviewItems(items, new Date().toISOString());
  const dueCapabilityAttempts = selectDueCapabilityAttempts(capabilityAttempts, new Date().toISOString());
  const dueCapabilityTasks = dueCapabilityAttempts
    .map((attempt) => capabilityChecksByDayId[attempt.dayId])
    .filter((task) => Boolean(task));

  const handleCapabilityChange = useCallback((isComplete: boolean) => {
    if (!isComplete) return;
    void loadItems();
    onReviewChange?.();
  }, [loadItems, onReviewChange]);

  const handleMasteryStatusChange = useCallback((status: MasteryReviewStatus) => {
    setMasteryStatus((prev) => {
      if (
        prev.loading === status.loading &&
        prev.dueCount === status.dueCount &&
        prev.completedCount === status.completedCount &&
        prev.hasError === status.hasError
      ) {
        return prev;
      }
      return status;
    });
  }, []);

  const hasMasterySection = masteryStatus.loading || masteryStatus.hasError || masteryStatus.dueCount > 0;
  const hasCapabilitySection = Boolean(
    repository.listCapabilityCheckAttempts && repository.saveCapabilityCheckAttempt && dueCapabilityTasks.length > 0,
  );
  const hasPracticeSection = loadError || dueItems.length > 0;
  const isAllEmpty = !itemsLoading && !masteryStatus.loading && !hasMasterySection && !hasCapabilitySection && !hasPracticeSection;

  return (
    <section className="panel review-page">
      <p className="eyebrow">Keep familiar words close</p>
      <h2>Review today</h2>
      {feedback && (
        <p className="selection-status" role="status">
          {feedback}
        </p>
      )}

      <section aria-label="Mastery review" hidden={!hasMasterySection}>
        <MasteryReviewPanel
          course={course}
          repository={repository}
          hideEmptyState
          onStatusChange={handleMasteryStatusChange}
          onChange={onReviewChange}
        />
      </section>

      {hasCapabilitySection && (
        <section className="capability-review" aria-label="Capability checks">
          <div className="section-header">
            <h2>Capability checks</h2>
            <span className="muted">{dueCapabilityTasks.length} due</span>
          </div>
          <div className="capability-review-list">
            {dueCapabilityTasks.map((task) => (
              <CapabilityCheckPanel
                key={task.id}
                task={task}
                repository={repository}
                practiceMode
                onCompletionChange={handleCapabilityChange}
              />
            ))}
          </div>
        </section>
      )}

      {hasPracticeSection && (
        <section aria-label="Practice again">
          <h2>Practice again</h2>
          {loadError && <p role="alert">Review items could not be loaded.</p>}
          {dueItems.length > 0 && (
            <>
              <p>
                {dueItems.length} {dueItems.length === 1 ? 'item' : 'items'} to review
              </p>
              <div className="review-list">
                {dueItems.map((item) =>
                  item.type === 'scene_remix' ? (
                    <SceneRemixCard
                      key={item.id}
                      title="Review Scene Remix"
                      task={makeSceneRemixTaskFromReviewItem(item)}
                      initialAnswer=""
                      onSubmit={(result) => markSceneRemix(item, result)}
                    />
                  ) : item.type === 'picture_description' ? (
                    <PictureDescriptionReviewCard
                      key={item.id}
                      item={item}
                      onKnown={() => markKnown(item)}
                      onReviewAgain={() => reviewAgain(item)}
                    />
                  ) : (
                    <article className="review-card" key={item.id}>
                      <p className="eyebrow">{formatReviewItemEyebrow(item)}</p>
                      <h3>{item.prompt}</h3>
                      {item.userAnswer && <p>User answer: {item.userAnswer}</p>}
                      {item.referenceAnswer && <p>Reference answer: {item.referenceAnswer}</p>}
                      <div className="button-row">
                        <Button variant="primary" type="button" onClick={() => void markKnown(item)}>
                          I know this
                        </Button>
                        <Button variant="secondary" type="button" onClick={() => void reviewAgain(item)}>
                          Review again
                        </Button>
                      </div>
                    </article>
                  ),
                )}
              </div>
            </>
          )}
        </section>
      )}

      {isAllEmpty && (
        <div className="review-empty-state">
          <p>No review is due now.</p>
          {masteryStatus.completedCount > 0 && (
            <p className="muted">
              Completed {masteryStatus.completedCount} mastery{' '}
              {masteryStatus.completedCount === 1 ? 'check' : 'checks'} today.
            </p>
          )}
          {onStartToday && (
            <Button variant="primary" type="button" onClick={onStartToday}>
              Start today
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
