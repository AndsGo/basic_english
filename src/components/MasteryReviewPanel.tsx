import { TextField } from './ui/TextFields';
import { AnswerOption, Button } from './ui/Button';
import { useCallback, useEffect, useState } from 'react';
import { applyMasteryAnswer, selectDueMasteryProgress, toLocalDateString, type MasteryProgress } from '../domain/mastery';
import { buildMasteryQuestion, type MasteryQuestion } from '../domain/masteryQuestions';
import type { Course } from '../domain/types';
import type { ProgressRepository } from '../storage/progressRepository';
import { isImeComposing, isInteractiveControlTarget, isTextEntryTarget } from '../utils/interaction';

type ScheduledQuestion = {
  progress: MasteryProgress;
  question: MasteryQuestion;
};

const defaultNow = () => new Date();

function answersMatch(question: MasteryQuestion, answer: string | string[]): boolean {
  if (Array.isArray(question.correctAnswer)) {
    return Array.isArray(answer) && answer.length === question.correctAnswer.length && answer.every((token, index) => token === question.correctAnswer[index]);
  }
  return typeof answer === 'string' && answer.trim().toLowerCase() === question.correctAnswer.toLowerCase();
}

export interface MasteryReviewStatus {
  loading: boolean;
  dueCount: number;
  completedCount: number;
  hasError: boolean;
}

export function MasteryReviewPanel({
  course,
  repository,
  now = defaultNow,
  hideWhenEmpty = false,
  hideEmptyState = false,
  onStatusChange,
  onChange,
}: {
  course: Course;
  repository: ProgressRepository;
  now?: () => Date;
  hideWhenEmpty?: boolean;
  hideEmptyState?: boolean;
  onStatusChange?: (status: MasteryReviewStatus) => void;
  onChange?: () => void;
}) {
  const [questions, setQuestions] = useState<ScheduledQuestion[]>([]);
  const [position, setPosition] = useState(0);
  const [completedCount, setCompletedCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [answered, setAnswered] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [textAnswer, setTextAnswer] = useState('');
  const [orderedAnswer, setOrderedAnswer] = useState<number[]>([]);

  useEffect(() => {
    let isMounted = true;

    async function loadQuestions() {
      try {
        const current = now();
        const localDate = toLocalDateString(current);
        const [records, session] = await Promise.all([
          repository.listMasteryProgress(),
          repository.getMasteryReviewSession(localDate),
        ]);
        const completedProgressIds = session?.completedProgressIds ?? [];
        const due = selectDueMasteryProgress(records, {
          now: current.toISOString(),
          completedProgressIds,
          limit: Math.max(0, 8 - completedProgressIds.length),
        });
        const scheduled = due.map((progress) => ({ progress, question: buildMasteryQuestion(progress, course) }));
        if (!isMounted) return;
        setQuestions(scheduled);
        setPosition(0);
        setCompletedCount(completedProgressIds.length);
        setLoadError(false);
      } catch {
        if (!isMounted) return;
        setQuestions([]);
        setLoadError(true);
      } finally {
        if (isMounted) setLoading(false);
      }
    }

    void loadQuestions();
    return () => {
      isMounted = false;
    };
  }, [course, now, repository]);

  const scheduled = questions[position];
  const question = scheduled?.question;

  useEffect(() => {
    onStatusChange?.({
      loading,
      dueCount: Math.max(0, questions.length - position),
      completedCount,
      hasError: loadError,
    });
  }, [completedCount, loadError, loading, onStatusChange, position, questions.length]);

  const submitAnswer = useCallback(async (answer: string | string[]) => {
    if (!scheduled || saving || answered) return;
    if (typeof answer === 'string') setTextAnswer(answer);

    const current = now();
    const correct = answersMatch(scheduled.question, answer);
    const updatedProgress = applyMasteryAnswer(scheduled.progress, { correct, now: current.toISOString() });
    const localDate = toLocalDateString(current);
    setSaving(true);
    setSaveError(false);

    try {
      const existingSession = await repository.getMasteryReviewSession(localDate);
      const incorrectProgressIds = Array.from(
        new Set([
          ...(existingSession?.incorrectProgressIds ?? []),
          ...(correct ? [] : [scheduled.progress.id]),
        ]),
      );
      const updatedSession = {
        id: `mastery-session-${localDate}`,
        localDate,
        completedProgressIds: Array.from(new Set([...(existingSession?.completedProgressIds ?? []), scheduled.progress.id])),
        ...(existingSession?.incorrectProgressIds || !correct ? { incorrectProgressIds } : {}),
        updatedAt: current.toISOString(),
      };
      if (!repository.saveMasteryReviewResult) throw new Error('Atomic mastery persistence is unavailable.');
      await repository.saveMasteryReviewResult(updatedProgress, updatedSession);
      setCompletedCount(updatedSession.completedProgressIds.length);
      setAnswered(true);
      setFeedback(correct ? 'Correct. Well done.' : `Not quite. Correct answer: ${scheduled.question.correctAnswerText} ${scheduled.question.explanation}`);
      onChange?.();
    } catch {
      setSaveError(true);
    } finally {
      setSaving(false);
    }
  }, [answered, now, onChange, repository, saving, scheduled]);

  const continueToNext = useCallback(() => {
    setPosition((current) => current + 1);
    setAnswered(false);
    setFeedback(null);
    setTextAnswer('');
    setOrderedAnswer([]);
  }, []);

  useEffect(() => {
    if (loading || loadError || !question) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (isImeComposing(event) || event.ctrlKey || event.altKey || event.metaKey || event.repeat) return;
      if (document.querySelector('[role="dialog"]')) return;
      if (isTextEntryTarget(event.target)) return;

      if (answered && event.key === 'Enter' && !isInteractiveControlTarget(event.target)) {
        event.preventDefault();
        continueToNext();
        return;
      }

      if (!saving && !answered && question.options && ['1', '2', '3', '4'].includes(event.key)) {
        const option = question.options[Number(event.key) - 1];
        if (option !== undefined) {
          event.preventDefault();
          void submitAnswer(option);
        }
        return;
      }

      if (!saving && !answered && question.kind === 'pattern_sentence_order' && event.key === 'Backspace' && orderedAnswer.length > 0) {
        event.preventDefault();
        setOrderedAnswer((current) => current.slice(0, -1));
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [answered, continueToNext, loadError, loading, orderedAnswer.length, question, saving, submitAnswer]);

  if (loading) {
    return <section className="mastery-review-panel" aria-busy="true" />;
  }

  if (loadError) {
    return (
      <section className="mastery-review-panel">
        <h2>Mastery review</h2>
        <p role="alert">Mastery review could not be loaded.</p>
      </section>
    );
  }

  if (!question) {
    if (hideEmptyState || (hideWhenEmpty && completedCount === 0)) {
      return null;
    }
    return (
      <section className="mastery-review-panel mastery-review-panel--empty">
        <h2>Mastery review</h2>
        <p className="mastery-review-completed">Completed {completedCount} of 8</p>
        <p className="mastery-review-empty-note">No mastery review due today.</p>
      </section>
    );
  }

  const controlsDisabled = saving || answered;

  return (
    <section className="mastery-review-panel">
      <h2>Mastery review</h2>
      <p className="mastery-review-completed">Completed {completedCount} of 8</p>
      <p className="mastery-review-count">Question {position + 1} of {questions.length}</p>
      <article className="mastery-review-question">
        <p>{question.prompt}</p>
        {question.options && (
          <div className="mastery-review-options">
            {question.options.map((option) => (
              <AnswerOption key={option} type="button" selected={textAnswer === option} result={answered ? (answersMatch(question, textAnswer) ? 'correct' : 'retry') : undefined} disabled={controlsDisabled} onClick={() => void submitAnswer(option)}>
                {option}
              </AnswerOption>
            ))}
          </div>
        )}
        {question.kind === 'pattern_fill_blank' && (
          <form className="mastery-review-answer" onSubmit={(event) => {
            event.preventDefault();
            void submitAnswer(textAnswer);
          }}>
            <TextField label="Your answer" id={`mastery-answer-${question.id}`} autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="done" value={textAnswer} disabled={controlsDisabled} onChange={(event) => setTextAnswer(event.target.value)} />
            <Button variant="primary" type="submit" loading={saving} loadingLabel="Saving..." disabled={controlsDisabled || !textAnswer.trim()}>Submit answer</Button>
          </form>
        )}
        {question.kind === 'pattern_sentence_order' && question.tokens && (
          <div className="mastery-review-order">
            <div className="selected-sentence-box" aria-label="Selected sentence">
              {orderedAnswer.length === 0 ? (
                <span className="muted">Tap words below to build the sentence.</span>
              ) : (
                <div className="selected-token-list">
                  {orderedAnswer.map((tokenIndex, placedPos) => {
                    const token = question.tokens?.[tokenIndex] ?? '';
                    return (
                      <button
                        type="button"
                        key={`placed-${tokenIndex}-${placedPos}`}
                        className="selected-token-chip"
                        disabled={controlsDisabled}
                        aria-label={`Remove word ${token}`}
                        onClick={() => setOrderedAnswer((current) => current.filter((_, idx) => idx !== placedPos))}
                      >
                        <span>{token}</span>
                        <span className="selected-token-remove" aria-hidden="true">×</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            <div className="token-pool mastery-review-options">
              {question.tokens.map((token, index) => (
                <Button variant="secondary" key={`${token}-${index}`} type="button" disabled={controlsDisabled || orderedAnswer.includes(index)} onClick={() => setOrderedAnswer((current) => [...current, index])}>
                  {token}
                </Button>
              ))}
            </div>
            <div className="button-row">
              {orderedAnswer.length > 0 && !controlsDisabled && (
                <Button variant="quiet" type="button" onClick={() => setOrderedAnswer((current) => current.slice(0, -1))}>
                  Undo last word
                </Button>
              )}
              <Button variant="primary" type="button" disabled={controlsDisabled || orderedAnswer.length !== question.tokens.length} onClick={() => void submitAnswer(orderedAnswer.map((index) => question.tokens![index]))}>
                Submit answer
              </Button>
            </div>
          </div>
        )}
      </article>
      {saveError && <p role="alert">Mastery review could not be saved.</p>}
      {feedback && <p className="mastery-review-feedback" role="status">{feedback}</p>}
      {answered && (
        <Button variant="primary" type="button" className="mastery-review-continue" onClick={continueToNext}>
          {position + 1 === questions.length ? 'Finish' : 'Next question'}
        </Button>
      )}
    </section>
  );
}
