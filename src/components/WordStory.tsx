import { TextArea } from './ui/TextFields';
import { AnswerOption, Button } from './ui/Button';
import { useCallback, useEffect, useRef, useState } from 'react';
import { giveStory, type WordStoryContent } from '../content/wordStories';
import type { Word } from '../domain/types';
import { useSpeech } from '../speech/SpeechProvider';
import { PhoneticText } from './PhoneticText';
import { SpeechButton } from './SpeechButton';
import { StudyCardAction } from './StudyCardAction';
import { loadStoryProgress, saveStoryProgress } from '../storage/storyProgress';
import { DictationPractice } from './DictationPractice';
import { storyDictationItems } from '../content/dictation';
import {
  isArrowCapturableTarget,
  isImeComposing,
  isTextEntryTarget,
  useHorizontalSwipe,
} from '../utils/interaction';

export function WordStory({ words, showChineseHelp, story = giveStory, onReview, onEnableSpeech, initialDictation = false, onExitDictation, onExitStory, nextStory, isStorySequence = false }: {
  words: Word[];
  showChineseHelp: boolean;
  story?: WordStoryContent;
  onReview?: (word: Word) => Promise<void>;
  onEnableSpeech?: () => void;
  initialDictation?: boolean;
  onExitDictation?: () => void;
  onExitStory?: () => void;
  nextStory?: { title: string; open: () => void };
  isStorySequence?: boolean;
}) {
  const [dictation, setDictation] = useState(initialDictation);
  const dictationEntry = useRef<HTMLButtonElement>(null);
  const storySectionRef = useRef<HTMLElement>(null);
  const word = words.find((entry) => entry.id === story.wordId);
  const [progress, setProgress] = useState(() => loadStoryProgress(story.id));
  const [pageIndex, setPageIndex] = useState(() => progress.pageIndex !== undefined && progress.pageIndex <= story.pages.length ? progress.pageIndex : 0);
  const initialPageIndexRef = useRef(pageIndex);
  const [answer, setAnswer] = useState<number | null>(() => {
    const saved = progress.answer;
    const index = saved?.question === story.check.prompt ? story.check.options.indexOf(saved.text) : -1;
    return index >= 0 ? index : null;
  });
  const [sentence, setSentence] = useState(progress.sentence ?? '');
  const [saveFeedback, setSaveFeedback] = useState('');
  const [reviewFeedback, setReviewFeedback] = useState('');
  const { stop, speak, prefetch } = useSpeech();
  const contentRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const initialPageText = !initialDictation && word ? story.pages[initialPageIndexRef.current]?.text : undefined;
  useEffect(() => {
    if (initialPageText) {
      speak(initialPageText, 'Read story page', { restart: true });
    }
    return () => stop();
    // Auto-read the initial/resumed page when opening a story, and stop speech on unmount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [story.id, initialDictation]);
  useEffect(() => { titleRef.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => { if (contentRef.current) contentRef.current.scrollTop = 0; }, [pageIndex]);
  useEffect(() => {
    if (dictation || !word) return;
    const timer = window.setTimeout(() => {
      const previousPage = story.pages[pageIndex - 1];
      const currentPage = story.pages[pageIndex];
      const upcomingPage = story.pages[pageIndex + 1];
      if (upcomingPage) prefetch(upcomingPage.text);
      if (previousPage) prefetch(previousPage.text);
      if (currentPage) prefetch(currentPage.text);
      if (pageIndex >= story.pages.length - 1) prefetch(story.check.prompt);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [dictation, pageIndex, prefetch, story.check.prompt, story.pages, word]);
  useEffect(() => {
    if (initialDictation) return;
    const saved = loadStoryProgress(story.id);
    saveStoryProgress(story.id, { ...saved, pageIndex: saved.pageIndex !== undefined && saved.pageIndex <= story.pages.length ? saved.pageIndex : 0, lastOpenedAt: new Date().toISOString() });
  }, [story.id, story.pages.length, initialDictation]);

  const page = story.pages[pageIndex];
  const isCheck = pageIndex === story.pages.length;
  const updateProgress = useCallback((next: typeof progress) => {
    setProgress(next);
    return saveStoryProgress(story.id, next);
  }, [story.id]);
  const moveTo = useCallback((index: number, autoRead = false) => {
    stop();
    setPageIndex(index);
    if (autoRead && story.pages[index]) {
      speak(story.pages[index].text, 'Read story page', { restart: true });
    }
    updateProgress({ ...progress, read: progress.read || index === story.pages.length, pageIndex: index, lastOpenedAt: new Date().toISOString() });
  }, [progress, speak, stop, story.pages, updateProgress]);

  const selectCheckOption = useCallback((index: number) => {
    const option = story.check.options[index];
    if (option === undefined) return;
    setAnswer(index);
    updateProgress({ ...progress, answer: { question: story.check.prompt, text: option, correct: index === story.check.correctIndex } });
  }, [progress, story.check.correctIndex, story.check.options, story.check.prompt, updateProgress]);

  useEffect(() => {
    if (dictation || !word) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (isImeComposing(event) || event.ctrlKey || event.altKey || event.metaKey) return;
      if (document.querySelector('[role="dialog"]')) return;

      if (event.key === 'Escape') {
        if (isTextEntryTarget(event.target)) {
          (event.target as HTMLElement).blur();
          return;
        }
        const openDetails = storySectionRef.current
          ? Array.from(storySectionRef.current.querySelectorAll<HTMLDetailsElement>('details[open]'))
          : [];
        if (openDetails.length > 0) {
          event.preventDefault();
          const innermost = openDetails[openDetails.length - 1];
          innermost.open = false;
          innermost.querySelector('summary')?.focus();
          return;
        }
        if (onExitStory) {
          event.preventDefault();
          stop();
          onExitStory();
        }
        return;
      }

      if (isTextEntryTarget(event.target) || isArrowCapturableTarget(event.target)) return;

      if (event.key === 'ArrowLeft') {
        if (pageIndex > 0) {
          event.preventDefault();
          if (!event.repeat) moveTo(pageIndex - 1, true);
        }
        return;
      }

      if (event.key === 'ArrowRight') {
        if (!isCheck) {
          event.preventDefault();
          if (!event.repeat) moveTo(pageIndex + 1, true);
        }
        return;
      }

      if ((event.key === 'r' || event.key === 'R') && !event.repeat) {
        event.preventDefault();
        if (isCheck) {
          speak(story.check.prompt, 'Read story question');
        } else if (page) {
          speak(page.text, 'Read story page');
        }
        return;
      }

      if (isCheck && !event.repeat && ['1', '2', '3', '4'].includes(event.key)) {
        const optionIndex = Number(event.key) - 1;
        if (optionIndex < story.check.options.length) {
          event.preventDefault();
          selectCheckOption(optionIndex);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [dictation, isCheck, moveTo, onExitStory, page, pageIndex, selectCheckOption, speak, stop, story.check.options.length, story.check.prompt, word]);

  const swipeHandlers = useHorizontalSwipe({
    disabled: dictation || !word,
    onSwipeLeft: () => {
      if (!isCheck) moveTo(pageIndex + 1, true);
    },
    onSwipeRight: () => {
      if (pageIndex > 0) moveTo(pageIndex - 1, true);
    },
  });

  if (!word) return <p>No stories for these words yet.</p>;

  const dictationItems = storyDictationItems[story.id] ?? [];
  if (dictation) return <DictationPractice source="story" sourceId={story.id} title={story.title}
    items={dictationItems} startItems={dictationItems} showChineseHelp={showChineseHelp} onEnableSpeech={onEnableSpeech}
    exitLabel={initialDictation ? 'Back to stories' : undefined}
    onExit={() => { if (initialDictation && onExitDictation) onExitDictation(); else { setDictation(false); requestAnimationFrame(() => dictationEntry.current?.focus()); } }}
    completionAction={isStorySequence ? <div className="dictation-next-story">{nextStory ? <>
      <p>Up next: {nextStory.title}</p><Button onClick={() => { stop(); nextStory.open(); }}>Next story</Button>
    </> : <p>You have reached the last story. Choose another story from the catalog or practise again.</p>}</div> : undefined}
    renderPicture={item => {
      const selected = dictationItems.find(entry => entry.id === item.id)!;
      const picture = story.pages[selected.pageIndex];
      return <img className="dictation-picture" src={picture.image} alt={picture.alt} width="512" height="512" />;
    }}
    renderTeaching={item => {
      const selected = dictationItems.find(entry => entry.id === item.id)!;
      return <>
        {showChineseHelp && selected.chinese && <p lang="zh" className="muted">{selected.chinese}</p>}
        {onReview && <><Button variant="secondary" loading={reviewFeedback === 'Saving...'} onClick={async () => {
          setReviewFeedback('Saving...');
          try { await onReview(word); setReviewFeedback('Added to word review.'); }
          catch { setReviewFeedback('Could not save. Please try again.'); }
        }}>Review this word</Button>{reviewFeedback && <p role="status">{reviewFeedback}</p>}</>}
      </>;
    }}
    renderContext={item => {
      const selected = dictationItems.find(entry => entry.id === item.id)!;
      const context = story.pages[selected.pageIndex];
      return <div className="dictation-context"><img src={context.image} alt={context.alt} width="512" height="512" />
        <p>{context.text}</p><SpeechButton text={context.text} label="Read source page" />
        {showChineseHelp && <p lang="zh" className="muted">{context.chinese}</p>}
        {context.semanticText && <aside aria-label={context.semanticText.accessibleSummary}><strong>{context.semanticText.label}</strong><ul>{context.semanticText.lines.map(line => <li key={line}>{line}</li>)}</ul></aside>}
      </div>;
    }} />;

  return (
    <section ref={storySectionRef} className="word-story" aria-label="Word story">
      <header className="story-heading">
        <div>
          <p className="muted">Week {story.week} · A short story {progress.read && '· Read'}</p>
          <h3 ref={titleRef} tabIndex={-1}>{story.title}</h3>
        </div>
        <div className="word-heading">
          <strong>{word.text}</strong>
          <PhoneticText value={word.phonetic} />
          <SpeechButton text={word.text} label={`Read story word ${word.text}`} />
        </div>
      </header>
      <details className="story-reading-help"><summary>Reading help</summary>
      <p>{story.definition}{showChineseHelp && ` · ${story.definitionChinese}`}</p>
      {story.contextSupport.length > 0 && <details className="story-context">
        <summary>A little help before reading</summary>
        {story.contextSupport.map((item) => <p key={item.text}><strong>{item.text}</strong> — {item.definition}
          {showChineseHelp && ` · ${item.chinese}`}
          <SpeechButton text={item.text} label={`Read story help word ${item.text}`} />
        </p>)}
      </details>}
      <details className="story-review">
        <summary>Words to read again: {story.reviewWordIds.join(', ')}</summary>
        <p className="muted">Need help with a word? Read it before the story.</p>
        {story.reviewWordIds.map((id) => {
          const reviewWord = words.find((entry) => entry.id === id);
          return reviewWord && <p key={id}><strong>{reviewWord.text}</strong> — {reviewWord.definition}
            {showChineseHelp && ` · ${reviewWord.chinese}`}
            <SpeechButton text={reviewWord.text} label={`Read story review word ${id}`} />
          </p>;
        })}
      </details>
      </details>
      <div ref={contentRef} className={`story-spread${isCheck ? ' story-check' : ''}`} tabIndex={0} role="region" aria-label="Story content" {...swipeHandlers}>
        {!isCheck && <img className="story-image" src={page.image} alt={page.alt} width="512" height="512" />}
        <div className="story-copy" aria-live="polite">
          {isCheck ? (
            <>
              <h4>Your turn</h4>
              {dictationItems.length > 0 && <Button ref={dictationEntry} variant="secondary" onClick={() => { stop(); setReviewFeedback(''); setDictation(true); }}>Practice dictation</Button>}
              <p>{story.check.prompt}<SpeechButton text={story.check.prompt} label="Read story question" /></p>
              {showChineseHelp && <p className="muted">{story.check.chinese}</p>}
              <div className="story-answers" role="group" aria-label="Story question answers">
                {story.check.options.map((option, index) => <AnswerOption key={option} type="button"
                  selected={answer === index} result={index === story.check.correctIndex ? 'correct' : 'retry'} onClick={() => selectCheckOption(index)}>{option}</AnswerOption>)}
              </div>
              {answer !== null && <p role="status">{answer === story.check.correctIndex ? story.check.success : story.check.retry}</p>}
              {answer === story.check.correctIndex && <div className="story-practice">
                <p>Now make your own sentence:</p>
                <strong>{story.practice}</strong>
                <TextArea label="Your sentence" id="story-sentence" rows={3} value={sentence} placeholder={story.practice}
                  onChange={(event) => { setSentence(event.target.value); setSaveFeedback(''); }} />
                <div className="story-practice-actions">
                  <Button variant="secondary" type="button" disabled={!sentence.trim()} onClick={() => {
                    const saved = updateProgress({ ...progress, sentence: sentence.trim() });
                    setSaveFeedback(saved ? 'Saved on this device.' : 'Kept for this visit.');
                  }}>Save my sentence</Button>
                  <SpeechButton text={sentence} label="Read my story sentence" />
                  {Boolean(progress.sentence?.trim() || (saveFeedback && sentence.trim())) && (
                    <StudyCardAction
                      eyebrow={`Story · ${word.text}`}
                      title={story.title}
                      lines={[(sentence.trim() || progress.sentence || '').trim()]}
                      highlightWord={word.text}
                      imageUrl={story.pages[0]?.image}
                      fileSlug={`story-${story.wordId}`}
                    />
                  )}
                </div>
                {saveFeedback && <p>{saveFeedback}</p>}
                <details><summary>One possible sentence</summary><p>{story.practiceExamples.join(' · ')}</p></details>
              </div>}
              <p className="muted">Story read. You can review the word again in Flashcards.</p>
              {onReview && <div>
                <Button variant="secondary" type="button" loading={reviewFeedback === 'Saving...'} loadingLabel="Saving..." onClick={async () => {
                  setReviewFeedback('Saving...');
                  try { await onReview(word); setReviewFeedback('Added to word review.'); }
                  catch { setReviewFeedback('Could not save. Please try again.'); }
                }}>Review this word</Button>
                {reviewFeedback && <p>{reviewFeedback}</p>}
              </div>}
            </>
          ) : (
            <>
              <p className="muted">{story.narrator}</p>
              {showChineseHelp && <p className="muted">{story.narratorChinese}</p>}
              <p className="story-sentence">{page.text.split(new RegExp(`\\b(${story.wordId})\\b`, 'i')).map((part, index) => part.toLowerCase() === story.wordId ? <mark key={index}>{part}</mark> : part)}</p>
              <SpeechButton text={page.text} label="Read story page" />
              {showChineseHelp && <p className="story-chinese">{page.chinese}</p>}
              {page.semanticText && <div className="story-record-region">
                {page.semanticText && <aside className="story-record" aria-label={page.semanticText.accessibleSummary}>
                  <strong>{page.semanticText.label}</strong>
                  {page.semanticText.lines.length > 0 && <ul>{page.semanticText.lines.map(line => <li key={line}>{line}</li>)}</ul>}
                </aside>}
              </div>}
            </>
          )}
        </div>
      </div>
      <nav className="story-navigation" aria-label="Story pages">
        <Button variant="secondary" type="button" disabled={pageIndex === 0} onClick={() => moveTo(pageIndex - 1, true)}>Previous page</Button>
        <span>{isCheck ? 'Your turn' : `${pageIndex + 1} / ${story.pages.length}`}</span>
        {isCheck && nextStory ? (
          <div className="story-navigation-end">
            <Button variant="secondary" type="button" onClick={() => {
              setAnswer(null);
              moveTo(0, true);
            }}>Read again</Button>
            <Button variant="primary" type="button" title={`Up next: ${nextStory.title}`} onClick={() => {
              stop();
              nextStory.open();
            }}>Next story</Button>
          </div>
        ) : (
          <Button variant="primary" type="button" onClick={() => {
            if (isCheck) setAnswer(null);
            moveTo(isCheck ? 0 : pageIndex + 1, true);
          }}>{isCheck ? 'Read again' : pageIndex === story.pages.length - 1 ? 'Finish story' : 'Next page'}</Button>
        )}
      </nav>
    </section>
  );
}
