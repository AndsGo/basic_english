import { Select, TextField } from './ui/TextFields';
import { Button } from './ui/Button';
import { useEffect, useMemo, useState } from 'react';
import { basicEnglishWordList } from '../content/basicEnglish850';
import { wordFlashcardImages } from '../content/wordFlashcardImages';
import { createWordReviewItem, hasActiveWordReviewItem, resolveReviewItem } from '../domain/review';
import type { Course, Word } from '../domain/types';
import type { ProgressRepository } from '../storage/progressRepository';
import { PhoneticText } from './PhoneticText';
import { SpeechButton } from './SpeechButton';
import { WordFlashcards } from './WordFlashcards';
import { StoryLibrary } from './StoryLibrary';
import { wordStories } from '../content/wordStories';

export type WordsMode = 'list' | 'flashcards' | 'library' | 'stories';
export interface WordsLaunchRequest {
  nonce: number;
  mode: WordsMode;
  storyId?: string;
  openStarterStory?: boolean;
}
type LibraryFilter = 'all' | 'course' | 'future';
type ListStoryFilter = 'all' | 'stories';

const LIBRARY_VISIBLE_LIMIT = 120;
const LIST_VISIBLE_LIMIT = 120;

export function WordsPage({
  course,
  repository,
  showChineseHelp = false,
  imageByWordId = wordFlashcardImages,
  launchRequest,
  onProgressChange,
  onEnableSpeech,
}: {
  course: Course;
  repository: ProgressRepository;
  showChineseHelp?: boolean;
  imageByWordId?: Partial<Record<string, string>>;
  launchRequest?: WordsLaunchRequest | null;
  onProgressChange?: () => void;
  onEnableSpeech?: () => void;
}) {
  const availableStories = useMemo(
    () =>
      wordStories
        .filter((story) => course.words.some((word) => word.id === story.wordId))
        .sort((left, right) => left.week - right.week || left.courseWeek - right.courseWeek),
    [course.words],
  );
  const [mode, setMode] = useState<WordsMode>(() => launchRequest?.mode ?? 'list');
  const [selectedStoryId, setSelectedStoryId] = useState<string | undefined>(() =>
    launchRequest?.openStarterStory
      ? launchRequest.storyId ?? availableStories[0]?.id
      : launchRequest?.storyId,
  );
  const [listQuery, setListQuery] = useState('');
  const [listStage, setListStage] = useState('all');
  const [listStoryFilter, setListStoryFilter] = useState<ListStoryFilter>('all');
  const [listLimit, setListLimit] = useState(LIST_VISIBLE_LIMIT);
  const [libraryQuery, setLibraryQuery] = useState('');
  const [libraryFilter, setLibraryFilter] = useState<LibraryFilter>('all');
  const [libraryLimit, setLibraryLimit] = useState(LIBRARY_VISIBLE_LIMIT);

  useEffect(() => {
    if (!launchRequest) return;
    setMode(launchRequest.mode);
    setSelectedStoryId(
      launchRequest.openStarterStory
        ? launchRequest.storyId ?? availableStories[0]?.id
        : launchRequest.storyId,
    );
  }, [availableStories, launchRequest]);
  const storyWordIds = useMemo(() => new Set(availableStories.map((story) => story.wordId)), [availableStories]);
  const normalizedListQuery = listQuery.trim().toLowerCase();
  const filteredCourseWords = useMemo(
    () =>
      course.words.filter((word) => {
        if (listStoryFilter === 'stories' && !storyWordIds.has(word.id)) return false;
        if (listStage !== 'all' && Math.ceil(word.weekIntroduced / 13) !== Number(listStage)) return false;
        if (!normalizedListQuery) return true;
        return (
          word.text.toLowerCase().includes(normalizedListQuery) ||
          word.definition.toLowerCase().includes(normalizedListQuery) ||
          word.chinese.toLowerCase().includes(normalizedListQuery)
        );
      }),
    [course.words, listStage, listStoryFilter, normalizedListQuery, storyWordIds],
  );
  const visibleCourseWords = filteredCourseWords.slice(0, listLimit);

  const courseWordByText = useMemo(
    () => new Map(course.words.map((word) => [word.text.toLowerCase(), word])),
    [course.words],
  );
  const coveredCoreWords = useMemo(
    () => new Set(basicEnglishWordList.filter((word) => courseWordByText.has(word))),
    [courseWordByText],
  );
  const coveragePercent = Math.round((coveredCoreWords.size / basicEnglishWordList.length) * 1000) / 10;
  const normalizedLibraryQuery = libraryQuery.trim().toLowerCase();
  const libraryEntries = basicEnglishWordList
    .filter((word) => {
      const inCourse = coveredCoreWords.has(word);
      if (libraryFilter === 'course' && !inCourse) return false;
      if (libraryFilter === 'future' && inCourse) return false;
      return normalizedLibraryQuery.length === 0 || word.includes(normalizedLibraryQuery);
    })
    .map((word) => ({ word, courseWord: courseWordByText.get(word) }));
  const visibleLibraryEntries = libraryEntries.slice(0, libraryLimit);

  const saveWordMark = async (word: Word, status: 'known' | 'review') => {
    const now = new Date().toISOString();

    await repository.saveWordProgress({
      id: word.id,
      wordId: word.id,
      status,
      seenCount: 1,
      correctCount: status === 'known' ? 1 : 0,
      lastSeenAt: now,
      updatedAt: now,
    });

    const activeItems = await repository.listReviewItems('active');

    if (status === 'review') {
      if (!hasActiveWordReviewItem(activeItems, word.id)) {
        await repository.saveReviewItem(
          createWordReviewItem({ wordId: word.id, wordText: word.text, sourceDayId: 'words-page', now }),
        );
      }
    } else {
      await Promise.all(
        activeItems
          .filter((item) => hasActiveWordReviewItem([item], word.id))
          .map((item) => repository.saveReviewItem(resolveReviewItem(item, now))),
      );
    }

    onProgressChange?.();
  };

  return (
    <section className="panel words-page">
      <div className="section-header">
        <h2>{mode === 'stories' ? 'Stories for everyday life' : 'Course Words'}</h2>
        <div className="segmented-control words-view-modes" aria-label="Words view mode">
          <Button variant="secondary"
            type="button"
            aria-pressed={mode === 'list'}
            onClick={() => setMode('list')}>
            List
          </Button>
          <Button variant="secondary"
            type="button"
            aria-pressed={mode === 'flashcards'}
            onClick={() => setMode('flashcards')}>
            Flashcards
          </Button>
          <Button variant="secondary"
            type="button"
            aria-pressed={mode === 'library'}
            onClick={() => setMode('library')}>
            850 Library
          </Button>
          <Button variant="secondary" type="button"
            aria-pressed={mode === 'stories'} onClick={() => { setSelectedStoryId(undefined); setMode('stories'); }}>
            Stories
          </Button>
        </div>
      </div>
      {mode === 'stories' ? (
        <StoryLibrary key={selectedStoryId ?? 'catalog'} stories={availableStories} words={course.words} showChineseHelp={showChineseHelp}
          initialStoryId={selectedStoryId} onReview={(word) => saveWordMark(word, 'review')} onEnableSpeech={onEnableSpeech} />
      ) : mode === 'flashcards' ? (
        <WordFlashcards
          words={course.words}
          imageByWordId={imageByWordId}
          showChineseHelp={showChineseHelp}
          onKnow={(word) => saveWordMark(word, 'known')}
          onReview={(word) => saveWordMark(word, 'review')}
          onEnableSpeech={onEnableSpeech}
        />
      ) : mode === 'library' ? (
        <div className="basic-library">
          <div className="basic-library-header">
            <div>
              <h3>Basic English 850 Library</h3>
              <p className="muted">Core vocabulary coverage across the current 52-week course.</p>
            </div>
            <div className="basic-library-stats" aria-label="Basic English 850 coverage">
              <strong>{coveredCoreWords.size} / {basicEnglishWordList.length}</strong>
              <span>{coveragePercent}% course coverage</span>
              <span>{basicEnglishWordList.length - coveredCoreWords.size} future words</span>
            </div>
          </div>

          <div className="basic-library-controls">
            <TextField label="Search"
                type="search"
                aria-label="Search Basic English 850 words"
                value={libraryQuery}
                onChange={(event) => {
                  setLibraryQuery(event.target.value);
                  setLibraryLimit(LIBRARY_VISIBLE_LIMIT);
                }}
                placeholder="word" />
            <div className="segmented-control" aria-label="Basic English library filter">
              <Button variant="secondary"
                type="button"
                aria-pressed={libraryFilter === 'all'}
                onClick={() => { setLibraryFilter('all'); setLibraryLimit(LIBRARY_VISIBLE_LIMIT); }}>
                All
              </Button>
              <Button variant="secondary"
                type="button"
                aria-pressed={libraryFilter === 'course'}
                onClick={() => { setLibraryFilter('course'); setLibraryLimit(LIBRARY_VISIBLE_LIMIT); }}>
                In Course
              </Button>
              <Button variant="secondary"
                type="button"
                aria-pressed={libraryFilter === 'future'}
                onClick={() => { setLibraryFilter('future'); setLibraryLimit(LIBRARY_VISIBLE_LIMIT); }}>
                Future
              </Button>
            </div>
          </div>

          <p className="helper-text" role="status">
            Showing {visibleLibraryEntries.length} of {libraryEntries.length} matching words.
          </p>

          {visibleLibraryEntries.length > 0 ? (
            <ul className="basic-library-list">
              {visibleLibraryEntries.map(({ word, courseWord }) => (
                <li
                  key={word}
                  className="basic-library-item"
                  aria-label={`${word} ${courseWord ? 'in course' : 'future'}`}
                >
                  <strong>{word}</strong>
                  <span className="status-pill">{courseWord ? `Week ${courseWord.weekIntroduced}` : 'Future'}</span>
                  {courseWord && <small>{courseWord.definition}</small>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">No words match this filter.</p>
          )}
          {visibleLibraryEntries.length < libraryEntries.length && (
            <Button variant="secondary" type="button"
              onClick={() => setLibraryLimit((limit) => limit + LIBRARY_VISIBLE_LIMIT)}>
              Show more
            </Button>
          )}
        </div>
      ) : (
        <div className="course-words-list">
          {course.words.length > 20 && (
            <>
              <div className="words-list-controls">
                <TextField
                  label="Search words"
                  type="search"
                  aria-label="Search course words"
                  value={listQuery}
                  onChange={(event) => {
                    setListQuery(event.target.value);
                    setListLimit(LIST_VISIBLE_LIMIT);
                  }}
                  placeholder="Word, meaning, or Chinese"
                />
                <Select
                  label="Course stage"
                  value={listStage}
                  onChange={(event) => {
                    setListStage(event.target.value);
                    setListLimit(LIST_VISIBLE_LIMIT);
                  }}
                >
                  <option value="all">All weeks</option>
                  {[1, 2, 3, 4].map((stage) => (
                    <option key={stage} value={stage}>
                      Weeks {(stage - 1) * 13 + 1}–{stage * 13}
                    </option>
                  ))}
                </Select>
                <div className="segmented-control words-story-filter" aria-label="Course words filter">
                  <Button
                    variant="secondary"
                    type="button"
                    aria-pressed={listStoryFilter === 'all'}
                    onClick={() => {
                      setListStoryFilter('all');
                      setListLimit(LIST_VISIBLE_LIMIT);
                    }}
                  >
                    All words
                  </Button>
                  <Button
                    variant="secondary"
                    type="button"
                    aria-pressed={listStoryFilter === 'stories'}
                    onClick={() => {
                      setListStoryFilter('stories');
                      setListLimit(LIST_VISIBLE_LIMIT);
                    }}
                  >
                    With story
                  </Button>
                </div>
              </div>
              <p className="helper-text" role="status">
                Showing {visibleCourseWords.length} of {filteredCourseWords.length} words.
              </p>
            </>
          )}
          {visibleCourseWords.length > 0 ? (
            <div className="word-bank">
              {visibleCourseWords.map((word) => (
                <article className="word-bank-item" key={word.id}>
                  <strong className="word-heading">
                    <span>{word.text}</span>
                    <PhoneticText value={word.phonetic} />
                    <SpeechButton text={word.text} label={`Read word ${word.text}`} />
                  </strong>
                  <span>
                    {word.definition}
                    <SpeechButton text={word.definition} label={`Read definition for ${word.text}`} />
                  </span>
                  {showChineseHelp && <span>Chinese: {word.chinese}</span>}
                  <small>
                    {word.example}
                    <SpeechButton text={word.example} label={`Read example for ${word.text}`} />
                  </small>
                  {availableStories.filter((story) => story.wordId === word.id).map((story) => <Button variant="secondary" key={story.id} type="button" onClick={() => {
                    setSelectedStoryId(story.id);
                    setMode('stories');
                  }}>Read a story with {word.text}</Button>)}
                </article>
              ))}
            </div>
          ) : (
            <div className="catalog-empty">
              <p className="muted">No course words match this filter.</p>
              <Button
                variant="secondary"
                type="button"
                onClick={() => {
                  setListQuery('');
                  setListStage('all');
                  setListStoryFilter('all');
                  setListLimit(LIST_VISIBLE_LIMIT);
                }}
              >
                Clear filters
              </Button>
            </div>
          )}
          {(visibleCourseWords.length < filteredCourseWords.length || listLimit > LIST_VISIBLE_LIMIT) && (
            <div className="words-list-footer">
              {visibleCourseWords.length < filteredCourseWords.length && (
                <Button
                  variant="secondary"
                  type="button"
                  onClick={() => setListLimit((limit) => limit + LIST_VISIBLE_LIMIT)}
                >
                  Show more words
                </Button>
              )}
              {visibleCourseWords.length > 24 && (
                <Button
                  variant="quiet"
                  type="button"
                  onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
                >
                  Back to top
                </Button>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
