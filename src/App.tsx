import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { CoursePage } from './components/CoursePage';
import { Layout, type TabId } from './components/Layout';
import { MePage } from './components/MePage';
import { ReviewPage } from './components/ReviewPage';
import { TodayPage } from './components/TodayPage';
import { basicEnglishCourse } from './content/course';
import { pictureDescribeTasksByDayId } from './content/pictureDescribeTasks';
import { scenarioCapabilities } from './content/scenarioCapabilities';
import { sceneRemixTasksByDayId } from './content/sceneRemixTasks';
import { sceneGoalsByDayId } from './content/sceneGoals';
import { getActiveReviewDayIds, selectDueReviewItems } from './domain/review';
import { selectDueMasteryProgress, toLocalDateString } from './domain/mastery';
import { SpeechProvider } from './speech/SpeechProvider';
import type { SpeechLanguage, SpeechRate } from './speech/speechService';
import { resolveEffectiveTheme, type ThemePreference } from './theme';
import { createIndexedDbProgressRepository } from './storage/indexedDbProgressRepository';
import type { LearningPreferencesSnapshot } from './storage/learningBackup';
import type { WordsLaunchRequest } from './components/WordsPage';

let wordsPagePromise: Promise<typeof import('./components/WordsPage')> | null = null;
const loadWordsPage = () => {
  wordsPagePromise ??= import('./components/WordsPage').catch((error) => {
    wordsPagePromise = null;
    throw error;
  });
  return wordsPagePromise;
};
const WordsPage = lazy(() => loadWordsPage().then((module) => ({ default: module.WordsPage })));

const CHINESE_HELP_STORAGE_KEY = 'basic-english-show-chinese-help';
const READING_ENABLED_STORAGE_KEY = 'basic-english-reading-enabled';
const READING_RATE_STORAGE_KEY = 'basic-english-reading-rate';
const READING_LANGUAGE_STORAGE_KEY = 'basic-english-reading-language';
const THEME_STORAGE_KEY = 'basic-english-theme';

function safeGetLocalStorageItem(key: string) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSetLocalStorageItem(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Keep the in-memory setting when persistence is unavailable.
  }
}

function readInitialChineseHelpSetting() {
  return safeGetLocalStorageItem(CHINESE_HELP_STORAGE_KEY) === 'true';
}

function readInitialReadingEnabledSetting() {
  return safeGetLocalStorageItem(READING_ENABLED_STORAGE_KEY) !== 'false';
}

function readInitialSpeechRateSetting(): SpeechRate {
  return safeGetLocalStorageItem(READING_RATE_STORAGE_KEY) === 'slow' ? 'slow' : 'normal';
}

function readInitialSpeechLanguageSetting(): SpeechLanguage {
  const stored = safeGetLocalStorageItem(READING_LANGUAGE_STORAGE_KEY);
  if (stored === 'en-GB' || stored === 'en-AU') return 'en-GB';
  return 'en-US';
}

function readInitialThemePreference(): ThemePreference {
  const stored = safeGetLocalStorageItem(THEME_STORAGE_KEY);
  return stored === 'light' || stored === 'dark' || stored === 'system' ? stored : 'system';
}

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>('today');
  const [showChineseHelp, setShowChineseHelp] = useState(readInitialChineseHelpSetting);
  const [readingEnabled, setReadingEnabled] = useState(readInitialReadingEnabledSetting);
  const [speechRate, setSpeechRate] = useState<SpeechRate>(readInitialSpeechRateSetting);
  const [speechLanguage, setSpeechLanguage] = useState<SpeechLanguage>(readInitialSpeechLanguageSetting);
  const [themePreference, setThemePreference] = useState<ThemePreference>(readInitialThemePreference);
  const [reviewCount, setReviewCount] = useState(0);
  const [completedDayIds, setCompletedDayIds] = useState<string[]>([]);
  const [activeReviewDayIds, setActiveReviewDayIds] = useState<string[]>([]);
  const [wordsLaunchRequest, setWordsLaunchRequest] = useState<WordsLaunchRequest | null>(null);
  const repository = useMemo(() => createIndexedDbProgressRepository(), []);

  const refreshProgressSummary = async () => {
    const now = new Date();
    const localDate = toLocalDateString(now);
    const [dayProgress, activeReviews, masteryProgress, masterySession] = await Promise.all([
      repository.listDayProgress(),
      repository.listReviewItems('active'),
      repository.listMasteryProgress(),
      repository.getMasteryReviewSession(localDate),
    ]);
    setCompletedDayIds(
      dayProgress
        .filter((progress) => progress.status === 'completed' || progress.currentStep === 'done')
        .map((progress) => progress.dayId),
    );
    const dueReviews = selectDueReviewItems(activeReviews, now.toISOString());
    const dueMastery = selectDueMasteryProgress(masteryProgress, {
      now: now.toISOString(),
      completedProgressIds: masterySession?.completedProgressIds ?? [],
      limit: Math.max(0, 8 - (masterySession?.completedProgressIds.length ?? 0)),
    });
    setReviewCount(dueReviews.length + dueMastery.length);
    setActiveReviewDayIds(getActiveReviewDayIds(dueReviews));
  };

  useEffect(() => {
    void refreshProgressSummary();
  }, [repository]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (typeof window.requestIdleCallback === 'function') {
      const idleId = window.requestIdleCallback(() => void loadWordsPage(), { timeout: 1500 });
      return () => window.cancelIdleCallback(idleId);
    }
    const timerId = window.setTimeout(() => void loadWordsPage(), 600);
    return () => window.clearTimeout(timerId);
  }, []);

  const handleTabPrefetch = (tab: TabId) => {
    if (tab === 'words') void loadWordsPage();
  };

  const handleTabChange = (tab: TabId) => {
    if (tab !== 'words') setWordsLaunchRequest(null);
    setActiveTab(tab);
    void refreshProgressSummary();
  };

  const handleOpenStarterStory = () => {
    setWordsLaunchRequest({
      nonce: Date.now(),
      mode: 'stories',
      openStarterStory: true,
    });
    setActiveTab('words');
    void refreshProgressSummary();
  };

  const handleBackupImported = (preferences: LearningPreferencesSnapshot) => {
    if (preferences.showChineseHelp !== undefined) setShowChineseHelp(preferences.showChineseHelp);
    if (preferences.readingEnabled !== undefined) setReadingEnabled(preferences.readingEnabled);
    if (preferences.speechRate !== undefined) setSpeechRate(preferences.speechRate);
    if (preferences.speechLanguage !== undefined) setSpeechLanguage(preferences.speechLanguage);
    if (preferences.themePreference !== undefined) setThemePreference(preferences.themePreference);
    void refreshProgressSummary();
  };

  useEffect(() => {
    safeSetLocalStorageItem(CHINESE_HELP_STORAGE_KEY, String(showChineseHelp));
  }, [showChineseHelp]);

  useEffect(() => {
    safeSetLocalStorageItem(READING_ENABLED_STORAGE_KEY, String(readingEnabled));
  }, [readingEnabled]);

  useEffect(() => {
    safeSetLocalStorageItem(READING_RATE_STORAGE_KEY, speechRate);
  }, [speechRate]);

  useEffect(() => {
    safeSetLocalStorageItem(READING_LANGUAGE_STORAGE_KEY, speechLanguage);
  }, [speechLanguage]);

  useEffect(() => {
    safeSetLocalStorageItem(THEME_STORAGE_KEY, themePreference);

    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const applyTheme = () => {
      document.documentElement.dataset.theme = resolveEffectiveTheme(themePreference, darkQuery.matches);
    };
    applyTheme();

    if (themePreference !== 'system') return;
    darkQuery.addEventListener('change', applyTheme);
    return () => darkQuery.removeEventListener('change', applyTheme);
  }, [themePreference]);

  return (
    <SpeechProvider enabled={readingEnabled} rate={speechRate} language={speechLanguage}>
      <Layout activeTab={activeTab} onTabChange={handleTabChange} onTabPrefetch={handleTabPrefetch} reviewCount={reviewCount}>
        {activeTab === 'today' && (
          <TodayPage
            course={basicEnglishCourse}
            repository={repository}
            sceneGoalsByDayId={sceneGoalsByDayId}
            sceneRemixTasksByDayId={sceneRemixTasksByDayId}
            pictureDescribeTasksByDayId={pictureDescribeTasksByDayId}
            scenarioCapabilities={scenarioCapabilities}
            showChineseHelp={showChineseHelp}
            enableCapabilityChecks
            onProgressChange={() => void refreshProgressSummary()}
            onOpenStarterStory={handleOpenStarterStory}
          />
        )}
        {activeTab === 'course' && (
          <CoursePage
            course={basicEnglishCourse}
            completedDayIds={completedDayIds}
            activeReviewDayIds={activeReviewDayIds}
            reviewCount={reviewCount}
            onStartDay={() => handleTabChange('today')}
          />
        )}
        {activeTab === 'review' && (
          <ReviewPage course={basicEnglishCourse} repository={repository} onStartToday={() => handleTabChange('today')} onReviewChange={() => void refreshProgressSummary()} />
        )}
        {activeTab === 'words' && (
          <Suspense
            fallback={
              <section className="panel panel-skeleton" aria-busy="true">
                <p className="muted">Loading Words...</p>
                <div className="skeleton-lines" aria-hidden="true">
                  <span />
                  <span />
                  <span />
                </div>
              </section>
            }
          >
            <WordsPage
              course={basicEnglishCourse}
              repository={repository}
              completedDayIds={completedDayIds}
              showChineseHelp={showChineseHelp}
              launchRequest={wordsLaunchRequest}
              onProgressChange={() => void refreshProgressSummary()}
              onEnableSpeech={() => setReadingEnabled(true)}
            />
          </Suspense>
        )}
        {activeTab === 'me' && (
          <MePage
            repository={repository}
            course={basicEnglishCourse}
            scenarioCapabilities={scenarioCapabilities}
            sceneGoalsByDayId={sceneGoalsByDayId}
            pictureDescribeTasksByDayId={pictureDescribeTasksByDayId}
            showChineseHelp={showChineseHelp}
            onShowChineseHelpChange={setShowChineseHelp}
            readingEnabled={readingEnabled}
            onReadingEnabledChange={setReadingEnabled}
            speechRate={speechRate}
            onSpeechRateChange={setSpeechRate}
            speechLanguage={speechLanguage}
            onSpeechLanguageChange={setSpeechLanguage}
            themePreference={themePreference}
            onThemePreferenceChange={setThemePreference}
            onBackupImported={handleBackupImported}
            totalDayCount={basicEnglishCourse.weeks.flatMap((week) => week.days).length}
          />
        )}
      </Layout>
    </SpeechProvider>
  );
}
