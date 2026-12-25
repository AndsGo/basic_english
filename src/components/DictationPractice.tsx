import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import { Button } from './ui/Button';
import { TextArea, TextField } from './ui/TextFields';
import { useSpeech } from '../speech/SpeechProvider';
import {
  createDictationSession, createDictationRetry, diffDictationCharacters, diffDictationWords, getDictationLengthHint,
  getNextDictationBatch, nextDictationItem, revealDictationAnswer, skipDictationItem, submitDictationAnswer,
  summarizeDictation, updateDictationDraft, normalizeDictationAnswer,
  type DictationItem, type DictationOutcome, type DictationSession,
} from '../domain/dictation';
import { loadDictationProgress, saveDictationProgress } from '../storage/dictationProgress';
import { isImeComposing, isInteractiveControlTarget, isTextEntryTarget } from '../utils/interaction';

export interface DictationCompletionRoundAction {
  label: string;
  eyebrow?: string;
  onSelect: () => void;
  isEndRestart?: boolean;
}

export interface DictationItemOutcomeEvent {
  itemId: string;
  outcome: DictationOutcome;
  draft: string;
  isRetryRound: boolean;
  sessionId: string;
}

function isEditableTextTarget(target: EventTarget | null): boolean {
  if (!isTextEntryTarget(target)) return false;
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
    return !target.readOnly && !target.disabled;
  }
  return true;
}

export function DictationPractice({ source, sourceId, title, items, startItems, showChineseHelp,
  onExit, onEnableSpeech, onBatchStart, onReviewMissed, onItemOutcome, onSessionComplete,
  autoPlayOnResume = false, forceFresh = false, batchSize = 10, enableBatchAdvance = false,
  nextRoundAction, completionEndMessage, renderTeaching, renderContext, renderPicture, exitLabel, completionAction,
}: {
  source: 'flashcards' | 'story'; sourceId: string; title?: string;
  items: DictationItem[]; startItems: DictationItem[]; showChineseHelp: boolean;
  onExit: () => void; onEnableSpeech?: () => void;
  onBatchStart?: (firstItemId: string) => void;
  onReviewMissed?: (missedItemIds: string[]) => Promise<void> | void;
  onItemOutcome?: (event: DictationItemOutcomeEvent) => void;
  onSessionComplete?: (session: DictationSession) => void;
  autoPlayOnResume?: boolean;
  forceFresh?: boolean;
  batchSize?: number;
  enableBatchAdvance?: boolean;
  nextRoundAction?: DictationCompletionRoundAction;
  completionEndMessage?: string;
  renderTeaching: (item: DictationItem) => ReactNode;
  renderContext?: (item: DictationItem) => ReactNode;
  renderPicture?: (item: DictationItem) => ReactNode;
  exitLabel?: string;
  completionAction?: ReactNode;
}) {
  const speech = useSpeech();
  const [init] = useState(() => {
    const loaded = loadDictationProgress(source, sourceId, items);
    const stored = loaded.status === 'ready' ? loaded.session : null;
    const initialSaveFailed = loaded.status === 'unavailable' || (loaded.status === 'ready' && loaded.unsaved === true);
    if (!forceFresh && (loaded.status === 'incompatible' || startItems.length === 0)) {
      return { loaded, initialSession: stored, started: false, mode: 'prompt' as const, initialSaveFailed };
    }
    if (startItems.length === 0) {
      return { loaded, initialSession: stored, started: false, mode: 'prompt' as const, initialSaveFailed };
    }
    if (!forceFresh && stored && !stored.completedAt) {
      const batchStartId = (stored.originalItemIds ?? stored.itemIds)[0];
      const hasStartConflict = source === 'flashcards' && batchStartId !== startItems[0].id;
      if (hasStartConflict) {
        return { loaded, initialSession: stored, started: false, mode: 'prompt' as const, initialSaveFailed };
      }
      return { loaded, initialSession: stored, started: true, mode: 'auto-resumed' as const, initialSaveFailed };
    }
    const fresh = createDictationSession({ source, sourceId, items: startItems });
    return { loaded, initialSession: fresh, started: true, mode: 'auto-started' as const, initialSaveFailed };
  });
  const loaded = init.loaded;
  const [session, setSession] = useState<DictationSession | null>(init.initialSession);
  const sessionRef = useRef(session);
  const [started, setStarted] = useState(init.started);
  const [saveFailed, setSaveFailed] = useState(init.initialSaveFailed);
  const [emptyError, setEmptyError] = useState(false);
  const [contextVisible, setContextVisible] = useState(false);
  const [missedReviewState, setMissedReviewState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const missedReviewBusy = useRef(false);
  const area = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const nextButton = useRef<HTMLButtonElement>(null);
  const primarySetupButton = useRef<HTMLButtonElement>(null);
  const primaryCompleteButton = useRef<HTMLButtonElement>(null);
  const returnContextButton = useRef<HTMLButtonElement>(null);
  const item = session ? items.find(entry => entry.id === session.itemIds[session.currentIndex]) : undefined;
  const nextItem = session ? items.find(entry => entry.id === session.itemIds[session.currentIndex + 1]) : undefined;
  const state = item && session ? session.items[item.id] : undefined;
  const audioId = `dictation-${source}-${sourceId}-${item?.id ?? 'start'}`;
  const exampleAudioId = `dictation-example-${source}-${sourceId}-${item?.id ?? 'start'}`;
  const complete = Boolean(session?.completedAt);
  const resolved = Boolean(state?.outcome);

  useEffect(() => {
    setMissedReviewState('idle');
    missedReviewBusy.current = false;
  }, [session?.sessionId]);

  const onItemOutcomeRef = useRef(onItemOutcome);
  onItemOutcomeRef.current = onItemOutcome;
  const onSessionCompleteRef = useRef(onSessionComplete);
  onSessionCompleteRef.current = onSessionComplete;

  const persist = useCallback((next: DictationSession) => {
    const prev = sessionRef.current;
    sessionRef.current = next;
    setSession(next);
    setSaveFailed(!saveDictationProgress(next));
    if (prev && prev.sessionId === next.sessionId) {
      const isRetryRound = Boolean(next.originalSummary);
      for (const id of next.itemIds) {
        const prevOutcome = prev.items[id]?.outcome ?? null;
        const nextOutcome = next.items[id]?.outcome ?? null;
        if (!prevOutcome && nextOutcome) {
          onItemOutcomeRef.current?.({
            itemId: id,
            outcome: nextOutcome,
            draft: next.items[id]?.draft ?? '',
            isRetryRound,
            sessionId: next.sessionId,
          });
        }
      }
      if (!prev.completedAt && next.completedAt) {
        onSessionCompleteRef.current?.(next);
      }
    }
  }, []);

  const play = useCallback((target: DictationItem | undefined, slow = false) => {
    if (target) speech.speak(target.text, `dictation-${source}-${sourceId}-${target.id}`, { restart: true, ...(slow ? { rate: 'slow' as const } : {}) });
  }, [source, sourceId, speech]);

  const playExample = useCallback((target: DictationItem | undefined) => {
    if (target?.exampleAudioText) {
      speech.speak(target.exampleAudioText, `dictation-example-${source}-${sourceId}-${target.id}`, { restart: true });
    }
  }, [source, sourceId, speech]);

  const focusAnswerInput = useCallback(() => {
    area.current?.querySelector<HTMLElement>('input, textarea')?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (init.mode === 'auto-started' && sessionRef.current) {
      setSaveFailed(!saveDictationProgress(sessionRef.current));
      if (startItems[0]) {
        onBatchStart?.(startItems[0].id);
        play(startItems[0]);
      }
    } else if (init.mode === 'auto-resumed' && sessionRef.current) {
      const batchStartId = (sessionRef.current.originalItemIds ?? sessionRef.current.itemIds)[0];
      if (batchStartId) onBatchStart?.(batchStartId);
      if (autoPlayOnResume) {
        const currentId = sessionRef.current.itemIds[sessionRef.current.currentIndex];
        if (!sessionRef.current.items[currentId]?.outcome) {
          play(items.find(entry => entry.id === currentId));
        }
      }
    }
    return () => speech.stop();
    // Auto-start or auto-resume once on mount and always stop speech on unmount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!started) {
      if (startItems[0]) speech.prefetch(startItems[0].text);
      return;
    }
    if (!complete && nextItem) {
      speech.prefetch(nextItem.text);
    }
  }, [complete, nextItem, speech, startItems, started]);

  useEffect(() => {
    if (!started) {
      if (primarySetupButton.current && !primarySetupButton.current.disabled) {
        primarySetupButton.current.focus({ preventScroll: true });
      } else {
        heading.current?.focus({ preventScroll: true });
      }
    } else if (complete) {
      if (primaryCompleteButton.current && !primaryCompleteButton.current.disabled) {
        primaryCompleteButton.current.focus({ preventScroll: true });
      } else {
        heading.current?.focus({ preventScroll: true });
      }
    } else if (contextVisible) {
      returnContextButton.current?.focus({ preventScroll: true });
    } else if (!resolved) {
      focusAnswerInput();
    } else {
      nextButton.current?.focus({ preventScroll: true });
    }
  }, [started, session?.sessionId, session?.currentIndex, complete, contextVisible, resolved, focusAnswerInput]);

  const start = useCallback(() => {
    if (!startItems.length) return;
    const next = createDictationSession({ source, sourceId, items: startItems });
    persist(next);
    setStarted(true);
    setEmptyError(false);
    onBatchStart?.(startItems[0].id);
    play(startItems[0]);
  }, [onBatchStart, persist, play, source, sourceId, startItems]);

  const advance = useCallback((skip = false) => {
    if (!sessionRef.current) return;
    speech.stop();
    const next = skip ? skipDictationItem(sessionRef.current) : nextDictationItem(sessionRef.current);
    persist(next);
    setEmptyError(false);
    if (!next.completedAt) play(items.find(entry => entry.id === next.itemIds[next.currentIndex]));
  }, [items, persist, play, speech]);

  const check = useCallback(() => {
    const current = sessionRef.current;
    if (!current || !item || current.items[item.id].outcome) return;
    if (!normalizeDictationAnswer(current.items[item.id].draft)) { setEmptyError(true); return; }
    persist(submitDictationAnswer(current, item));
    setEmptyError(false);
  }, [item, persist]);

  const exit = useCallback(() => {
    speech.stop();
    if (sessionRef.current) persist(sessionRef.current);
    onExit();
  }, [onExit, persist, speech]);

  const retryUnchanged = Boolean(state?.submittedAnswers.length && state.draft === state.submittedAnswers[state.submittedAnswers.length - 1]);

  useEffect(() => {
    const handleWindowKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || isImeComposing(event)) return;
      if (document.querySelector('[role="dialog"]')) return;

      if (event.key === 'Escape' && !event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey) {
        if (event.repeat) return;
        event.preventDefault();
        if (started && !complete && contextVisible) {
          speech.stop();
          setContextVisible(false);
        } else {
          exit();
        }
        return;
      }

      if (event.key === 'Enter' && event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
        if (!started || complete || contextVisible || !item?.exampleAudioText) return;
        event.preventDefault();
        if (!event.repeat) playExample(item);
        return;
      }

      if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.altKey) {
        if (!started || complete || contextVisible || !item) return;
        event.preventDefault();
        if (!event.repeat) play(item, event.shiftKey);
        return;
      }

      if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
        if (event.repeat || isEditableTextTarget(event.target)) return;
        const onInteractive = isInteractiveControlTarget(event.target)
          && !(event.target instanceof HTMLInputElement && event.target.readOnly)
          && !(event.target instanceof HTMLTextAreaElement && event.target.readOnly);
        if (onInteractive) return;

        if (!started) {
          if (primarySetupButton.current && !primarySetupButton.current.disabled) {
            event.preventDefault();
            primarySetupButton.current.click();
          }
        } else if (complete) {
          if (primaryCompleteButton.current && !primaryCompleteButton.current.disabled) {
            event.preventDefault();
            primaryCompleteButton.current.click();
          }
        } else if (contextVisible) {
          event.preventDefault();
          speech.stop();
          setContextVisible(false);
        } else if (resolved) {
          event.preventDefault();
          advance();
        }
        return;
      }

      if (
        started && complete && !event.ctrlKey && !event.metaKey && !event.altKey && !event.repeat
        && !isEditableTextTarget(event.target) && event.key === '1'
      ) {
        const missedBtn = area.current?.querySelector<HTMLButtonElement>('[data-dictation-action="review-missed"]');
        if (missedBtn && !missedBtn.disabled) {
          event.preventDefault();
          missedBtn.click();
        }
        return;
      }

      if (
        started && !complete && !contextVisible && resolved
        && !event.ctrlKey && !event.metaKey && !event.altKey && !event.repeat
        && !isEditableTextTarget(event.target)
      ) {
        if (event.key === 'r' || event.key === 'R') {
          event.preventDefault();
          play(item, false);
          return;
        }
        if (event.key === 's' || event.key === 'S') {
          event.preventDefault();
          play(item, true);
          return;
        }
        if ((event.key === 'e' || event.key === 'E') && item?.exampleAudioText) {
          event.preventDefault();
          playExample(item);
          return;
        }
        if (event.key === '1') {
          const reviewButton = area.current?.querySelector<HTMLButtonElement>('[data-dictation-action="review"]');
          if (reviewButton && !reviewButton.disabled) {
            event.preventDefault();
            reviewButton.click();
          }
          return;
        }
        if (event.key === '2') {
          const knownButton = area.current?.querySelector<HTMLButtonElement>('[data-dictation-action="known"]');
          if (knownButton && !knownButton.disabled) {
            event.preventDefault();
            knownButton.click();
          }
        }
      }
    };

    window.addEventListener('keydown', handleWindowKeyDown);
    return () => window.removeEventListener('keydown', handleWindowKeyDown);
  }, [advance, complete, contextVisible, exit, item, play, playExample, resolved, speech, started]);

  const handleAnswerKey = (event: ReactKeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || isImeComposing(event)) return;
    if (!event.ctrlKey && !event.shiftKey && !event.altKey && !event.metaKey) {
      event.preventDefault();
      if (event.repeat) return;
      if (resolved) advance();
      else if (!retryUnchanged) check();
    }
  };

  const handleAudioClick = (action: () => void) => (event: ReactMouseEvent<HTMLButtonElement>) => {
    action();
    if (!resolved && event.detail > 0) {
      focusAnswerInput();
    }
  };

  const handleReviewMissed = async (missedIds: string[]) => {
    if (!onReviewMissed || missedReviewBusy.current || missedReviewState === 'saved' || !missedIds.length) return;
    missedReviewBusy.current = true;
    setMissedReviewState('saving');
    try {
      await onReviewMissed(missedIds);
      setMissedReviewState('saved');
    } catch {
      setMissedReviewState('error');
    } finally {
      missedReviewBusy.current = false;
    }
  };

  const hasProgressInSession = Boolean(
    session && !complete && (session.currentIndex > 0 || state?.draft || state?.submittedAnswers.length || state?.outcome),
  );
  const inputHint = item?.exampleAudioText
    ? 'Enter: check · Ctrl+Enter: replay · Ctrl+Shift+Enter: slow · Alt+Enter: example'
    : 'Enter: check · Ctrl+Enter: replay · Ctrl+Shift+Enter: play slowly';

  return <section className="dictation-practice" aria-label="Dictation practice" ref={area}>
    <div className="dictation-toolbar">
      <Button variant="quiet" onClick={exit}>{exitLabel ?? `Back to ${source === 'story' ? 'Your turn' : 'Flashcards'}`}</Button>
      {started && !complete && !contextVisible && startItems.length > 0 && hasProgressInSession && (
        <Button variant="quiet" onClick={start}>Restart practice</Button>
      )}
    </div>
    {title && <p className="muted">{title}</p>}
    <h3 ref={heading} tabIndex={-1}>{complete && started ? 'Practice complete' : contextVisible ? 'Story context' : 'Dictation'}</h3>
    {saveFailed && <div role="status"><p>Kept for this visit. Could not save on this device.</p>
      {session && <Button variant="secondary" onClick={() => persist(session)}>Retry save</Button>}</div>}
    {!started ? <>
      <p>Listen and type {source === 'story' ? 'the text on each page' : 'each word'}.</p>
      <p className="muted">Capital letters and sentence punctuation do not affect your result.</p>
      {showChineseHelp && <p lang="zh" className="muted">听音频并输入听到的内容。大小写和句子标点不影响结果。</p>}
      {loaded.status === 'incompatible' && <p>The previous practice cannot resume because its content changed. Start a new practice.</p>}
      <p>{startItems.length} {source === 'story' ? 'pages' : 'words'} in a new practice.</p>
      {!startItems.length && <p>No eligible items here. Return to choose another collection.</p>}
      <div className="dictation-actions">
        {session && <Button ref={primarySetupButton} onClick={() => {
          const batchStartId = (session.originalItemIds ?? session.itemIds)[0];
          if (batchStartId) onBatchStart?.(batchStartId);
          setStarted(true);
          speech.stop();
        }}>{session.completedAt ? 'View last result' : 'Resume practice'}</Button>}
        <Button ref={session ? undefined : primarySetupButton} variant={session ? 'secondary' : 'primary'} disabled={!startItems.length} onClick={start}>{session ? 'Start new practice' : 'Start'}</Button>
      </div>
      {session && !session.completedAt && <p className="muted">Starting new replaces this unfinished practice.</p>}
    </> : complete && session ? (() => {
      const summary = summarizeDictation(session);
      const retryCount = summary.total - summary.firstCorrect;
      const missedIds = session.itemIds.filter(id => session.items[id]?.outcome !== 'first-correct');
      const nextBatch = enableBatchAdvance ? getNextDictationBatch(session, items, batchSize) : [];
      const effectiveNextRound: DictationCompletionRoundAction | undefined = nextRoundAction
        ?? (enableBatchAdvance && items.length > 0
          ? nextBatch.length > 0
            ? {
                label: `Next ${nextBatch.length} ${nextBatch.length === 1 ? 'word' : 'words'}`,
                onSelect: () => {
                  const next = createDictationSession({ source, sourceId, items: nextBatch });
                  persist(next);
                  setEmptyError(false);
                  onBatchStart?.(nextBatch[0].id);
                  play(nextBatch[0]);
                },
              }
            : {
                label: 'Restart from beginning',
                isEndRestart: true,
                onSelect: () => {
                  const firstBatch = items.slice(0, batchSize);
                  const next = createDictationSession({ source, sourceId, items: firstBatch });
                  persist(next);
                  setEmptyError(false);
                  onBatchStart?.(firstBatch[0].id);
                  play(firstBatch[0]);
                },
              }
          : undefined);
      const effectiveEndMessage = completionEndMessage
        ?? (enableBatchAdvance && items.length > 0 && nextBatch.length === 0
          ? 'You have reached the end of these words.'
          : undefined);
      return <>
        <ul className="dictation-summary">
          <li>{summary.firstCorrect} correct on the first try</li><li>{summary.retryCorrect} correct after retry</li>
          <li>{summary.shown} answer shown</li><li>{summary.skipped} skipped</li>
        </ul>
        {session.originalSummary && <p className="muted">Original practice: {session.originalSummary.firstCorrect} of {session.originalSummary.total} correct on the first try.</p>}
        {effectiveNextRound?.eyebrow && <p className="muted">{effectiveNextRound.eyebrow}</p>}
        {effectiveEndMessage && <p>{effectiveEndMessage}</p>}
        {completionAction}
        {(retryCount > 0 || effectiveNextRound || (missedIds.length > 0 && onReviewMissed)) && (
          <div className="dictation-actions">
            {retryCount > 0 && <Button ref={primaryCompleteButton} variant="primary" onClick={() => {
              const next = createDictationRetry(session, items);
              if (next) { persist(next); setEmptyError(false); play(items.find(entry => entry.id === next.itemIds[0])); }
            }}>Practice these {retryCount} again</Button>}
            {effectiveNextRound && <Button
              ref={retryCount === 0 ? primaryCompleteButton : undefined}
              variant={retryCount > 0 || effectiveNextRound.isEndRestart ? 'secondary' : 'primary'}
              onClick={() => effectiveNextRound.onSelect()}
            >{effectiveNextRound.label}</Button>}
            {missedIds.length > 0 && onReviewMissed && <Button
              variant="secondary"
              data-dictation-action="review-missed"
              loading={missedReviewState === 'saving'}
              loadingLabel="Saving..."
              disabled={missedReviewState === 'saved'}
              onClick={() => void handleReviewMissed(missedIds)}
            >{missedReviewState === 'saved'
              ? `Added ${missedIds.length} ${missedIds.length === 1 ? 'word' : 'words'} to review`
              : `Add ${missedIds.length} missed ${missedIds.length === 1 ? 'word' : 'words'} to review`}</Button>}
          </div>
        )}
        {missedReviewState === 'saved' && <p role="status">Added {missedIds.length} missed {missedIds.length === 1 ? 'word' : 'words'} to review.</p>}
        {missedReviewState === 'error' && <p role="alert">Could not add missed words to review. Try again.</p>}
      </>;
    })() : item && state && session ? <>
      <p className="muted">{source === 'story' ? 'Page' : 'Word'} {session.currentIndex + 1} of {session.itemIds.length}</p>
      {contextVisible ? <>
        {renderContext?.(item)}
        <Button ref={returnContextButton} onClick={() => { speech.stop(); setContextVisible(false); }}>Return to dictation</Button>
      </> : <>
        {renderPicture?.(item)}
        <p>Listen and type {source === 'story' ? 'the text on this page' : 'the word'}.</p>
        {showChineseHelp && <p lang="zh" className="muted">听音频并输入答案。可以重复播放。</p>}
        <div className="dictation-actions">
          <Button variant="secondary" disabled={!speech.enabled || !speech.isSupported} onClick={handleAudioClick(() => play(item))}>Play audio</Button>
          <Button variant="secondary" disabled={!speech.enabled || !speech.isSupported} onClick={handleAudioClick(() => play(item, true))}>Play slowly</Button>
          {item.exampleAudioText && <Button variant="secondary" disabled={!speech.enabled || !speech.isSupported} onClick={handleAudioClick(() => playExample(item))}>Play example</Button>}
          {(speech.activeId === audioId || speech.activeId === exampleAudioId) && <Button variant="quiet" onClick={handleAudioClick(speech.stop)}>Stop audio</Button>}
        </div>
        {!speech.enabled && <div><p>Speech is off. Enable it to hear the prompt.</p>{onEnableSpeech ? <Button variant="secondary" onClick={handleAudioClick(onEnableSpeech)}>Enable speech</Button> : <p>Enable speech in Me settings, then return to this practice.</p>}</div>}
        {!speech.isSupported && <p role="status">Speech is unavailable in this browser. Try a browser with speech support. Your draft is kept.</p>}
        {(speech.error?.activeId === audioId || speech.error?.activeId === exampleAudioId) && <p role="status">Audio could not play. Try Play audio again. Your answer is still here.</p>}
        {!resolved && item.requiresContext && item.contextClue && (
          <p className="dictation-clue"><strong>In a sentence:</strong> {item.contextClue}</p>
        )}
        {source === 'story' ? <TextArea label="Your answer" value={state.draft} readOnly={resolved} maxLength={2000} spellCheck={false} autoCorrect="off" autoCapitalize="off" enterKeyHint="done"
          hint={inputHint} onKeyDown={handleAnswerKey}
          error={emptyError ? 'Type what you hear, or choose Skip.' : undefined}
          onChange={event => { persist(updateDictationDraft(session, event.target.value)); setEmptyError(false); }} /> :
          <TextField label="Your answer" value={state.draft} readOnly={resolved} maxLength={200} spellCheck={false} autoCorrect="off" autoCapitalize="off" autoComplete="off" enterKeyHint="done"
            hint={inputHint}
            error={emptyError ? 'Type what you hear, or choose Skip.' : undefined}
            onKeyDown={handleAnswerKey}
            onChange={event => { persist(updateDictationDraft(session, event.target.value)); setEmptyError(false); }} />}
        <div className="dictation-feedback" role="status">
          {resolved ? <p>{state.outcome === 'shown' ? 'Answer shown. Listen and compare.' : 'Correct. You heard it clearly.'}</p> :
            state.submittedAnswers.length > 0 && <>
              <p>Listen again and edit your answer. You have one more try.</p>
              {source === 'flashcards' && (() => {
                const lengthHint = getDictationLengthHint(item.text);
                const extraClue = !item.requiresContext && item.contextClue ? item.contextClue : '';
                const parts = [lengthHint, extraClue].filter(Boolean);
                return parts.length > 0 ? <p className="dictation-hint muted">Hint: {parts.join(' · ')}</p> : null;
              })()}
            </>}
        </div>
        <div className="dictation-actions">
          {resolved ? <Button ref={nextButton} onClick={() => advance()}>Next</Button> : <>
            <Button onClick={check} disabled={retryUnchanged}>Check answer</Button>
            <Button variant="quiet" onClick={() => { speech.stop(); persist(revealDictationAnswer(session)); }}>Show answer</Button>
            <Button variant="quiet" onClick={event => { if (event.detail < 2) advance(true); }}>Skip</Button>
          </>}
        </div>
        {resolved && <p className="dictation-shortcut-hint">Shortcuts: Enter next · R replay · S slow{item.exampleAudioText ? ' · E example' : ''}{source === 'flashcards' ? ' · 1 review · 2 known' : ' · 1 review'}</p>}
        {resolved && <div className="dictation-teaching">
          <p><strong>Answer:</strong> {item.text}</p>
          {state.outcome === 'shown' && state.draft.trim() && (source === 'flashcards' ? (() => {
            const charDiffs = diffDictationCharacters(state.draft, item.text);
            const nonEqual = charDiffs.filter(part => part.kind !== 'equal');
            return <>
              <p className="dictation-char-compare">
                <strong>Your answer:</strong>{' '}
                <span className="char-diff-word">
                  {charDiffs.map((part, index) =>
                    part.kind === 'equal' ? (
                      <span key={index}>{part.actual}</span>
                    ) : part.kind === 'missing' ? (
                      <ins key={index} className="char-diff-ins" title={`Missing: ${part.expected}`}>[{part.expected}]</ins>
                    ) : part.kind === 'extra' ? (
                      <del key={index} className="char-diff-del">{part.actual}</del>
                    ) : (
                      <span key={index} className="char-diff-sub">
                        <del className="char-diff-del">{part.actual}</del>
                        <ins className="char-diff-ins">{part.expected}</ins>
                      </span>
                    ),
                  )}
                </span>
              </p>
              {nonEqual.length > 0 && <ul>{nonEqual.map((part, index) => <li key={index}>
                {part.kind === 'changed' ? `Letters: ${part.actual} → ${part.expected}` : part.kind === 'missing' ? `Missing letters: ${part.expected}` : `Extra letters: ${part.actual}`}
              </li>)}</ul>}
            </>;
          })() : <>
            <p><strong>Your answer:</strong> {state.draft}</p>
            <ul>{diffDictationWords(state.draft, item.text).filter(part => part.kind !== 'equal').map((part, index) => <li key={index}>
              {part.kind === 'changed' ? `Changed word: ${part.actual} → ${part.expected}` : part.kind === 'missing' ? `Missing word: ${part.expected}` : `Extra word: ${part.actual}`}
            </li>)}</ul>
          </>)}
          {renderTeaching(item)}
          {renderContext && <Button variant="secondary" onClick={() => { speech.stop(); setContextVisible(true); }}>Read this page</Button>}
        </div>}
      </>}
    </> : null}
  </section>;
}
