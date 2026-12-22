import { Button } from './ui/Button';
import { useEffect, useMemo, useRef, useState } from 'react';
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
import { DictationPractice } from './DictationPractice';
import { wordDictationRules } from '../content/dictation';

type FlashcardFeedback = 'review' | 'known' | 'error' | null;

export function WordFlashcards({
  words,
  imageByWordId = {},
  showChineseHelp = false,
  onKnow,
  onReview,
  onEnableSpeech,
}: {
  words: Word[];
  imageByWordId?: Partial<Record<string, string>>;
  showChineseHelp?: boolean;
  onKnow: (word: Word) => void | Promise<void>;
  onReview: (word: Word) => void | Promise<void>;
  onEnableSpeech?: () => void;
}) {
  const { speak, stop, prefetch } = useSpeech();
  const [dictation, setDictation] = useState(false);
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
  const dictationItems = queue.filter(word => !wordDictationRules[word.id]?.exclusionReason)
    .map(word => ({ id: word.id, text: word.text, acceptedAlternatives: wordDictationRules[word.id]?.acceptedAlternatives }));
  const startIds = new Set(queue.slice(safeCurrentIndex).map(word => word.id));

  if (!currentWord) {
    return <p>No words yet.</p>;
  }

  const image = imageByWordId[currentWord.id];
  const frequency = frequencyPresentations[currentWord.id];
  const order = orderPresentations[currentWord.id];
  const truth = truthPresentations[currentWord.id];

  const moveTo = (nextIndex: number) => {
    const nextWord = queue[nextIndex];
    if (!nextWord) return;

    setCurrentIndex(nextIndex);
    setIsBackVisible(false);
    setFeedback(null);
    // Navigation is a direct user action, so browser speech is allowed to start reliably.
    speak(nextWord.text, `flashcard-auto-${nextWord.id}`);
  };

  const save = async (action: 'known' | 'review') => {
    if (isSaving) return;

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
  };

  return (
    <section className="word-flashcards" aria-label="Word flashcards">
      <div className="segmented-control" aria-label="Flashcard practice mode">
        <Button variant="secondary" aria-pressed={!dictation} onClick={() => { stop(); setDictation(false); }}>Study</Button>
        <Button ref={dictationButton} variant="secondary" aria-pressed={dictation} onClick={() => { stop(); setDictation(true); }}>Dictation</Button>
      </div>
      {dictation ? <DictationPractice source="flashcards" sourceId="course-words" items={dictationItems}
        startItems={dictationItems.filter(item => startIds.has(item.id)).slice(0, 10)} showChineseHelp={showChineseHelp}
        onEnableSpeech={onEnableSpeech} onExit={() => { setDictation(false); dictationButton.current?.focus(); }}
        renderPicture={item => imageByWordId[item.id] ? <img className="dictation-picture" src={imageByWordId[item.id]} alt={`${item.text} flashcard illustration`} width="512" height="512" /> : null}
        renderTeaching={item => {
          const word = queue.find(entry => entry.id === item.id)!;
          return <DictationWordTeaching key={word.id} word={word} showChineseHelp={showChineseHelp} onKnow={onKnow} onReview={onReview} />;
        }} /> : <>
      <div className="flashcard-toolbar">
        <span>
          {safeCurrentIndex + 1} / {queue.length}
        </span>
      </div>
      <article className="flashcard">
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
    <div className="dictation-actions"><Button variant="secondary" disabled={saving} onClick={() => void save('review')}>Add to review</Button>
      <Button variant="secondary" disabled={saving} onClick={() => void save('known')}>I know this</Button></div>
    {feedback && <p role="status">{feedback}</p>}
  </>;
}
