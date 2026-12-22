import { TextField } from './ui/TextFields';
import { AnswerOption, Button } from './ui/Button';
import { useCallback, useEffect, useState } from 'react';
import type { Exercise } from '../domain/types';
import { checkExerciseAnswer, type ExerciseAnswer, type ExerciseResult } from '../domain/exercises';
import { isImeComposing, isTextEntryTarget } from '../utils/interaction';

function stringAnswer(answer: ExerciseAnswer | undefined): string {
  return typeof answer === 'string' ? answer : '';
}

function tokenAnswer(answer: ExerciseAnswer | undefined): string[] {
  return Array.isArray(answer) ? answer : [];
}

function tokenOccurrence(tokens: string[], token: string, index: number): number {
  return tokens.slice(0, index + 1).filter((item) => item === token).length;
}

function isTokenSelected(selectedTokens: string[], tokens: string[], token: string, index: number): boolean {
  return selectedTokens.filter((item) => item === token).length >= tokenOccurrence(tokens, token, index);
}

export function ExerciseRenderer({
  exercises,
  answers: controlledAnswers,
  onAnswer,
}: {
  exercises: Exercise[];
  answers?: Record<string, ExerciseAnswer | undefined>;
  onAnswer?: (exerciseId: string, answer: ExerciseAnswer, result: ExerciseResult) => void;
}) {
  const [localAnswers, setLocalAnswers] = useState<Record<string, ExerciseAnswer | undefined>>({});
  const [visibleReferences, setVisibleReferences] = useState<Record<string, boolean>>({});
  const drills = exercises.filter((exercise) => exercise.type !== 'translation');
  const answers = controlledAnswers ?? localAnswers;

  const setAnswer = useCallback((exercise: Exercise, answer: ExerciseAnswer) => {
    const result = checkExerciseAnswer(exercise, answer);
    if (!controlledAnswers) setLocalAnswers((current) => ({ ...current, [exercise.id]: answer }));
    onAnswer?.(exercise.id, answer, result);
  }, [controlledAnswers, onAnswer]);

  const choiceExercises = drills.filter((exercise): exercise is Extract<Exercise, { type: 'choice' }> => exercise.type === 'choice');
  const orderExercises = drills.filter((exercise): exercise is Extract<Exercise, { type: 'sentence_order' }> => exercise.type === 'sentence_order');

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (isImeComposing(event) || event.ctrlKey || event.altKey || event.metaKey || event.repeat) return;
      if (document.querySelector('[role="dialog"]')) return;
      if (isTextEntryTarget(event.target)) return;

      const focusedCard = event.target instanceof HTMLElement
        ? event.target.closest<HTMLElement>('[data-exercise-id]')
        : null;
      const focusedExerciseId = focusedCard?.dataset.exerciseId;

      if (['1', '2', '3', '4'].includes(event.key)) {
        const targetChoice = focusedExerciseId
          ? choiceExercises.find((item) => item.id === focusedExerciseId)
          : choiceExercises.length === 1
            ? choiceExercises[0]
            : undefined;
        if (!targetChoice) return;
        const option = targetChoice.options[Number(event.key) - 1];
        if (option !== undefined) {
          event.preventDefault();
          setAnswer(targetChoice, option);
        }
        return;
      }

      if (event.key === 'Backspace') {
        const targetOrder = focusedExerciseId
          ? orderExercises.find((item) => item.id === focusedExerciseId)
          : orderExercises.length === 1
            ? orderExercises[0]
            : undefined;
        if (!targetOrder) return;
        const selected = tokenAnswer(answers[targetOrder.id]);
        if (selected.length > 0) {
          event.preventDefault();
          setAnswer(targetOrder, selected.slice(0, -1));
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [answers, choiceExercises, orderExercises, setAnswer]);

  const showReference = (exerciseId: string) => {
    setVisibleReferences((current) => ({ ...current, [exerciseId]: true }));
  };

  return (
    <section className="exercise-list" aria-label="Drill exercises">
      {drills.map((exercise) => (
        <article className="exercise-card" key={exercise.id} data-exercise-id={exercise.id}>
          {exercise.type === 'choice' && (
            <>
              <h3>{exercise.prompt}</h3>
              <div className="option-list">
                {exercise.options.map((option) => (
                  <AnswerOption
                    type="button"
                    key={option}
                    selected={answers[exercise.id] === option}
                    result={checkExerciseAnswer(exercise, option) === 'correct' ? 'correct' : 'retry'}
                    onClick={() => setAnswer(exercise, option)}>
                    {option}
                  </AnswerOption>
                ))}
              </div>
              {answers[exercise.id] && (
                <p role="status">
                  {checkExerciseAnswer(exercise, answers[exercise.id] ?? '') === 'correct' ? 'Correct' : 'Try again'}
                </p>
              )}
            </>
          )}

          {exercise.type === 'fill_blank' && (
            <>
              <h3>{exercise.prompt}</h3>
              <TextField label="Fill in the blank"
                aria-label={exercise.prompt}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="done"
                value={stringAnswer(answers[exercise.id])}
                onChange={(event) => setAnswer(exercise, event.target.value)} />
              {answers[exercise.id] && (
                <p role="status">
                  {checkExerciseAnswer(exercise, stringAnswer(answers[exercise.id])) === 'correct'
                    ? 'Correct'
                    : 'Check the pattern and try again'}
                </p>
              )}
            </>
          )}

          {exercise.type === 'sentence_order' && (() => {
            const selectedTokens = tokenAnswer(answers[exercise.id]);
            const isCompleteAttempt = selectedTokens.length >= exercise.tokens.length;

            return (
              <>
                <h3>Put the words in order</h3>
                <div className="token-pool" role="group" aria-label="Word choices">
                  {exercise.tokens.map((token, index) => {
                    const isSelected = isTokenSelected(selectedTokens, exercise.tokens, token, index);

                    return (
                      <Button variant="secondary"
                        type="button"
                        key={`${exercise.id}-${token}-${index}`}
                        className={isSelected ? 'selected-order-token' : ''}
                        disabled={isSelected}
                        onClick={() => setAnswer(exercise, [...selectedTokens, token])}>
                        {token}
                      </Button>
                    );
                  })}
                </div>
                <div className="selected-sentence-box" aria-label="Selected sentence">
                  {selectedTokens.length === 0 ? (
                    <span className="muted">Tap words above to build the sentence.</span>
                  ) : (
                    <div className="selected-token-list">
                      {selectedTokens.map((token, selectedIndex) => (
                        <button
                          type="button"
                          key={`${exercise.id}-placed-${token}-${selectedIndex}`}
                          className="selected-token-chip"
                          aria-label={`Remove word ${token}`}
                          onClick={() =>
                            setAnswer(
                              exercise,
                              selectedTokens.filter((_, itemIndex) => itemIndex !== selectedIndex),
                            )
                          }
                        >
                          <span>{token}</span>
                          <span className="selected-token-remove" aria-hidden="true">×</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                {selectedTokens.length > 0 && !isCompleteAttempt && (
                  <p className="helper-text">
                    {selectedTokens.length} / {exercise.tokens.length} words placed · Tap a placed word to remove it
                  </p>
                )}
                {isCompleteAttempt && (
                  <p role="status">
                    {checkExerciseAnswer(exercise, selectedTokens) === 'correct' ? 'Correct' : 'Try again'}
                  </p>
                )}
                <div className="button-row">
                  {selectedTokens.length > 0 && (
                    <Button
                      variant="quiet"
                      type="button"
                      onClick={() => setAnswer(exercise, selectedTokens.slice(0, -1))}
                    >
                      Undo last word
                    </Button>
                  )}
                  <Button variant="secondary" type="button" onClick={() => setAnswer(exercise, [])}>
                    Clear sentence
                  </Button>
                  <Button variant="secondary" type="button" onClick={() => showReference(exercise.id)}>
                    Show sentence order reference
                  </Button>
                </div>
                {visibleReferences[exercise.id] && <p className="example">Answer: {exercise.finalSentence}</p>}
              </>
            );
          })()}

          {exercise.type === 'replacement' && (
            <>
              <h3>Make a sentence</h3>
              <p>{Object.values(exercise.slotValues).join(', ')}</p>
              <TextField label="Replacement answer"
                aria-label="Replacement answer"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="done"
                value={stringAnswer(answers[exercise.id])}
                onChange={(event) => setAnswer(exercise, event.target.value)} />
              <Button variant="secondary" type="button" onClick={() => showReference(exercise.id)}>
                Show replacement reference
              </Button>
              {answers[exercise.id] && <p role="status">Answer saved</p>}
              {visibleReferences[exercise.id] && <p className="example">Reference: {exercise.referenceAnswer}</p>}
            </>
          )}
        </article>
      ))}
    </section>
  );
}
