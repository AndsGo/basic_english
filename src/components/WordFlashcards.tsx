import { Button } from './ui/Button';
import { Select } from './ui/TextFields';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Word } from '../domain/types';
import { PhoneticText } from './PhoneticText';
import { SpeechButton } from './SpeechButton';
import { useSpeech } from '../speech/SpeechProvider';
import { frequencyPresentations } from '../content/frequencyPresentations';
import { orderPresentations } from '../content/orderPresentations';
import { truthPresentations } from '../content/truthPresentations';
import { FrequencyVisual } from './FrequencyVisual';
import { OrderVisual } from './OrderVisual';
import { TruthVisual } from './TruthVisual';
import { DictationPractice, type DictationItemOutcomeEvent } from './DictationPractice';
import { wordDictationRules } from '../content/dictation';
import { maskDictationClue } from '../domain/dictation';
import {
  isArrowCapturableTarget,
  isImeComposing,
  isInteractiveControlTarget,
  isTextEntryTarget,
  useHorizontalSwipe,
} from '../utils/interaction';

type FlashcardFeedback = 'review' | 'known' | 'error' | null;

const DICTATION_SCOPE_STORAGE_KEY = 'basic-english-word-dictation-scope';

function readStoredDictationScope(): string {
  try {
    return window.localStorage.getItem(DICTATION_SCOPE_STORAGE_KEY) ?? 'all';
  } catch {
    return 'all';
  }
}

export function WordFlashcards({
  words,
  imageByWordId = {},
  showChineseHelp = false,
  currentWeek,
  onKnow,
  onReview,
  onDictationItemOutcome,
  onEnableSpeech,
}: {
  words: Word[];
  imageByWordId?: Partial<Record<string, string>>;
  showChineseHelp?: boolean;
  currentWeek?: number;
  onKnow: (word: Word) => void | Promise<void>;
  onReview: (word: Word) => void | Promise<void>;
  onDictationItemOutcome?: (event: DictationItemOutcomeEvent) => void;
  onEnableSpeech?: () => void;
}) {
  const { speak, stop, prefetch } = useSpeech();
  const [dictation, setDictation] = useState(false);
  const [dictationScope, setDictationScope] = useState(readStoredDictationScope);
  const dictationButton = useRef<HTMLButtonElement>(null);
  useEffect(() => () => stop(), [stop]);
  const queue = useMemo(
    () =>
      [...words].sort((a, b) => {
        const aHasImage = Boolean(imageByWordId[a.id]);
        const bHasImage = Boolean(imageByWordId[b.id]);

        if (aHasImage === bHasImage) return 0;

        return aHasImage ? -1 : 1;
      }),
    [imageByWordId, words],
  );
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isBackVisible, setIsBackVisible] = useState(false);
  const [feedback, setFeedback] = useState<FlashcardFeedback>(null);
  const [isSaving, setIsSaving] = useState(false);
  const lastSwipeAtRef = useRef(0);
  const safeCurrentIndex = queue.length > 0 ? Math.min(currentIndex, queue.length - 1) : 0;
  const currentWord = queue[safeCurrentIndex];
  const nextWordForPrefetch = queue[safeCurrentIndex + 1];
  useEffect(() => {
    if (dictation || !currentWord) return;
    prefetch(currentWord.text);
    if (nextWordForPrefetch) prefetch(nextWordForPrefetch.text);
    if (isBackVisible) {
      prefetch(currentWord.definition);
      prefetch(currentWord.example);
    }
  }, [currentWord, dictation, isBackVisible, nextWordForPrefetch, prefetch]);
  const availableWeeks = useMemo(
    () =>
      Array.from(new Set(words.map((word) => word.weekIntroduced)))
        .filter((weekNum) => Number.isFinite(weekNum) && weekNum > 0)
        .sort((a, b) => a - b),
    [words],
  );
  const countByWeek = useMemo(() => {
    const counts = new Map<number, number>();
    for (const word of words) {
      counts.set(word.weekIntroduced, (counts.get(word.weekIntroduced) ?? 0) + 1);
    }
    return counts;
  }, [words]);

  const effectiveScope = useMemo(() => {
    if (dictationScope === 'progress') {
      return currentWeek !== undefined ? 'progress' : 'all';
    }
    if (dictationScope.startsWith('week-')) {
      const weekNum = Number(dictationScope.slice('week-'.length));
      return availableWeeks.includes(weekNum) ? dictationScope : 'all';
    }
    return 'all';
  }, [availableWeeks, currentWeek, dictationScope]);

  const scopedWords = useMemo(() => {
    if (effectiveScope === 'progress' && currentWeek !== undefined) {
      return words.filter((word) => word.weekIntroduced <= currentWeek);
    }
    if (effectiveScope.startsWith('week-')) {
      const weekNum = Number(effectiveScope.slice('week-'.length));
      return words.filter((word) => word.weekIntroduced === weekNum);
    }
    return queue;
  }, [currentWeek, effectiveScope, queue, words]);

  const dictationSourceId = useMemo(() => {
    if (effectiveScope === 'progress' && currentWeek !== undefined) {
      return `progress-week-${currentWeek}`;
    }
    if (effectiveScope.startsWith('week-')) {
      return effectiveScope;
    }
    return 'course-words';
  }, [currentWeek, effectiveScope]);

  const dictationItems = useMemo(
    () =>
      scopedWords.map((word) => {
        const rule = wordDictationRules[word.id];
        return {
          id: word.id,
          text: word.text,
          acceptedAlternatives: rule?.acceptedAlternatives,
          exampleAudioText: word.example || undefined,
          contextClue: maskDictationClue(word.example, word.text, word.definition),
          requiresContext: Boolean(rule?.requiresContext),
        };
      }),
    [scopedWords],
  );
  const startIds = new Set(queue.slice(safeCurrentIndex).map(word => word.id));
  const dictationStartItems = effectiveScope === 'all'
    ? dictationItems.filter(item => startIds.has(item.id)).slice(0, 10)
    : dictationItems.slice(0, 10);

  const syncBatchPosition = useCallback((firstWordId: string) => {
    if (effectiveScope !== 'all') return;
    const nextIndex = queue.findIndex((entry) => entry.id === firstWordId);
    if (nextIndex >= 0 && nextIndex !== safeCurrentIndex) {
      setCurrentIndex(nextIndex);
      setIsBackVisible(false);
      setFeedback(null);
    }
  }, [effectiveScope, queue, safeCurrentIndex]);

  const handleScopeChange = (nextScope: string) => {
    stop();
    setDictationScope(nextScope);
    try {
      window.localStorage.setItem(DICTATION_SCOPE_STORAGE_KEY, nextScope);
    } catch {
      // Keep in-memory scope when localStorage is unavailable.
    }
  };

  const handleReviewMissed = useCallback(async (missedItemIds: string[]) => {
    const wordById = new Map(words.map((word) => [word.id, word]));
    for (const id of missedItemIds) {
      const target = wordById.get(id);
      if (target) await onReview(target);
    }
  }, [onReview, words]);

  const moveTo = useCallback((nextIndex: number) => {
    const nextWord = queue[nextIndex];
    if (!nextWord) return;

    setCurrentIndex(nextIndex);
    setIsBackVisible(false);
    setFeedback(null);
    // Navigation is a direct user action, so browser speech is allowed to start reliably.
    speak(nextWord.text, `flashcard-auto-${nextWord.id}`);
  }, [queue, speak]);

  const save = useCallback(async (action: 'known' | 'review') => {
    if (isSaving || !currentWord) return;

    setIsSaving(true);

    try {
      if (action === 'known') {
        await onKnow(currentWord);
        setFeedback('known');
      } else {
        await onReview(currentWord);
        setFeedback('review');
      }
    } catch {
      setFeedback('error');
    } finally {
      setIsSaving(false);
    }
  }, [currentWord, isSaving, onKnow, onReview]);

  useEffect(() => {
    if (dictation || !currentWord) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (isImeComposing(event) || event.ctrlKey || event.altKey || event.metaKey) return;
      if (document.querySelector('[role="dialog"]')) return;
      if (isTextEntryTarget(event.target)) return;

      if (event.key === ' ') {
        if (isInteractiveControlTarget(event.target) || isSaving) return;
        event.preventDefault();
        if (!event.repeat) setIsBackVisible((current) => !current);
        return;
      }

      if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        if (isArrowCapturableTarget(event.target) || isSaving) return;
        event.preventDefault();
        if (!event.repeat) setIsBackVisible((current) => !current);
        return;
      }

      if (event.key === 'ArrowLeft') {
        if (isArrowCapturableTarget(event.target) || isSaving || safeCurrentIndex <= 0) return;
        event.preventDefault();
        if (!event.repeat) moveTo(safeCurrentIndex - 1);
        return;
      }

      if (event.key === 'ArrowRight') {
        if (isArrowCapturableTarget(event.target) || isSaving || safeCurrentIndex >= queue.length - 1) return;
        event.preventDefault();
        if (!event.repeat) moveTo(safeCurrentIndex + 1);
        return;
      }

      if ((event.key === 'r' || event.key === 'R') && !event.repeat) {
        event.preventDefault();
        speak(currentWord.text, `flashcard-shortcut-${currentWord.id}`);
        return;
      }

      if (event.key === '1' && !event.repeat && !isSaving) {
        event.preventDefault();
        void save('review');
        return;
      }

      if (event.key === '2' && !event.repeat && !isSaving) {
        event.preventDefault();
        void save('known');
        return;
      }

      if ((event.key === 'd' || event.key === 'D') && !event.repeat && !isSaving) {
        event.preventDefault();
        stop();
        setDictation(true);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [currentWord, dictation, isSaving, moveTo, queue.length, safeCurrentIndex, save, speak, stop]);

  const swipeHandlers = useHorizontalSwipe({
    disabled: dictation || isSaving,
    onSwipeLeft: () => {
      if (safeCurrentIndex < queue.length - 1) {
        lastSwipeAtRef.current = Date.now();
        moveTo(safeCurrentIndex + 1);
      }
    },
    onSwipeRight: () => {
      if (safeCurrentIndex > 0) {
        lastSwipeAtRef.current = Date.now();
        moveTo(safeCurrentIndex - 1);
      }
    },
  });

  if (!currentWord) {
    return <p>No words yet.</p>;
  }

  const image = imageByWordId[currentWord.id];
  const frequency = frequencyPresentations[currentWord.id];
  const order = orderPresentations[currentWord.id];
  const truth = truthPresentations[currentWord.id];

  const handleCardSurfaceClick = (event: React.MouseEvent<HTMLElement>) => {
    if (isSaving) return;
    if (Date.now() - lastSwipeAtRef.current < 400) return;
    if (isInteractiveControlTarget(event.target)) return;
    if (typeof window !== 'undefined' && window.getSelection()?.toString()) return;
    setIsBackVisible((current) => !current);
  };

  return (
    <section className="word-flashcards" aria-label="Word flashcards">
      <div className="flashcard-mode-bar">
        <div className="segmented-control" aria-label="Flashcard practice mode">
          <Button variant="secondary" aria-pressed={!dictation} onClick={() => { stop(); setDictation(false); }}>Study</Button>
          <Button ref={dictationButton} variant="secondary" aria-pressed={dictation} onClick={() => { stop(); setDictation(true); }}>Dictation</Button>
        </div>
        {dictation && (currentWeek !== undefined || availableWeeks.length > 1) && (
          <Select
            label="Practice scope"
            fieldClassName="dictation-scope-picker"
            value={effectiveScope}
            onChange={(event) => handleScopeChange(event.target.value)}
          >
            <option value="all">All course words ({queue.length})</option>
            {currentWeek !== undefined && (
              <option value="progress">
                Current progress: Weeks 1–{currentWeek} ({words.filter((word) => word.weekIntroduced <= currentWeek).length})
              </option>
            )}
            {availableWeeks.map((weekNum) => (
              <option key={weekNum} value={`week-${weekNum}`}>
                Week {weekNum}{weekNum === currentWeek ? ' (current)' : ''} ({countByWeek.get(weekNum) ?? 0})
              </option>
            ))}
          </Select>
        )}
      </div>
      {dictation ? <DictationPractice key={dictationSourceId} source="flashcards" sourceId={dictationSourceId} items={dictationItems}
        startItems={dictationStartItems} showChineseHelp={showChineseHelp}
        enableBatchAdvance onBatchStart={syncBatchPosition} onReviewMissed={handleReviewMissed}
        onItemOutcome={onDictationItemOutcome}
        onEnableSpeech={onEnableSpeech} onExit={() => { setDictation(false); dictationButton.current?.focus(); }}
        renderPicture={item => imageByWordId[item.id] ? <img className="dictation-picture" src={imageByWordId[item.id]} alt={`${item.text} flashcard illustration`} width="512" height="512" /> : null}
        renderTeaching={item => {
          const word = words.find(entry => entry.id === item.id)!;
          return <DictationWordTeaching key={word.id} word={word} showChineseHelp={showChineseHelp} onKnow={onKnow} onReview={onReview} />;
        }} /> : <>
      <div className="flashcard-toolbar">
        <span className="flashcard-gesture-hint muted">Tap card or Space to flip · Swipe or ← →</span>
        <span>
          {safeCurrentIndex + 1} / {queue.length}
        </span>
      </div>
      <article
        className="flashcard"
        onClick={handleCardSurfaceClick}
        {...swipeHandlers}
      >
        {!isBackVisible ? (
          <div className="flashcard-front">
            {frequency ? (
              <FrequencyVisual presentation={frequency} image={image} />
            ) : order ? (
              <OrderVisual presentation={order} image={image} word={currentWord.text} />
            ) : truth ? (
              <TruthVisual presentation={truth} image={image} />
            ) : image ? (
              <img src={image} alt={`${currentWord.text} flashcard illustration`} className="flashcard-image" />
            ) : (
              <div className="flashcard-image flashcard-image--fallback">No image yet</div>
            )}
            <h3>{currentWord.text}</h3>
            <PhoneticText value={currentWord.phonetic} />
          </div>
        ) : (
          <div className="flashcard-back">
            <h3 className="flashcard-word-heading">
              {currentWord.text}
              <SpeechButton text={currentWord.text} label={`Read word ${currentWord.text}`} />
            </h3>
            <PhoneticText value={currentWord.phonetic} />
            <p>
              {currentWord.definition}
              <SpeechButton text={currentWord.definition} label={`Read definition for ${currentWord.text}`} />
            </p>
            {showChineseHelp && (
              <p className="muted">
                Chinese: <span lang="zh">{currentWord.chinese}</span>
              </p>
            )}
            <p className="example">
              {currentWord.example}
              <SpeechButton text={currentWord.example} label={`Read example for ${currentWord.text}`} />
            </p>
            <div className="card-actions">
              <Button variant="secondary" type="button" onClick={() => void save('review')} disabled={isSaving}>
                Add to review
              </Button>
              <Button variant="secondary" type="button" onClick={() => void save('known')} disabled={isSaving}>
                I know this
              </Button>
            </div>
          </div>
        )}
      </article>
      {feedback === 'review' && <p className="selection-status" role="status">Added to Review</p>}
      {feedback === 'known' && <p className="selection-status" role="status">Marked Known</p>}
      {feedback === 'error' && <p className="requirement-list" role="alert">Could not save. Try again.</p>}
      <div className="flashcard-navigation">
        <Button variant="secondary"
          type="button"
          onClick={() => moveTo(safeCurrentIndex - 1)}
          disabled={isSaving || safeCurrentIndex === 0}>
          Previous
        </Button>
        <Button variant="secondary"
          type="button"
          onClick={() => setIsBackVisible((current) => !current)}
          disabled={isSaving}>
          Flip
        </Button>
        <Button variant="secondary"
          type="button"
          onClick={() => moveTo(safeCurrentIndex + 1)}
          disabled={isSaving || safeCurrentIndex === queue.length - 1}>
          Next
        </Button>
      </div>
      </>}
    </section>
  );
}

function DictationWordTeaching({ word, showChineseHelp, onKnow, onReview }: {
  word: Word; showChineseHelp: boolean;
  onKnow: (word: Word) => void | Promise<void>; onReview: (word: Word) => void | Promise<void>;
}) {
  const [feedback, setFeedback] = useState('');
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const frequency = frequencyPresentations[word.id];
  const order = orderPresentations[word.id];
  const truth = truthPresentations[word.id];
  const save = async (action: 'known' | 'review') => {
    if (busy.current) return;
    busy.current = true; setSaving(true);
    try { await (action === 'known' ? onKnow(word) : onReview(word)); setFeedback(action === 'known' ? 'Marked Known' : 'Added to Review'); }
    catch { setFeedback('Could not save. Try again.'); }
    finally { busy.current = false; setSaving(false); }
  };
  return <>
    <PhoneticText value={word.phonetic} /><SpeechButton text={word.text} label="Read answer word" />
    <p>{word.definition}</p><p>{word.example}</p>
    {showChineseHelp && <p lang="zh" className="muted">{word.chinese}</p>}
    <div className="dictation-artwork">
      {frequency ? <FrequencyVisual presentation={frequency} /> :
        order ? <OrderVisual presentation={order} word={word.text} /> :
          truth ? <TruthVisual presentation={truth} /> : null}
    </div>
    <div className="dictation-actions"><Button variant="secondary" data-dictation-action="review" disabled={saving} onClick={() => void save('review')}>Add to review</Button>
      <Button variant="secondary" data-dictation-action="known" disabled={saving} onClick={() => void save('known')}>I know this</Button></div>
    {feedback && <p role="status">{feedback}</p>}
  </>;
}
