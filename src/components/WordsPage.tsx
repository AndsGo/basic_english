import { Select, TextField } from './ui/TextFields';
import { Button } from './ui/Button';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { basicEnglishWordList } from '../content/basicEnglish850';
import { wordFlashcardImages } from '../content/wordFlashcardImages';
import { storyDictationItems } from '../content/dictation';
import { createWordReviewItem, hasActiveWordReviewItem, resolveReviewItem } from '../domain/review';
import { getCurrentDayId } from '../domain/progress';
import type { Course, Word } from '../domain/types';
import {
  applyDictationOutcomeToWordMemory,
  applyManualWordMarkToMemory,
  buildSourceDayByWordId,
  buildWordMemoryLedger,
  getWordAccuracyPercent,
  getWordMemoryStageLabel,
  isWordMemoryDue,
  toSyncedWordMasteryProgress,
  toWordProgressRecord,
  type WordMemorySnapshot,
  type WordMemoryTransition,
} from '../domain/wordMemory';
import {
  loadAllStoryDictationMemory,
  selectRecommendedStory,
} from '../domain/storyMemory';
import { loadStoryProgress, type StoryProgress } from '../storage/storyProgress';
import type { ProgressRepository, WordProgress } from '../storage/progressRepository';
import { PhoneticText } from './PhoneticText';
import { SpeechButton } from './SpeechButton';
import type { DictationItemOutcomeEvent } from './DictationPractice';
import { WordFlashcards } from './WordFlashcards';
import { WordPracticeDashboard } from './WordPracticeDashboard';
import { StoryLibrary } from './StoryLibrary';
import { wordStories } from '../content/wordStories';

export type WordsMode = 'practice' | 'list' | 'flashcards' | 'library' | 'stories';
export interface WordsLaunchRequest {
  nonce: number;
  mode: WordsMode;
  storyId?: string;
  storyMode?: 'reading' | 'dictation';
  openStarterStory?: boolean;
}
type LibraryFilter = 'all' | 'course' | 'future';
type ListStoryFilter = 'all' | 'stories';
type ListMemoryFilter = 'all' | 'due' | 'weak' | 'new' | 'learning' | 'mastered';

const LIBRARY_VISIBLE_LIMIT = 120;
const LIST_VISIBLE_LIMIT = 120;

export function WordsPage({
  course,
  repository,
  completedDayIds,
  showChineseHelp = false,
  imageByWordId = wordFlashcardImages,
  launchRequest,
  onProgressChange,
  onEnableSpeech,
}: {
  course: Course;
  repository: ProgressRepository;
  completedDayIds?: string[];
  showChineseHelp?: boolean;
  imageByWordId?: Partial<Record<string, string>>;
  launchRequest?: WordsLaunchRequest | null;
  onProgressChange?: () => void;
  onEnableSpeech?: () => void;
}) {
  const currentWeek = useMemo(() => {
    const orderedDayIds = course.weeks.flatMap((week) => week.days.map((day) => day.id));
    if (orderedDayIds.length === 0) return 1;
    const currentDayId = getCurrentDayId(completedDayIds ?? [], orderedDayIds);
    return course.weeks.find((week) => week.days.some((day) => day.id === currentDayId))?.number ?? 1;
  }, [completedDayIds, course.weeks]);

  const availableStories = useMemo(
    () =>
      wordStories
        .filter((story) => course.words.some((word) => word.id === story.wordId))
        .sort((left, right) => left.week - right.week || left.courseWeek - right.courseWeek),
    [course.words],
  );

  const [mode, setMode] = useState<WordsMode>(() => launchRequest?.mode ?? 'practice');
  const [selectedStoryId, setSelectedStoryId] = useState<string | undefined>(() =>
    launchRequest?.openStarterStory
      ? launchRequest.storyId ?? availableStories[0]?.id
      : launchRequest?.storyId,
  );
  const [storyInitialMode, setStoryInitialMode] = useState<'reading' | 'dictation'>(
    () => launchRequest?.storyMode ?? 'reading',
  );
  const [listQuery, setListQuery] = useState('');
  const [listStage, setListStage] = useState('all');
  const [listMemoryFilter, setListMemoryFilter] = useState<ListMemoryFilter>('all');
  const [listStoryFilter, setListStoryFilter] = useState<ListStoryFilter>('all');
  const [listLimit, setListLimit] = useState(LIST_VISIBLE_LIMIT);
  const [libraryQuery, setLibraryQuery] = useState('');
  const [libraryFilter, setLibraryFilter] = useState<LibraryFilter>('all');
  const [libraryLimit, setLibraryLimit] = useState(LIBRARY_VISIBLE_LIMIT);

  const sourceDayByWordId = useMemo(() => buildSourceDayByWordId(course), [course]);
  const wordProgressByIdRef = useRef<Map<string, WordProgress>>(new Map());
  const [ledger, setLedger] = useState<Map<string, WordMemorySnapshot>>(() =>
    buildWordMemoryLedger({
      course,
      completedDayIds,
      now: new Date().toISOString(),
    }),
  );
  const ledgerRef = useRef(ledger);
  ledgerRef.current = ledger;

  const refreshMemoryLedger = useCallback(async () => {
    const [wordProgressList, masteryProgressList, activeReviewItems] = await Promise.all([
      repository.listWordProgress ? repository.listWordProgress() : repository.listReviewWords(),
      repository.listMasteryProgress(),
      repository.listReviewItems('active'),
    ]);
    const wpMap = new Map<string, WordProgress>();
    for (const item of wordProgressList ?? []) {
      wpMap.set(item.wordId || item.id, item);
    }
    wordProgressByIdRef.current = wpMap;

    const nextLedger = buildWordMemoryLedger({
      course,
      wordProgressList: wordProgressList ?? [],
      masteryProgressList: masteryProgressList ?? [],
      activeReviewItems: activeReviewItems ?? [],
      completedDayIds,
      now: new Date().toISOString(),
    });
    ledgerRef.current = nextLedger;
    setLedger(nextLedger);
  }, [completedDayIds, course, repository]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [wordProgressList, masteryProgressList, activeReviewItems] = await Promise.all([
        repository.listWordProgress ? repository.listWordProgress() : repository.listReviewWords(),
        repository.listMasteryProgress(),
        repository.listReviewItems('active'),
      ]);
      if (cancelled) return;
      const wpMap = new Map<string, WordProgress>();
      for (const item of wordProgressList ?? []) {
        wpMap.set(item.wordId || item.id, item);
      }
      wordProgressByIdRef.current = wpMap;
      const nextLedger = buildWordMemoryLedger({
        course,
        wordProgressList: wordProgressList ?? [],
        masteryProgressList: masteryProgressList ?? [],
        activeReviewItems: activeReviewItems ?? [],
        completedDayIds,
        now: new Date().toISOString(),
      });
      ledgerRef.current = nextLedger;
      setLedger(nextLedger);
    })();
    return () => {
      cancelled = true;
    };
  }, [completedDayIds, course, repository]);

  useEffect(() => {
    if (!launchRequest) return;
    setMode(launchRequest.mode);
    setStoryInitialMode(launchRequest.storyMode ?? 'reading');
    setSelectedStoryId(
      launchRequest.openStarterStory
        ? launchRequest.storyId ?? availableStories[0]?.id
        : launchRequest.storyId,
    );
  }, [availableStories, launchRequest]);

  const persistSnapshotToRepository = useCallback(
    async (word: Word, snapshot: WordMemorySnapshot, now: string, manageReviewItem?: 'add' | 'resolve_if_strong') => {
      const existingWp = wordProgressByIdRef.current.get(word.id) ?? null;
      const nextWp = toWordProgressRecord(snapshot, existingWp);
      wordProgressByIdRef.current.set(word.id, nextWp);

      const nextLedger = new Map(ledgerRef.current);
      nextLedger.set(word.id, snapshot);
      ledgerRef.current = nextLedger;
      setLedger(nextLedger);

      await repository.saveWordProgress(nextWp);

      const existingMp = await repository.getMasteryProgress('word', word.id);
      const nextMp = toSyncedWordMasteryProgress(snapshot, existingMp, now);
      if (nextMp) {
        await repository.saveMasteryProgress(nextMp);
      }

      if (manageReviewItem === 'add') {
        const activeItems = await repository.listReviewItems('active');
        if (!hasActiveWordReviewItem(activeItems, word.id)) {
          await repository.saveReviewItem(
            createWordReviewItem({ wordId: word.id, wordText: word.text, sourceDayId: 'words-page', now }),
          );
        }
      } else if (manageReviewItem === 'resolve_if_strong') {
        const activeItems = await repository.listReviewItems('active');
        await Promise.all(
          activeItems
            .filter((item) => hasActiveWordReviewItem([item], word.id))
            .map((item) => repository.saveReviewItem(resolveReviewItem(item, now))),
        );
      }

      onProgressChange?.();
    },
    [onProgressChange, repository],
  );

  const saveWordMark = useCallback(
    async (word: Word, action: 'known' | 'review' | 'mastered') => {
      const now = new Date().toISOString();
      const current =
        ledgerRef.current.get(word.id) ?? {
          wordId: word.id,
          stage: 'new',
          isWeak: false,
          consecutiveCorrect: 0,
          attempts: 0,
          firstTryCorrectCount: 0,
          retryCorrectCount: 0,
          wrongCount: 0,
          sourceDayId: sourceDayByWordId.get(word.id) ?? 'words-practice',
        };
      const updated = applyManualWordMarkToMemory(current, action, now);
      await persistSnapshotToRepository(
        word,
        updated,
        now,
        action === 'review' ? 'add' : 'resolve_if_strong',
      );
    },
    [persistSnapshotToRepository, sourceDayByWordId],
  );

  const recordDictationOutcome = useCallback(
    async (event: DictationItemOutcomeEvent): Promise<WordMemoryTransition | null> => {
      if (event.isRetryRound) return null;
      const word = course.words.find((entry) => entry.id === event.itemId);
      if (!word) return null;
      const now = new Date().toISOString();
      const current =
        ledgerRef.current.get(word.id) ?? {
          wordId: word.id,
          stage: 'new',
          isWeak: false,
          consecutiveCorrect: 0,
          attempts: 0,
          firstTryCorrectCount: 0,
          retryCorrectCount: 0,
          wrongCount: 0,
          sourceDayId: sourceDayByWordId.get(word.id) ?? 'words-practice',
        };
      const transition = applyDictationOutcomeToWordMemory(current, {
        outcome: event.outcome,
        draft: event.draft,
        now,
      });
      const shouldResolveReview =
        transition.nextStage === 'stable' || transition.nextStage === 'mastered';
      await persistSnapshotToRepository(
        word,
        transition.snapshot,
        now,
        shouldResolveReview ? 'resolve_if_strong' : undefined,
      );
      return transition;
    },
    [course.words, persistSnapshotToRepository, sourceDayByWordId],
  );

  const handleReviewMissedIds = useCallback(
    async (missedIds: string[]) => {
      const byId = new Map(course.words.map((word) => [word.id, word]));
      for (const id of missedIds) {
        const word = byId.get(id);
        if (word) {
          await saveWordMark(word, 'review');
        }
      }
    },
    [course.words, saveWordMark],
  );

  const recommendedStory = useMemo(() => {
    if (mode !== 'practice' || availableStories.length === 0) return null;
    const progressById: Record<string, StoryProgress> = {};
    for (const story of availableStories) {
      progressById[story.id] = loadStoryProgress(story.id);
    }
    const dictationById = loadAllStoryDictationMemory();
    const dictationEligibleIds = new Set(
      availableStories
        .filter((story) => (storyDictationItems[story.id]?.length ?? 0) > 0)
        .map((story) => story.id),
    );
    return selectRecommendedStory({
      stories: availableStories,
      progressById,
      dictationById,
      dictationEligibleIds,
      currentWeek,
      now: new Date().toISOString(),
    });
  }, [availableStories, currentWeek, mode]);

  const nowForList = new Date().toISOString();
  const storyWordIds = useMemo(() => new Set(availableStories.map((story) => story.wordId)), [availableStories]);
  const normalizedListQuery = listQuery.trim().toLowerCase();
  const filteredCourseWords = useMemo(
    () =>
      course.words.filter((word) => {
        if (listStoryFilter === 'stories' && !storyWordIds.has(word.id)) return false;
        if (listStage !== 'all' && Math.ceil(word.weekIntroduced / 13) !== Number(listStage)) return false;
        if (listMemoryFilter !== 'all') {
          const entry = ledger.get(word.id);
          const stage = entry?.stage ?? 'new';
          if (listMemoryFilter === 'due' && !(entry && isWordMemoryDue(entry, nowForList))) return false;
          if (listMemoryFilter === 'weak' && !(entry?.isWeak && stage !== 'mastered')) return false;
          if (listMemoryFilter === 'new' && stage !== 'new') return false;
          if (listMemoryFilter === 'learning' && stage !== 'learning' && stage !== 'familiar') return false;
          if (listMemoryFilter === 'mastered' && stage !== 'stable' && stage !== 'mastered') return false;
        }
        if (!normalizedListQuery) return true;
        return (
          word.text.toLowerCase().includes(normalizedListQuery) ||
          word.definition.toLowerCase().includes(normalizedListQuery) ||
          word.chinese.toLowerCase().includes(normalizedListQuery)
        );
      }),
    [course.words, ledger, listMemoryFilter, listStage, listStoryFilter, normalizedListQuery, nowForList, storyWordIds],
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

  return (
    <section className="panel words-page">
      <div className="section-header">
        <h2>{mode === 'stories' ? 'Stories for everyday life' : 'Course Words'}</h2>
        <div className="segmented-control words-view-modes" aria-label="Words view mode">
          <Button
            variant="secondary"
            type="button"
            aria-pressed={mode === 'practice'}
            onClick={() => {
              void refreshMemoryLedger();
              setMode('practice');
            }}
          >
            Practice
          </Button>
          <Button
            variant="secondary"
            type="button"
            aria-pressed={mode === 'stories'}
            onClick={() => {
              setSelectedStoryId(undefined);
              setStoryInitialMode('reading');
              setMode('stories');
            }}
          >
            Stories
          </Button>
          <Button
            variant="secondary"
            type="button"
            aria-pressed={mode === 'flashcards'}
            onClick={() => setMode('flashcards')}
          >
            Flashcards
          </Button>
          <Button
            variant="secondary"
            type="button"
            aria-pressed={mode === 'list' || mode === 'library'}
            onClick={() => setMode('list')}
          >
            List
          </Button>
        </div>
      </div>

      {mode === 'practice' ? (
        <WordPracticeDashboard
          words={course.words}
          ledger={ledger}
          currentWeek={currentWeek}
          imageByWordId={imageByWordId}
          showChineseHelp={showChineseHelp}
          recommendedStory={recommendedStory}
          onRecordDictationOutcome={recordDictationOutcome}
          onMarkWord={saveWordMark}
          onReviewMissed={handleReviewMissedIds}
          onOpenStory={(storyId, action) => {
            setSelectedStoryId(storyId);
            setStoryInitialMode(action);
            setMode('stories');
          }}
          onOpenFlashcards={() => setMode('flashcards')}
          onOpenList={() => setMode('list')}
          onEnableSpeech={onEnableSpeech}
        />
      ) : mode === 'stories' ? (
        <StoryLibrary
          key={`${selectedStoryId ?? 'catalog'}-${storyInitialMode}`}
          stories={availableStories}
          words={course.words}
          showChineseHelp={showChineseHelp}
          currentWeek={currentWeek}
          initialStoryId={selectedStoryId}
          initialMode={storyInitialMode}
          onReview={(word) => saveWordMark(word, 'review')}
          onEnableSpeech={onEnableSpeech}
        />
      ) : mode === 'flashcards' ? (
        <WordFlashcards
          words={course.words}
          imageByWordId={imageByWordId}
          showChineseHelp={showChineseHelp}
          currentWeek={currentWeek}
          onKnow={(word) => saveWordMark(word, 'known')}
          onReview={(word) => saveWordMark(word, 'review')}
          onEnableSpeech={onEnableSpeech}
        />
      ) : mode === 'library' ? (
        <div className="basic-library">
          <div className="basic-library-header">
            <div>
              <Button variant="quiet" type="button" onClick={() => setMode('list')}>
                Back to word list
              </Button>
              <h3>Basic English 850 Library</h3>
              <p className="muted">Core vocabulary coverage across the current 52-week course.</p>
            </div>
            <div className="basic-library-stats" aria-label="Basic English 850 coverage">
              <strong>
                {coveredCoreWords.size} / {basicEnglishWordList.length}
              </strong>
              <span>{coveragePercent}% course coverage</span>
              <span>{basicEnglishWordList.length - coveredCoreWords.size} future words</span>
            </div>
          </div>

          <div className="basic-library-controls">
            <TextField
              label="Search"
              type="search"
              aria-label="Search Basic English 850 words"
              value={libraryQuery}
              onChange={(event) => {
                setLibraryQuery(event.target.value);
                setLibraryLimit(LIBRARY_VISIBLE_LIMIT);
              }}
              placeholder="word"
            />
            <div className="segmented-control" aria-label="Basic English library filter">
              <Button
                variant="secondary"
                type="button"
                aria-pressed={libraryFilter === 'all'}
                onClick={() => {
                  setLibraryFilter('all');
                  setLibraryLimit(LIBRARY_VISIBLE_LIMIT);
                }}
              >
                All
              </Button>
              <Button
                variant="secondary"
                type="button"
                aria-pressed={libraryFilter === 'course'}
                onClick={() => {
                  setLibraryFilter('course');
                  setLibraryLimit(LIBRARY_VISIBLE_LIMIT);
                }}
              >
                In Course
              </Button>
              <Button
                variant="secondary"
                type="button"
                aria-pressed={libraryFilter === 'future'}
                onClick={() => {
                  setLibraryFilter('future');
                  setLibraryLimit(LIBRARY_VISIBLE_LIMIT);
                }}
              >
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
            <Button
              variant="secondary"
              type="button"
              onClick={() => setLibraryLimit((limit) => limit + LIBRARY_VISIBLE_LIMIT)}
            >
              Show more
            </Button>
          )}
        </div>
      ) : (
        <div className="course-words-list">
          <div className="words-list-subnav">
            <span className="muted">
              {course.words.length} course words · Basic 850 core index ({coveragePercent}% covered)
            </span>
            <Button variant="secondary" type="button" onClick={() => setMode('library')}>
              850 Library
            </Button>
          </div>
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
                <Select
                  label="Memory status"
                  value={listMemoryFilter}
                  onChange={(event) => {
                    setListMemoryFilter(event.target.value as ListMemoryFilter);
                    setListLimit(LIST_VISIBLE_LIMIT);
                  }}
                >
                  <option value="all">All statuses</option>
                  <option value="due">Due for review</option>
                  <option value="weak">Weak / Missed</option>
                  <option value="new">New</option>
                  <option value="learning">Learning &amp; Familiar</option>
                  <option value="mastered">Stable &amp; Mastered</option>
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
              {visibleCourseWords.map((word) => {
                const memory = ledger.get(word.id);
                const stage = memory?.stage ?? 'new';
                const isDue = memory ? isWordMemoryDue(memory, nowForList) : false;
                const accuracy = memory ? getWordAccuracyPercent(memory) : null;

                return (
                  <article className="word-bank-item" key={word.id}>
                    <div className="word-bank-item-header">
                      <strong className="word-heading">
                        <span>{word.text}</span>
                        <PhoneticText value={word.phonetic} />
                        <SpeechButton text={word.text} label={`Read word ${word.text}`} />
                      </strong>
                      <div className="word-memory-badges">
                        <span
                          className={`status-pill word-stage-pill word-stage-pill--${stage}${
                            memory?.isWeak && stage !== 'mastered' ? ' word-stage-pill--weak' : ''
                          }`}
                        >
                          {getWordMemoryStageLabel(stage)}
                          {memory?.isWeak && stage !== 'mastered'
                            ? ' · Weak'
                            : isDue
                              ? ' · Due'
                              : ''}
                        </span>
                        {accuracy !== null && memory && (
                          <span className="word-accuracy-meta muted">
                            {accuracy}% ({memory.firstTryCorrectCount}/{memory.attempts})
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="word-bank-line">
                      <span>{word.definition}</span>
                      <SpeechButton text={word.definition} label={`Read definition for ${word.text}`} />
                    </div>
                    {showChineseHelp && <span>Chinese: {word.chinese}</span>}
                    <div className="word-bank-line word-bank-line--example">
                      <small>{word.example}</small>
                      <SpeechButton text={word.example} label={`Read example for ${word.text}`} />
                    </div>
                    {availableStories
                      .filter((story) => story.wordId === word.id)
                      .map((story) => (
                        <Button
                          variant="secondary"
                          key={story.id}
                          type="button"
                          onClick={() => {
                            setSelectedStoryId(story.id);
                            setStoryInitialMode('reading');
                            setMode('stories');
                          }}
                        >
                          Read a story with {word.text}
                        </Button>
                      ))}
                  </article>
                );
              })}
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
                  setListMemoryFilter('all');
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
