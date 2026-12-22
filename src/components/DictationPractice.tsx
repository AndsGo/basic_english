import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Button } from './ui/Button';
import { TextArea, TextField } from './ui/TextFields';
import { useSpeech } from '../speech/SpeechProvider';
import {
  createDictationSession, createDictationRetry, diffDictationWords, nextDictationItem,
  revealDictationAnswer, skipDictationItem, submitDictationAnswer, summarizeDictation,
  updateDictationDraft, normalizeDictationAnswer, type DictationItem, type DictationSession,
} from '../domain/dictation';
import { loadDictationProgress, saveDictationProgress } from '../storage/dictationProgress';

export function DictationPractice({ source, sourceId, title, items, startItems, showChineseHelp,
  onExit, onEnableSpeech, renderTeaching, renderContext, renderPicture, exitLabel, completionAction,
}: {
  source: 'flashcards' | 'story'; sourceId: string; title?: string;
  items: DictationItem[]; startItems: DictationItem[]; showChineseHelp: boolean;
  onExit: () => void; onEnableSpeech?: () => void;
  renderTeaching: (item: DictationItem) => ReactNode;
  renderContext?: (item: DictationItem) => ReactNode;
  renderPicture?: (item: DictationItem) => ReactNode;
  exitLabel?: string;
  completionAction?: ReactNode;
}) {
  const speech = useSpeech();
  const [loaded] = useState(() => loadDictationProgress(source, sourceId, items));
  const [session, setSession] = useState<DictationSession | null>(() => loaded.status === 'ready' ? loaded.session : null);
  const sessionRef = useRef(session);
  const [started, setStarted] = useState(false);
  const [saveFailed, setSaveFailed] = useState(loaded.status === 'unavailable' || (loaded.status === 'ready' && loaded.unsaved === true));
  const [emptyError, setEmptyError] = useState(false);
  const [contextVisible, setContextVisible] = useState(false);
  const area = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const nextButton = useRef<HTMLButtonElement>(null);
  const item = session ? items.find(entry => entry.id === session.itemIds[session.currentIndex]) : undefined;
  const nextItem = session ? items.find(entry => entry.id === session.itemIds[session.currentIndex + 1]) : undefined;
  const state = item && session ? session.items[item.id] : undefined;
  const audioId = `dictation-${source}-${sourceId}-${item?.id ?? 'start'}`;
  const complete = Boolean(session?.completedAt);
  const resolved = Boolean(state?.outcome);
  useEffect(() => () => speech.stop(), [speech.stop]);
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
    if (!started) heading.current?.focus({ preventScroll: true });
    else if (!contextVisible && !complete && !resolved) {
      area.current?.querySelector<HTMLElement>('input, textarea')?.focus({ preventScroll: true });
    } else if (started && (complete || contextVisible)) heading.current?.focus({ preventScroll: true });
    else if (started && resolved) nextButton.current?.focus({ preventScroll: true });
  }, [started, session?.currentIndex, complete, contextVisible, resolved]);

  const persist = (next: DictationSession) => {
    sessionRef.current = next;
    setSession(next);
    setSaveFailed(!saveDictationProgress(next));
  };
  const play = (target: DictationItem | undefined, slow = false) => {
    if (target) speech.speak(target.text, `dictation-${source}-${sourceId}-${target.id}`, { restart: true, ...(slow ? { rate: 'slow' as const } : {}) });
  };
  const start = () => {
    if (!startItems.length) return;
    const next = createDictationSession({ source, sourceId, items: startItems });
    persist(next); setStarted(true); play(startItems[0]);
  };
  const advance = (skip = false) => {
    if (!sessionRef.current) return;
    speech.stop();
    const next = skip ? skipDictationItem(sessionRef.current) : nextDictationItem(sessionRef.current);
    persist(next); setEmptyError(false);
    if (!next.completedAt) play(items.find(entry => entry.id === next.itemIds[next.currentIndex]));
  };
  const check = () => {
    const current = sessionRef.current;
    if (!current || !item || current.items[item.id].outcome) return;
    if (!normalizeDictationAnswer(current.items[item.id].draft)) { setEmptyError(true); return; }
    persist(submitDictationAnswer(current, item));
    setEmptyError(false);
  };
  const exit = () => { speech.stop(); if (sessionRef.current) persist(sessionRef.current); onExit(); };
  const retryUnchanged = Boolean(state?.submittedAnswers.length && state.draft === state.submittedAnswers[state.submittedAnswers.length - 1]);
  const handleAnswerKey = (event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
    if (event.ctrlKey && !event.altKey && !event.metaKey) {
      event.preventDefault();
      if (!event.repeat) play(item);
    } else if (!event.shiftKey && !event.altKey && !event.metaKey) {
      event.preventDefault();
      if (event.repeat) return;
      if (resolved) advance();
      else if (!retryUnchanged) check();
    }
  };

  return <section className="dictation-practice" aria-label="Dictation practice" ref={area}>
    <Button variant="quiet" onClick={exit}>{exitLabel ?? `Back to ${source === 'story' ? 'Your turn' : 'Flashcards'}`}</Button>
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
        {session && <Button onClick={() => { setStarted(true); speech.stop(); }}>{session.completedAt ? 'View last result' : 'Resume practice'}</Button>}
        <Button variant={session ? 'secondary' : 'primary'} disabled={!startItems.length} onClick={start}>{session ? 'Start new practice' : 'Start'}</Button>
      </div>
      {session && !session.completedAt && <p className="muted">Starting new replaces this unfinished practice.</p>}
    </> : complete && session ? (() => {
      const summary = summarizeDictation(session);
      const retryCount = summary.total - summary.firstCorrect;
      return <>
        <ul className="dictation-summary">
          <li>{summary.firstCorrect} correct on the first try</li><li>{summary.retryCorrect} correct after retry</li>
          <li>{summary.shown} answer shown</li><li>{summary.skipped} skipped</li>
        </ul>
        {session.originalSummary && <p className="muted">Original practice: {session.originalSummary.firstCorrect} of {session.originalSummary.total} correct on the first try.</p>}
        {completionAction}
        {retryCount > 0 && <Button variant={completionAction ? 'secondary' : 'primary'} onClick={() => {
          const next = createDictationRetry(session, items);
          if (next) { persist(next); setEmptyError(false); play(items.find(entry => entry.id === next.itemIds[0])); }
        }}>Practice these {retryCount} again</Button>}
      </>;
    })() : item && state && session ? <>
      <p className="muted">{source === 'story' ? 'Page' : 'Word'} {session.currentIndex + 1} of {session.itemIds.length}</p>
      {contextVisible ? <>
        {renderContext?.(item)}
        <Button onClick={() => { speech.stop(); setContextVisible(false); }}>Return to dictation</Button>
      </> : <>
        {renderPicture?.(item)}
        <p>Listen and type {source === 'story' ? 'the text on this page' : 'the word'}.</p>
        {showChineseHelp && <p lang="zh" className="muted">听音频并输入答案。可以重复播放。</p>}
        <div className="dictation-actions">
          <Button variant="secondary" disabled={!speech.enabled || !speech.isSupported} onClick={() => play(item)}>Play audio</Button>
          <Button variant="secondary" disabled={!speech.enabled || !speech.isSupported} onClick={() => play(item, true)}>Play slowly</Button>
          {speech.activeId === audioId && <Button variant="quiet" onClick={speech.stop}>Stop audio</Button>}
        </div>
        {!speech.enabled && <div><p>Speech is off. Enable it to hear the prompt.</p>{onEnableSpeech ? <Button variant="secondary" onClick={onEnableSpeech}>Enable speech</Button> : <p>Enable speech in Me settings, then return to this practice.</p>}</div>}
        {!speech.isSupported && <p role="status">Speech is unavailable in this browser. Try a browser with speech support. Your draft is kept.</p>}
        {speech.error?.activeId === audioId && <p role="status">Audio could not play. Try Play audio again. Your answer is still here.</p>}
        {source === 'story' ? <TextArea label="Your answer" value={state.draft} readOnly={resolved} maxLength={2000} spellCheck={false} autoCorrect="off" autoCapitalize="off" enterKeyHint="done"
          hint="Press Enter to check answer. Press Ctrl+Enter to replay audio." onKeyDown={handleAnswerKey}
          error={emptyError ? 'Type what you hear, or choose Skip.' : undefined}
          onChange={event => { persist(updateDictationDraft(session, event.target.value)); setEmptyError(false); }} /> :
          <TextField label="Your answer" value={state.draft} readOnly={resolved} maxLength={200} spellCheck={false} autoCorrect="off" autoCapitalize="off" autoComplete="off" enterKeyHint="done"
            hint="Press Enter to check answer. Press Ctrl+Enter to replay audio."
            error={emptyError ? 'Type what you hear, or choose Skip.' : undefined}
            onKeyDown={handleAnswerKey}
            onChange={event => { persist(updateDictationDraft(session, event.target.value)); setEmptyError(false); }} />}
        <div className="dictation-feedback" role="status">
          {resolved ? <p>{state.outcome === 'shown' ? 'Answer shown. Listen and compare.' : 'Correct. You heard it clearly.'}</p> :
            state.submittedAnswers.length > 0 && <p>Listen again and edit your answer. You have one more try.</p>}
        </div>
        <div className="dictation-actions">
          {resolved ? <Button ref={nextButton} onClick={() => advance()}>Next</Button> : <>
            <Button onClick={check} disabled={retryUnchanged}>Check answer</Button>
            <Button variant="quiet" onClick={() => { speech.stop(); persist(revealDictationAnswer(session)); }}>Show answer</Button>
            <Button variant="quiet" onClick={event => { if (event.detail < 2) advance(true); }}>Skip</Button>
          </>}
        </div>
        {resolved && <div className="dictation-teaching">
          <p><strong>Answer:</strong> {item.text}</p>
          {state.outcome === 'shown' && state.draft.trim() && <>
            <p><strong>Your answer:</strong> {state.draft}</p>
            <ul>{diffDictationWords(state.draft, item.text).filter(part => part.kind !== 'equal').map((part, index) => <li key={index}>
              {part.kind === 'changed' ? `Changed word: ${part.actual} → ${part.expected}` : part.kind === 'missing' ? `Missing word: ${part.expected}` : `Extra word: ${part.actual}`}
            </li>)}</ul>
          </>}
          {renderTeaching(item)}
          {renderContext && <Button variant="secondary" onClick={() => { speech.stop(); setContextVisible(true); }}>Read this page</Button>}
        </div>}
      </>}
    </> : null}
  </section>;
}
