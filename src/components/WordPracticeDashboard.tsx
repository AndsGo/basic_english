import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from './ui/Button';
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
import { maskDictationClue, type DictationItem } from '../domain/dictation';
import type { Word } from '../domain/types';
import {
  getWordMemoryStageLabel,
  selectSmartWordSession,
  summarizeWordMemoryLedger,
  type SmartSessionMode,
  type SmartWordSessionPlan,
  type WordMemorySnapshot,
  type WordMemoryStage,
  type WordMemoryTransition,
} from '../domain/wordMemory';
import type { StoryRecommendation } from '../domain/storyMemory';
import {
  isArrowCapturableTarget,
  isImeComposing,
  isInteractiveControlTarget,
  isTextEntryTarget,
} from '../utils/interaction';

interface ActiveSmartSessionState {
  nonce: number;
  plan: SmartWordSessionPlan;
  step: 'preview' | 'dictation';
  previewIndex: number;
  masteredInPreviewIds: string[];
}

interface RoundWordChange {
  word: Word;
  previousStage: WordMemoryStage;
  nextStage: WordMemoryStage;
  leveledUp: boolean;
  isWeak: boolean;
}

export function WordPracticeDashboard({
  words,
  ledger,
  currentWeek,
  imageByWordId,
  showChineseHelp,
  recommendedStory,
  onRecordDictationOutcome,
  onMarkWord,
  onReviewMissed,
  onOpenStory,
  onOpenFlashcards,
  onOpenList,
  onEnableSpeech,
}: {
  words: Word[];
  ledger: Map<string, WordMemorySnapshot>;
  currentWeek: number;
  imageByWordId: Partial<Record<string, string>>;
  showChineseHelp: boolean;
  recommendedStory: StoryRecommendation | null;
  onRecordDictationOutcome: (event: DictationItemOutcomeEvent) => Promise<WordMemoryTransition | null>;
  onMarkWord: (word: Word, action: 'known' | 'review' | 'mastered') => Promise<void>;
  onReviewMissed: (missedIds: string[]) => Promise<void>;
  onOpenStory: (storyId: string, action: 'reading' | 'dictation') => void;
  onOpenFlashcards: () => void;
  onOpenList: () => void;
  onEnableSpeech?: () => void;
}) {
  const { speak, stop, prefetch } = useSpeech();
  const [activeSession, setActiveSession] = useState<ActiveSmartSessionState | null>(null);
  const [roundChanges, setRoundChanges] = useState<Record<string, RoundWordChange>>({});
  const [markingPreview, setMarkingPreview] = useState(false);
  const previewPrimaryButtonRef = useRef<HTMLButtonElement>(null);
  const ledgerRef = useRef(ledger);
  ledgerRef.current = ledger;

  const nowIso = new Date().toISOString();
  const stats = useMemo(() => summarizeWordMemoryLedger(words, ledger, nowIso), [ledger, nowIso, words]);
  const smartPlan = useMemo(
    () => selectSmartWordSession({ words, ledger, now: nowIso, mode: 'smart' }),
    [ledger, nowIso, words],
  );

  const wordById = useMemo(() => new Map(words.map((word) => [word.id, word])), [words]);

  const startSession = useCallback(
    (mode: SmartSessionMode) => {
      stop();
      const plan = selectSmartWordSession({
        words,
        ledger: ledgerRef.current,
        now: new Date().toISOString(),
        mode,
      });
      if (plan.sessionWords.length === 0) return;
      setRoundChanges({});
      setActiveSession({
        nonce: Date.now(),
        plan,
        step: plan.previewNewWords.length > 0 ? 'preview' : 'dictation',
        previewIndex: 0,
        masteredInPreviewIds: [],
      });
    },
    [stop, words],
  );

  const exitSession = useCallback(() => {
    stop();
    setActiveSession(null);
    setRoundChanges({});
  }, [stop]);

  const previewWords = activeSession?.plan.previewNewWords ?? [];
  const currentPreviewWord =
    activeSession?.step === 'preview' ? previewWords[activeSession.previewIndex] : undefined;

  const effectiveSessionWords = useMemo(() => {
    if (!activeSession) return [];
    if (activeSession.masteredInPreviewIds.length === 0) return activeSession.plan.sessionWords;
    const skipped = new Set(activeSession.masteredInPreviewIds);
    const remaining = activeSession.plan.sessionWords.filter((word) => !skipped.has(word.id));
    return remaining.length > 0 ? remaining : activeSession.plan.sessionWords;
  }, [activeSession]);

  const sessionDictationItems: DictationItem[] = useMemo(
    () =>
      effectiveSessionWords.map((word) => {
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
    [effectiveSessionWords],
  );

  const advancePreview = useCallback(() => {
    setActiveSession((current) => {
      if (!current || current.step !== 'preview') return current;
      if (current.previewIndex < current.plan.previewNewWords.length - 1) {
        return { ...current, previewIndex: current.previewIndex + 1 };
      }
      return { ...current, step: 'dictation' };
    });
  }, []);

  const previousPreview = useCallback(() => {
    setActiveSession((current) => {
      if (!current || current.step !== 'preview' || current.previewIndex <= 0) return current;
      return { ...current, previewIndex: current.previewIndex - 1 };
    });
  }, []);

  const markPreviewMasteredAndAdvance = useCallback(async () => {
    if (!currentPreviewWord || markingPreview || !activeSession) return;
    setMarkingPreview(true);
    try {
      await onMarkWord(currentPreviewWord, 'mastered');
      setActiveSession((current) => {
        if (!current || current.step !== 'preview') return current;
        const nextSkipped = Array.from(new Set([...current.masteredInPreviewIds, currentPreviewWord.id]));
        const hasRemainingToSpell = current.plan.sessionWords.some((word) => !nextSkipped.includes(word.id));
        if (current.previewIndex < current.plan.previewNewWords.length - 1) {
          return {
            ...current,
            masteredInPreviewIds: nextSkipped,
            previewIndex: current.previewIndex + 1,
          };
        }
        if (!hasRemainingToSpell) {
          return null;
        }
        return {
          ...current,
          masteredInPreviewIds: nextSkipped,
          step: 'dictation',
        };
      });
    } finally {
      setMarkingPreview(false);
    }
  }, [activeSession, currentPreviewWord, markingPreview, onMarkWord]);

  useEffect(() => {
    if (!currentPreviewWord || activeSession?.step !== 'preview') return;
    previewPrimaryButtonRef.current?.focus({ preventScroll: true });
    speak(currentPreviewWord.text, `smart-preview-${currentPreviewWord.id}`, { restart: true });
    const nextPreview = previewWords[activeSession.previewIndex + 1];
    if (nextPreview) prefetch(nextPreview.text);
    else if (effectiveSessionWords[0]) prefetch(effectiveSessionWords[0].text);
    if (currentPreviewWord.example) prefetch(currentPreviewWord.example);
    // Speak and focus primary action whenever the preview card changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSession?.nonce, activeSession?.step, activeSession?.previewIndex, currentPreviewWord?.id]);

  useEffect(() => {
    if (!currentPreviewWord || activeSession?.step !== 'preview') return;

    const handlePreviewKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || isImeComposing(event) || event.ctrlKey || event.altKey || event.metaKey) return;
      if (document.querySelector('[role="dialog"]')) return;

      if (event.key === 'Escape') {
        event.preventDefault();
        if (!event.repeat) exitSession();
        return;
      }

      if (isTextEntryTarget(event.target) || isArrowCapturableTarget(event.target)) return;

      if (event.key === 'ArrowRight') {
        event.preventDefault();
        if (!event.repeat) advancePreview();
        return;
      }

      if (event.key === 'ArrowLeft') {
        if (activeSession.previewIndex > 0) {
          event.preventDefault();
          if (!event.repeat) previousPreview();
        }
        return;
      }

      if ((event.key === 'Enter' || event.key === ' ') && !isInteractiveControlTarget(event.target)) {
        event.preventDefault();
        if (!event.repeat) advancePreview();
        return;
      }

      if ((event.key === 'r' || event.key === 'R') && !event.repeat) {
        event.preventDefault();
        speak(currentPreviewWord.text, `smart-preview-${currentPreviewWord.id}`, { restart: true });
        return;
      }

      if ((event.key === 's' || event.key === 'S') && !event.repeat) {
        event.preventDefault();
        speak(currentPreviewWord.text, `smart-preview-${currentPreviewWord.id}`, { restart: true, rate: 'slow' });
        return;
      }

      if ((event.key === 'e' || event.key === 'E') && !event.repeat && currentPreviewWord.example) {
        event.preventDefault();
        speak(currentPreviewWord.example, `smart-preview-example-${currentPreviewWord.id}`, { restart: true });
        return;
      }

      if (event.key === '2' && !event.repeat && !markingPreview) {
        event.preventDefault();
        void markPreviewMasteredAndAdvance();
      }
    };

    window.addEventListener('keydown', handlePreviewKeyDown);
    return () => window.removeEventListener('keydown', handlePreviewKeyDown);
  }, [
    activeSession,
    advancePreview,
    currentPreviewWord,
    exitSession,
    markPreviewMasteredAndAdvance,
    markingPreview,
    previousPreview,
    speak,
  ]);

  const handleItemOutcome = useCallback(
    async (event: DictationItemOutcomeEvent) => {
      const transition = await onRecordDictationOutcome(event);
      if (!transition || event.isRetryRound) return;
      const word = wordById.get(event.itemId);
      if (!word) return;
      setRoundChanges((prev) => ({
        ...prev,
        [word.id]: {
          word,
          previousStage: transition.previousStage,
          nextStage: transition.nextStage,
          leveledUp: transition.leveledUp,
          isWeak: transition.snapshot.isWeak,
        },
      }));
    },
    [onRecordDictationOutcome, wordById],
  );

  if (activeSession?.step === 'preview' && currentPreviewWord) {
    const image = imageByWordId[currentPreviewWord.id];
    const frequency = frequencyPresentations[currentPreviewWord.id];
    const order = orderPresentations[currentPreviewWord.id];
    const truth = truthPresentations[currentPreviewWord.id];
    const isLastPreview = activeSession.previewIndex >= previewWords.length - 1;

    return (
      <section className="smart-word-preview" aria-label="New word preview">
        <div className="dictation-toolbar">
          <Button variant="quiet" type="button" onClick={exitSession}>
            Back to practice
          </Button>
          <span className="muted">
            Step 1 of 2 · New word {activeSession.previewIndex + 1} of {previewWords.length}
          </span>
          <Button
            variant="quiet"
            type="button"
            onClick={() => {
              stop();
              setActiveSession((current) => (current ? { ...current, step: 'dictation' } : null));
            }}
          >
            Skip to spelling
          </Button>
        </div>

        <div className="smart-preview-card">
          <div className="smart-preview-media">
            {frequency ? (
              <FrequencyVisual presentation={frequency} image={image} />
            ) : order ? (
              <OrderVisual presentation={order} image={image} word={currentPreviewWord.text} />
            ) : truth ? (
              <TruthVisual presentation={truth} image={image} />
            ) : image ? (
              <img
                src={image}
                alt={`${currentPreviewWord.text} flashcard illustration`}
                className="flashcard-image"
                width="512"
                height="512"
              />
            ) : null}
          </div>

          <div className="smart-preview-body">
            <p className="eyebrow">Week {currentPreviewWord.weekIntroduced} · Recognize before spelling</p>
            <h3 className="word-heading">
              <span>{currentPreviewWord.text}</span>
              <PhoneticText value={currentPreviewWord.phonetic} />
              <SpeechButton text={currentPreviewWord.text} label={`Read word ${currentPreviewWord.text}`} />
            </h3>
            <p>
              {currentPreviewWord.definition}
              <SpeechButton
                text={currentPreviewWord.definition}
                label={`Read definition for ${currentPreviewWord.text}`}
              />
            </p>
            {showChineseHelp && (
              <p className="muted" lang="zh">
                Chinese: {currentPreviewWord.chinese}
              </p>
            )}
            <p className="example">
              {currentPreviewWord.example}
              <SpeechButton
                text={currentPreviewWord.example}
                label={`Read example for ${currentPreviewWord.text}`}
              />
            </p>
          </div>
        </div>

        <div className="smart-preview-actions">
          <Button
            variant="secondary"
            type="button"
            disabled={activeSession.previewIndex === 0 || markingPreview}
            onClick={previousPreview}
          >
            Previous
          </Button>
          <Button
            variant="secondary"
            type="button"
            disabled={markingPreview}
            onClick={() => void markPreviewMasteredAndAdvance()}
          >
            Already mastered
          </Button>
          <Button
            ref={previewPrimaryButtonRef}
            variant="primary"
            type="button"
            disabled={markingPreview}
            onClick={advancePreview}
          >
            {isLastPreview
              ? `Start spelling (${effectiveSessionWords.length} ${effectiveSessionWords.length === 1 ? 'word' : 'words'})`
              : 'Next new word'}
          </Button>
        </div>
        <p className="dictation-shortcut-hint">
          Shortcuts: Enter / Space / → next · ← previous · R replay · S slow · E example · 2 already mastered · Esc back
        </p>
      </section>
    );
  }

  if (activeSession?.step === 'dictation') {
    const changeList = Object.values(roundChanges);
    const leveledUpWords = changeList.filter((item) => item.leveledUp);
    const tomorrowWords = changeList.filter((item) => item.isWeak);
    const sessionTitle =
      activeSession.plan.mode === 'weak'
        ? `Weak words practice · ${effectiveSessionWords.length} ${effectiveSessionWords.length === 1 ? 'word' : 'words'}`
        : `Step 2 of 2 · ${effectiveSessionWords.length}-word memory check`;

    return (
      <DictationPractice
        key={`smart-dictation-${activeSession.nonce}`}
        source="flashcards"
        sourceId={`smart-session-${activeSession.plan.mode}`}
        title={sessionTitle}
        items={sessionDictationItems}
        startItems={sessionDictationItems}
        forceFresh
        showChineseHelp={showChineseHelp}
        exitLabel="Back to practice"
        onExit={exitSession}
        onEnableSpeech={onEnableSpeech}
        onItemOutcome={(event) => void handleItemOutcome(event)}
        onReviewMissed={onReviewMissed}
        nextRoundAction={{
          label:
            activeSession.plan.mode === 'weak'
              ? 'Next weak-word session'
              : `Next ${Math.min(10, words.length)}-word session`,
          eyebrow: 'Memory schedule updated. Ready for the next set in your learning queue.',
          onSelect: () => startSession(activeSession.plan.mode),
        }}
        completionAction={
          changeList.length > 0 ? (
            <div className="dictation-memory-summary" aria-label="Memory progress changes">
              {leveledUpWords.length > 0 && (
                <p>
                  <strong>Leveled up ({leveledUpWords.length}):</strong>{' '}
                  {leveledUpWords
                    .map(
                      (entry) =>
                        `${entry.word.text} (${getWordMemoryStageLabel(entry.previousStage)} → ${getWordMemoryStageLabel(entry.nextStage)})`,
                    )
                    .join(', ')}
                </p>
              )}
              {tomorrowWords.length > 0 && (
                <p className="muted">
                  <strong>Scheduled for tomorrow ({tomorrowWords.length}):</strong>{' '}
                  {tomorrowWords.map((entry) => entry.word.text).join(', ')}
                </p>
              )}
            </div>
          ) : null
        }
        renderPicture={(item) =>
          imageByWordId[item.id] ? (
            <img
              className="dictation-picture"
              src={imageByWordId[item.id]}
              alt={`${item.text} flashcard illustration`}
              width="512"
              height="512"
            />
          ) : null
        }
        renderTeaching={(item) => {
          const word = wordById.get(item.id)!;
          return (
            <SmartSessionWordTeaching
              key={word.id}
              word={word}
              snapshot={ledger.get(word.id)}
              showChineseHelp={showChineseHelp}
              onMarkWord={onMarkWord}
            />
          );
        }}
      />
    );
  }

  const startedCount = stats.totalWords - stats.newCount;
  const startedPercent = stats.totalWords > 0 ? Math.round((startedCount / stats.totalWords) * 100) : 0;
  const sessionCount = smartPlan.sessionWords.length;

  const sessionBreakdownText = smartPlan.backlogPausedNew
    ? `Focusing on ${smartPlan.dueIncludedCount} due review words first. New words resume automatically once your due queue drops below 10.`
    : smartPlan.isAheadPractice
      ? `All due reviews are clear. Practise ${sessionCount} words ahead of schedule to reinforce spelling.`
      : smartPlan.dueIncludedCount > 0 && smartPlan.newIncludedCount > 0
        ? `${smartPlan.dueIncludedCount} due review ${smartPlan.dueIncludedCount === 1 ? 'word' : 'words'} + ${smartPlan.newIncludedCount} new ${smartPlan.newIncludedCount === 1 ? 'word' : 'words'} (quick recognition first, then spelling).`
        : smartPlan.dueIncludedCount > 0
          ? `${smartPlan.dueIncludedCount} due review ${smartPlan.dueIncludedCount === 1 ? 'word' : 'words'} — jump straight into spelling.`
          : `${smartPlan.newIncludedCount} new ${smartPlan.newIncludedCount === 1 ? 'word' : 'words'} in Week ${currentWeek} course order — recognize first, then spell.`;

  return (
    <div className="words-practice-dashboard" aria-label="Word training dashboard">
      <article className="words-practice-hero">
        <div>
          <p className="eyebrow">
            {smartPlan.backlogPausedNew
              ? 'Review focus · New words paused while clearing due reviews'
              : `Spaced memory training · Week ${currentWeek}`}
          </p>
          <h3>Today’s {sessionCount}-word session</h3>
          <p>{sessionBreakdownText}</p>
          {showChineseHelp && (
            <p className="muted" lang="zh">
              {smartPlan.backlogPausedNew
                ? '当前到期复习词较多，已自动暂停塞入新词，优先帮你清空待复习词。'
                : '本轮含新词时会先快速认读，再进入听写检验；已学词与课程进度自动打通，无需从头开始。'}
            </p>
          )}
        </div>
        <div className="words-practice-cta-row">
          <Button
            variant="primary"
            type="button"
            disabled={sessionCount === 0}
            onClick={() => startSession('smart')}
          >
            Start {sessionCount}-word session
          </Button>
          {stats.weakCount > 0 && (
            <Button variant="secondary" type="button" onClick={() => startSession('weak')}>
              Practice weak words ({stats.weakCount})
            </Button>
          )}
          <Button variant="secondary" type="button" onClick={onOpenFlashcards}>
            Browse flashcards
          </Button>
          <Button variant="secondary" type="button" onClick={onOpenList}>
            View word list
          </Button>
        </div>
      </article>

      <section className="words-memory-overview" aria-label="Vocabulary memory progress">
        <div className="words-memory-bar-header">
          <strong>
            {startedCount} / {stats.totalWords} words in memory curve ({startedPercent}%)
          </strong>
          <span className="muted">
            {stats.accuracyPercent !== null
              ? `First-try spelling accuracy: ${stats.accuracyPercent}% (${stats.totalFirstTryCorrect}/${stats.totalAttempts})`
              : 'Complete a session to track your spelling accuracy'}
          </span>
        </div>
        <div
          className="words-memory-progress-track"
          role="progressbar"
          aria-label="Words introduced into memory curve"
          aria-valuemin={0}
          aria-valuemax={stats.totalWords}
          aria-valuenow={startedCount}
        >
          <span
            className="words-memory-progress-fill words-memory-progress-fill--mastered"
            style={{ width: `${stats.totalWords ? (stats.masteredCount / stats.totalWords) * 100 : 0}%` }}
          />
          <span
            className="words-memory-progress-fill words-memory-progress-fill--familiar"
            style={{
              width: `${stats.totalWords ? ((stats.familiarCount + stats.stableCount) / stats.totalWords) * 100 : 0}%`,
            }}
          />
          <span
            className="words-memory-progress-fill words-memory-progress-fill--learning"
            style={{ width: `${stats.totalWords ? (stats.learningCount / stats.totalWords) * 100 : 0}%` }}
          />
        </div>
        <dl className="words-memory-stats-grid">
          <div className="words-memory-stat">
            <dt>Due now</dt>
            <dd>{stats.dueCount}</dd>
          </div>
          <div className="words-memory-stat">
            <dt>Learning (+1d)</dt>
            <dd>{stats.learningCount}</dd>
          </div>
          <div className="words-memory-stat">
            <dt>Familiar &amp; Stable</dt>
            <dd>{stats.familiarCount + stats.stableCount}</dd>
          </div>
          <div className="words-memory-stat">
            <dt>Mastered (+21d)</dt>
            <dd>{stats.masteredCount}</dd>
          </div>
        </dl>
      </section>

      {recommendedStory && (
        <section className="words-story-companion" aria-label="Recommended story training">
          <img
            src={recommendedStory.story.pages[0].image}
            alt={recommendedStory.story.pages[0].alt}
            width="512"
            height="512"
            loading="lazy"
          />
          <div className="words-story-companion-body">
            <p className="eyebrow">Stories training · {recommendedStory.reason}</p>
            <h4>{recommendedStory.story.title}</h4>
            <p className="muted">
              Target word: <strong>{recommendedStory.story.wordId}</strong> · {recommendedStory.story.pages.length} pages
            </p>
          </div>
          <Button
            variant="secondary"
            type="button"
            onClick={() => onOpenStory(recommendedStory.story.id, recommendedStory.action)}
          >
            {recommendedStory.action === 'dictation'
              ? 'Practise story dictation'
              : recommendedStory.stage === 'in_progress'
                ? 'Continue story'
                : 'Read story'}
          </Button>
        </section>
      )}
    </div>
  );
}

function SmartSessionWordTeaching({
  word,
  snapshot,
  showChineseHelp,
  onMarkWord,
}: {
  word: Word;
  snapshot?: WordMemorySnapshot;
  showChineseHelp: boolean;
  onMarkWord: (word: Word, action: 'known' | 'review' | 'mastered') => Promise<void>;
}) {
  const [feedback, setFeedback] = useState('');
  const [saving, setSaving] = useState(false);
  const frequency = frequencyPresentations[word.id];
  const order = orderPresentations[word.id];
  const truth = truthPresentations[word.id];

  const handleMark = async (action: 'review' | 'mastered') => {
    if (saving) return;
    setSaving(true);
    try {
      await onMarkWord(word, action);
      setFeedback(action === 'mastered' ? 'Marked Mastered (+21d)' : 'Added to Review');
    } catch {
      setFeedback('Could not save. Try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <div className="word-heading">
        <PhoneticText value={word.phonetic} />
        <SpeechButton text={word.text} label="Read answer word" />
        {snapshot && (
          <span className="status-pill">
            {getWordMemoryStageLabel(snapshot.stage)}
            {snapshot.isWeak ? ' · Review tomorrow' : ''}
          </span>
        )}
      </div>
      <p>{word.definition}</p>
      <p>{word.example}</p>
      {showChineseHelp && (
        <p lang="zh" className="muted">
          {word.chinese}
        </p>
      )}
      <div className="dictation-artwork">
        {frequency ? (
          <FrequencyVisual presentation={frequency} />
        ) : order ? (
          <OrderVisual presentation={order} word={word.text} />
        ) : truth ? (
          <TruthVisual presentation={truth} />
        ) : null}
      </div>
      <div className="dictation-actions">
        <Button
          variant="secondary"
          type="button"
          data-dictation-action="review"
          disabled={saving}
          onClick={() => void handleMark('review')}
        >
          Add to review
        </Button>
        <Button
          variant="secondary"
          type="button"
          data-dictation-action="known"
          disabled={saving}
          onClick={() => void handleMark('mastered')}
        >
          Mark mastered
        </Button>
      </div>
      {feedback && <p role="status">{feedback}</p>}
    </>
  );
}
