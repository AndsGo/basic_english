import { TextField, Select } from './ui/TextFields';
import { Button } from './ui/Button';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { WordStoryContent } from '../content/wordStories';
import type { Word } from '../domain/types';
import { loadStoryProgress, type StoryProgress } from '../storage/storyProgress';
import {
  getStoryStatusBadgeLabel,
  getStoryTrainingStage,
  loadAllStoryDictationMemory,
  selectRecommendedStory,
} from '../domain/storyMemory';
import { PhoneticText } from './PhoneticText';
import { SpeechButton } from './SpeechButton';
import { useSpeech } from '../speech/SpeechProvider';
import { WordStory } from './WordStory';
import { storyDictationItems } from '../content/dictation';
import { isArrowCapturableTarget, isImeComposing, isInteractiveControlTarget, isTextEntryTarget } from '../utils/interaction';

export function StoryLibrary({
  stories,
  words,
  showChineseHelp,
  currentWeek = 1,
  initialStoryId,
  initialMode = 'reading',
  onReview,
  onEnableSpeech,
}: {
  stories: WordStoryContent[];
  words: Word[];
  showChineseHelp: boolean;
  currentWeek?: number;
  initialStoryId?: string;
  initialMode?: 'reading' | 'dictation';
  onReview: (word: Word) => Promise<void>;
  onEnableSpeech?: () => void;
}) {
  const [selectedId, setSelectedId] = useState(initialStoryId);
  const [reading, setReading] = useState(Boolean(initialStoryId));
  const [mode, setMode] = useState<'reading' | 'dictation'>(initialMode);
  const [autoPlayResume, setAutoPlayResume] = useState(false);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('all');
  const [phase, setPhase] = useState('all');
  const { prefetch, speak, stop } = useSpeech();
  const catalogScroll = useRef(0);
  const openedCard = useRef<HTMLButtonElement | null>(null);
  const openedId = useRef<string | undefined>(undefined);
  const introSectionRef = useRef<HTMLElement>(null);
  const readStoryButtonRef = useRef<HTMLButtonElement>(null);
  const pickerPointerDownRef = useRef(false);
  const selected = stories.find(story => story.id === selectedId);
  const target = words.find(word => word.id === selected?.wordId);

  const returnToCatalog = useCallback(() => {
    stop();
    setAutoPlayResume(false);
    setSelectedId(undefined);
    setReading(false);
  }, [stop]);

  useEffect(() => {
    if (!selected || reading || mode === 'dictation') return;
    const saved = loadStoryProgress(selected.id);
    const startIdx = saved.pageIndex !== undefined && saved.pageIndex < selected.pages.length ? saved.pageIndex : 0;
    const startPage = selected.pages[startIdx];
    if (startPage) prefetch(startPage.text);
  }, [mode, prefetch, reading, selected]);

  const selectedIndex = stories.findIndex(story => story.id === selectedId);
  const nextReadingStory = selectedIndex >= 0
    ? stories.slice(selectedIndex + 1).find(story => words.some(word => word.id === story.wordId))
    : undefined;
  const nextDictationStory = selectedIndex >= 0
    ? stories.slice(selectedIndex + 1).find(story => storyDictationItems[story.id]?.length && words.some(word => word.id === story.wordId))
    : undefined;
  const activeNextStory = mode === 'dictation' ? nextDictationStory : nextReadingStory;

  useLayoutEffect(() => {
    if (!selectedId && openedCard.current) {
      window.scrollTo(0, catalogScroll.current);
      openedCard.current.focus({ preventScroll: true });
    } else if (selectedId) window.scrollTo(0, 0);
  }, [selectedId]);

  useEffect(() => {
    if (!selected || !target || reading) return;
    readStoryButtonRef.current?.focus({ preventScroll: true });

    const handleIntroKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || isImeComposing(event) || event.ctrlKey || event.altKey || event.metaKey) return;
      if (document.querySelector('[role="dialog"]')) return;

      if (event.key === 'Escape') {
        const openDetails = introSectionRef.current
          ? Array.from(introSectionRef.current.querySelectorAll<HTMLDetailsElement>('details[open]'))
          : [];
        if (openDetails.length > 0) {
          event.preventDefault();
          const innermost = openDetails[openDetails.length - 1];
          innermost.open = false;
          innermost.querySelector('summary')?.focus();
          return;
        }
        event.preventDefault();
        returnToCatalog();
        return;
      }

      if (isTextEntryTarget(event.target) || isArrowCapturableTarget(event.target)) return;

      if (event.key === 'ArrowRight' || ((event.key === 'Enter' || event.key === ' ') && !isInteractiveControlTarget(event.target))) {
        event.preventDefault();
        if (!event.repeat) {
          stop();
          setReading(true);
        }
        return;
      }

      if ((event.key === 'r' || event.key === 'R') && !event.repeat) {
        event.preventDefault();
        speak(target.text, `Read story word ${target.text}`, { restart: true });
        return;
      }

      if ((event.key === 's' || event.key === 'S') && !event.repeat) {
        event.preventDefault();
        speak(target.text, `Read story word ${target.text}`, { restart: true, rate: 'slow' });
      }
    };

    window.addEventListener('keydown', handleIntroKeyDown);
    return () => window.removeEventListener('keydown', handleIntroKeyDown);
  }, [reading, returnToCatalog, selected, speak, stop, target]);

  const dictationEligibleIds = useMemo(
    () => new Set(stories.filter(story => Boolean(storyDictationItems[story.id]?.length)).map(story => story.id)),
    [stories],
  );

  if (selected && target) {
    const progress = loadStoryProgress(selected.id);
    return <div className={reading ? 'story-reader-view' : 'story-intro-view'}>
      <div className="story-reader-toolbar">
        {mode !== 'dictation' && <Button variant="secondary" type="button" onClick={returnToCatalog}>Back to stories</Button>}
        {reading && <Select label="Choose a story" fieldClassName="story-picker" value={selected.id}
          onPointerDown={() => { pickerPointerDownRef.current = true; }}
          onBlur={() => { pickerPointerDownRef.current = false; }}
          onChange={event => {
            const pickedWithPointer = pickerPointerDownRef.current;
            pickerPointerDownRef.current = false;
            setAutoPlayResume(false);
            setSelectedId(event.target.value);
            if (pickedWithPointer) event.currentTarget.blur();
          }}>
            {stories.filter(story => mode !== 'dictation' || storyDictationItems[story.id]?.length).map(story => <option key={story.id} value={story.id}>Week {story.week} · {story.wordId} · {story.title}</option>)}
          </Select>}
      </div>
      {reading ? <WordStory key={`${selected.id}-${mode}`} story={selected} words={words} showChineseHelp={showChineseHelp} onReview={onReview} onEnableSpeech={onEnableSpeech}
        initialDictation={mode === 'dictation'} autoPlayOnResume={autoPlayResume} onExitDictation={returnToCatalog} onExitStory={returnToCatalog} isStorySequence
        nextStory={activeNextStory ? { title: activeNextStory.title, open: () => { setAutoPlayResume(true); setSelectedId(activeNextStory.id); setReading(true); } } : undefined} /> :
        <section ref={introSectionRef} className="story-intro" aria-label="Before reading">
          <img src={selected.pages[0].image} alt={selected.pages[0].alt} width="512" height="512" />
          <div>
            <p className="eyebrow">Read after Week {selected.courseWeek} · {selected.pages.length} pages</p>
            <h2>{selected.title}</h2>
            <div className="word-heading"><strong>{target.text}</strong><PhoneticText value={target.phonetic} /><SpeechButton text={target.text} label={`Read story word ${target.text}`} /></div>
            <p>{selected.definition}</p>
            {showChineseHelp && <p className="muted">{selected.definitionChinese}</p>}
            <p className="muted">Words to read again: {selected.reviewWordIds.join(', ')}</p>
            {selected.contextSupport.length > 0 && <details><summary>A little help before reading</summary>{selected.contextSupport.map(item => <p key={item.text}><strong>{item.text}</strong> — {item.definition}{showChineseHelp && ` · ${item.chinese}`}<SpeechButton text={item.text} label={`Read story help word ${item.text}`} /></p>)}</details>}
            <Button ref={readStoryButtonRef} variant="primary" type="button" onClick={() => setReading(true)}>{progress.pageIndex !== undefined && progress.pageIndex < selected.pages.length ? 'Continue reading' : 'Read story'}</Button>
            <p className="helper-text">Story pages read aloud when speech is enabled.</p>
          </div>
        </section>}
    </div>;
  }

  const nowIso = new Date().toISOString();
  const dictationById = loadAllStoryDictationMemory();
  const progressById: Record<string, StoryProgress> = {};
  for (const story of stories) {
    progressById[story.id] = loadStoryProgress(story.id);
  }

  const recommended = selectRecommendedStory({
    stories,
    progressById,
    dictationById,
    dictationEligibleIds,
    currentWeek,
    now: nowIso,
  });

  const visible = stories.filter(story => {
    const progress = progressById[story.id];
    const stage = getStoryTrainingStage(progress, dictationById[story.id]);
    const matchesStatus =
      status === 'all' ||
      (status === 'read' && progress.read) ||
      (status === 'unread' && !progress.read) ||
      (status === 'dictated' && (stage === 'practiced' || stage === 'mastered')) ||
      (status === 'mastered' && stage === 'mastered');
    return (
      (mode !== 'dictation' || Boolean(storyDictationItems[story.id]?.length)) &&
      `${story.title} ${story.wordId}`.toLowerCase().includes(query.trim().toLowerCase()) &&
      matchesStatus &&
      (phase === 'all' || Math.ceil(story.courseWeek / 13) === Number(phase))
    );
  });

  const showUpNext = Boolean(recommended && !query.trim() && status === 'all' && phase === 'all');

  return <section className="story-library" aria-label="Story library">
    <header className="catalog-heading"><p className="muted">One word to learn. Familiar words to read again.</p></header>
    {showUpNext && recommended && (
      <article className="story-up-next" aria-label="Recommended story">
        <img
          src={recommended.story.pages[0].image}
          alt={recommended.story.pages[0].alt}
          width="512"
          height="512"
          loading="lazy"
        />
        <div className="story-up-next-body">
          <p className="eyebrow">Up next · {recommended.reason}</p>
          <h3>{recommended.story.title}</h3>
          <p className="muted">
            Learn <strong>{recommended.story.wordId}</strong> · {recommended.story.pages.length} pages
          </p>
        </div>
        <Button
          variant="primary"
          type="button"
          onClick={() => {
            catalogScroll.current = window.scrollY;
            setAutoPlayResume(false);
            setMode(recommended.action);
            setSelectedId(recommended.story.id);
            setReading(recommended.action === 'dictation');
          }}
        >
          {recommended.action === 'dictation'
            ? 'Start sentence dictation'
            : recommended.stage === 'in_progress'
              ? 'Continue recommended story'
              : 'Start recommended story'}
        </Button>
      </article>
    )}
    <div className="dictation-actions" aria-label="Story practice mode">
      <Button variant="secondary" aria-pressed={mode === 'reading'} onClick={() => setMode('reading')}>Reading</Button>
      <Button variant="secondary" aria-pressed={mode === 'dictation'} onClick={() => setMode('dictation')}>Dictation</Button>
    </div>
    {mode === 'dictation' && <p>Choose a story to practise dictation. After finishing, continue to the next story in catalog order.</p>}
    <div className="story-filters">
      <TextField label="Search stories" type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Title or word" />
      <Select label="Reading status" value={status} onChange={event => setStatus(event.target.value)}>
        <option value="all">All stories</option>
        <option value="unread">Unread</option>
        <option value="read">Read</option>
        <option value="dictated">Dictated</option>
        <option value="mastered">Mastered</option>
      </Select>
      <Select label="Course stage" value={phase} onChange={event => setPhase(event.target.value)}><option value="all">All stages</option>{[1, 2, 3, 4].map(number => <option key={number} value={number}>Weeks {(number - 1) * 13 + 1}–{number * 13}</option>)}</Select>
    </div>
    <p className="helper-text" role="status">{visible.length} stories</p>
    <div className="story-cover-grid">
      {visible.map(story => {
        const progress = progressById[story.id];
        const statusLabel = getStoryStatusBadgeLabel(progress, nowIso, dictationById[story.id]);
        return <button className="story-cover" type="button" key={story.id} aria-label={`${mode === 'dictation' ? 'Practise dictation' : 'Open story'} ${story.title}`} ref={node => { if (node && openedId.current === story.id) openedCard.current = node; }}
          onClick={event => { catalogScroll.current = window.scrollY; openedId.current = story.id; openedCard.current = event.currentTarget; setAutoPlayResume(false); setSelectedId(story.id); setReading(mode === 'dictation'); }}>
          <img src={story.pages[0].image} alt={story.pages[0].alt} width="512" height="512" loading="lazy" />
          <span className="story-cover-meta">Week {story.week} · {story.pages.length} pages <span>{statusLabel}</span></span>
          <strong>{story.title}</strong><span className="muted">Learn <b>{story.wordId}</b> · Read after Week {story.courseWeek}</span>
          {mode === 'dictation' && <span>Practise dictation · {storyDictationItems[story.id].length} pages</span>}
        </button>;
      })}
    </div>
    {visible.length === 0 && <div className="catalog-empty"><h3>No stories match these filters.</h3><Button variant="secondary" type="button" onClick={() => { setQuery(''); setStatus('all'); setPhase('all'); }}>Clear filters</Button></div>}
  </section>;
}
