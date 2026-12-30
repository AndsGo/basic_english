import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { MePage } from './components/MePage';
import { basicEnglishCourse } from './content/course';
import { scenarioCapabilities } from './content/scenarioCapabilities';
import { createPendingMasteryProgress } from './domain/mastery';
import type { DayProgress } from './domain/progress';
import { createWordReviewItem } from './domain/review';
import * as indexedDbProgressRepository from './storage/indexedDbProgressRepository';
import type { ProgressRepository } from './storage/progressRepository';

const { todayPageProps } = vi.hoisted(() => ({
  todayPageProps: { current: undefined as unknown },
}));

vi.mock('./components/TodayPage', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./components/TodayPage')>();

  return {
    ...actual,
    TodayPage: (props: Parameters<typeof actual.TodayPage>[0]) => {
      todayPageProps.current = props;
      return <actual.TodayPage {...props} />;
    },
  };
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.restoreAllMocks();
  todayPageProps.current = undefined;
});

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((promiseResolve) => {
    resolve = promiseResolve;
  });

  return { promise, resolve };
}

function createDayProgress(overrides: Partial<DayProgress>): DayProgress {
  return {
    id: 'day-001',
    dayId: 'day-001',
    status: 'not_started',
    currentStep: 'review',
    completedStepIds: [],
    updatedAt: '2026-05-26T00:00:00.000Z',
    contentVersion: 'test',
    ...overrides,
  };
}

function createProgressRepository(overrides: Partial<ProgressRepository> = {}): ProgressRepository {
  return {
    getDayProgress: vi.fn().mockResolvedValue(null),
    listDayProgress: vi.fn().mockResolvedValue([]),
    saveDayProgress: vi.fn().mockResolvedValue(undefined),
    saveStepProgress: vi.fn().mockResolvedValue(undefined),
    saveStepCompletion: vi.fn().mockResolvedValue(undefined),
    listStepCompletions: vi.fn().mockResolvedValue([]),
    saveExerciseAttempt: vi.fn().mockResolvedValue(undefined),
    listExerciseAttempts: vi.fn().mockResolvedValue([]),
    saveSceneRemixAttempt: vi.fn().mockResolvedValue(undefined),
    listSceneRemixAttempts: vi.fn().mockResolvedValue([]),
    saveUserOutput: vi.fn().mockResolvedValue(undefined),
    getUserOutput: vi.fn().mockResolvedValue(null),
    listUserOutputs: vi.fn().mockResolvedValue([]),
    savePictureDescription: vi.fn().mockResolvedValue(undefined),
    getPictureDescription: vi.fn().mockResolvedValue(null),
    listPictureDescriptions: vi.fn().mockResolvedValue([]),
    saveWordProgress: vi.fn().mockResolvedValue(undefined),
    listReviewWords: vi.fn().mockResolvedValue([]),
    saveReviewItem: vi.fn().mockResolvedValue(undefined),
    listReviewItems: vi.fn().mockResolvedValue([]),
    getReviewItem: vi.fn().mockResolvedValue(null),
    saveStudyActivity: vi.fn().mockResolvedValue(undefined),
    listStudyActivities: vi.fn().mockResolvedValue([]),
    saveMasteryProgress: vi.fn().mockResolvedValue(undefined),
    getMasteryProgress: vi.fn().mockResolvedValue(null),
    listMasteryProgress: vi.fn().mockResolvedValue([]),
    saveMasteryReviewSession: vi.fn().mockResolvedValue(undefined),
    getMasteryReviewSession: vi.fn().mockResolvedValue(null),
    saveReinforcementPracticeSession: vi.fn().mockResolvedValue(undefined),
    getReinforcementPracticeSession: vi.fn().mockResolvedValue(null),
    listReinforcementPracticeSessions: vi.fn().mockResolvedValue([]),
    ...overrides,
  };
}

describe('App shell', () => {
  it('opens on Today and switches between mobile navigation tabs', async () => {
    const user = userEvent.setup();
    const capabilityAttempts: NonNullable<Awaited<ReturnType<NonNullable<ProgressRepository['listCapabilityCheckAttempts']>>>> = [];
    const repository = createProgressRepository({
      saveCapabilityCheckAttempt: vi.fn(async (attempt) => {
        capabilityAttempts.push(attempt);
      }),
      listCapabilityCheckAttempts: vi.fn(async () => capabilityAttempts),
    });
    vi.spyOn(indexedDbProgressRepository, 'createIndexedDbProgressRepository').mockReturnValue(repository);

    render(<App />);

    expect(screen.getByRole('heading', { name: 'My Name' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Introduce yourself' })).toBeInTheDocument();
    expect(screen.queryByText('No mastery review due today.')).not.toBeInTheDocument();
    const continueButton = await screen.findByRole('button', { name: 'Continue' });
    expect(continueButton).toBeDisabled();
    await user.click(screen.getByRole('button', { name: /Play mission audio|Read listening text/ }));
    await user.click(screen.getByLabelText('She is a student.'));
    await user.type(
      screen.getByLabelText('Your answer'),
      'My name is Li. I am from China. I am a student.',
    );
    await user.click(screen.getByRole('checkbox', { name: 'My answer includes all three ideas.' }));
    await user.click(screen.getByRole('radio', { name: 'Clear' }));
    await user.click(screen.getByRole('button', { name: 'Save capability check' }));
    expect(await screen.findByText('Independent')).toBeInTheDocument();
    await waitFor(() => expect(continueButton).toBeEnabled());
    await user.click(continueButton);
    expect(await screen.findByRole('heading', { name: 'Words' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Continue' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Course' }));
    expect(screen.getByRole('heading', { name: `Week 1: ${basicEnglishCourse.weeks[0].title}` })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: `Week 2: ${basicEnglishCourse.weeks[1].title}` })).toBeInTheDocument();
    expect(screen.getAllByText(/Day \d+:/)).toHaveLength(basicEnglishCourse.weeks.flatMap((week) => week.days).length);
    expect(screen.getAllByText('Complete Week 1 to unlock Home & Things.').length).toBeGreaterThan(0);

    await user.click(screen.getByRole('button', { name: 'Words' }));
    expect(await screen.findByRole('heading', { name: 'Course Words' }, { timeout: 15000 })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Practice' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: 'List' }));
    expect(screen.getByText('name')).toBeInTheDocument();
    expect(screen.getByText('the word for a person or thing')).toBeInTheDocument();
    expect(screen.queryByText(/名字/)).not.toBeInTheDocument();
    expect(screen.getByText('My name is Li.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Read word name' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Read definition for name' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Read example for name' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'List' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Flashcards' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Review' }));
    expect(screen.getByRole('heading', { name: 'Review today' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Me' }));
    expect(screen.getByRole('heading', { name: 'My Progress' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'I Can Say' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'My Expressions' })).toBeInTheDocument();
    expect(screen.getByText('I can say who I am.')).toBeInTheDocument();
    expect(screen.getByText('Complete Day 1')).toBeInTheDocument();
  }, 20000);

  it('shows a real product title in the top bar instead of a dev placeholder', () => {
    render(<App />);

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Basic English');
    expect(screen.queryByText(/MVP/)).not.toBeInTheDocument();
  });

  it('passes production scenario capabilities and capability checks to TodayPage', () => {
    render(<App />);

    expect(todayPageProps.current).toEqual(expect.objectContaining({
      scenarioCapabilities,
      enableCapabilityChecks: true,
    }));
  });

  it('renders a combined Review badge for one manual and one mastery item due today', async () => {
    const now = '2026-05-26T00:00:00.000Z';
    const repository = createProgressRepository({
      listReviewItems: vi.fn().mockResolvedValue([
        createWordReviewItem({ wordId: 'name', wordText: 'name', sourceDayId: 'day-001', now }),
      ]),
      listMasteryProgress: vi.fn().mockResolvedValue([
        createPendingMasteryProgress({ contentType: 'word', contentId: 'name', sourceDayId: 'day-001', now }),
      ]),
    });
    vi.spyOn(indexedDbProgressRepository, 'createIndexedDbProgressRepository').mockReturnValue(repository);

    render(<App />);

    expect(await screen.findByText('2', { selector: '.nav-badge' })).toBeInTheDocument();
  });

  it('counts only the remaining mastery capacity in the Review badge', async () => {
    const now = '2026-05-26T00:00:00.000Z';
    const masteryProgress = Array.from({ length: 10 }, (_, index) => ({
      ...createPendingMasteryProgress({ contentType: 'word', contentId: `word-${index}`, sourceDayId: 'day-001', now }),
      dueAt: '2000-01-01T00:00:00.000Z',
    }));
    const repository = createProgressRepository({
      listMasteryProgress: vi.fn().mockResolvedValue(masteryProgress),
      getMasteryReviewSession: vi.fn().mockResolvedValue({
        id: 'mastery-session-2000-01-01',
        localDate: '2000-01-01',
        completedProgressIds: masteryProgress.slice(0, 7).map((progress) => progress.id),
        updatedAt: now,
      }),
    });
    vi.spyOn(indexedDbProgressRepository, 'createIndexedDbProgressRepository').mockReturnValue(repository);

    render(<App />);

    expect(await screen.findByText('1', { selector: '.nav-badge' })).toBeInTheDocument();
  });

  it('shows Chinese word help only after the learner enables it', async () => {
    const user = userEvent.setup();

    render(<App />);

    await user.click(screen.getByRole('button', { name: 'Words' }));
    await user.click(await screen.findByRole('button', { name: 'List' }, { timeout: 15000 }));
    expect(await screen.findByText('the word for a person or thing', {}, { timeout: 15000 })).toBeInTheDocument();
    expect(screen.queryByText(/名字/)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Me' }));
    await user.click(screen.getByRole('switch', { name: 'Show Chinese help' }));
    await user.click(screen.getByRole('button', { name: 'Words' }));
    await user.click(await screen.findByRole('button', { name: 'List' }, { timeout: 15000 }));

    expect(await screen.findByText('the word for a person or thing', {}, { timeout: 15000 })).toBeInTheDocument();
    expect(screen.getByText(/名字/)).toBeInTheDocument();
  }, 20000);

  it('applies the chosen theme preference to the document root', async () => {
    const user = userEvent.setup();

    render(<App />);

    await user.click(screen.getByRole('button', { name: 'Me' }));
    await user.click(screen.getByRole('radio', { name: 'Dark' }));
    expect(document.documentElement.dataset.theme).toBe('dark');

    await user.click(screen.getByRole('radio', { name: 'Light' }));
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(window.localStorage.getItem('basic-english-theme')).toBe('light');
  });

  it('persists reading aloud settings from the Me page', async () => {
    const user = userEvent.setup();

    render(<App />);

    await user.click(screen.getByRole('button', { name: 'Me' }));

    const readingCheckbox = screen.getByRole('switch', { name: 'Enable reading aloud' });
    expect(readingCheckbox).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Normal' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'American English' })).toBeChecked();

    await user.click(readingCheckbox);
    expect(screen.queryByRole('radio', { name: 'Slow' })).not.toBeVisible();
    await user.click(screen.getByText(/Voice options/));
    await user.click(screen.getByRole('radio', { name: 'Slow' }));
    await user.click(screen.getByRole('radio', { name: 'British English' }));

    expect(window.localStorage.getItem('basic-english-reading-enabled')).toBe('false');
    expect(window.localStorage.getItem('basic-english-reading-rate')).toBe('slow');
    expect(window.localStorage.getItem('basic-english-reading-language')).toBe('en-GB');
  });

  it('uses default reading settings when localStorage reads fail during initial render', async () => {
    const user = userEvent.setup();
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('localStorage read failed');
    });

    render(<App />);

    await user.click(screen.getByRole('button', { name: 'Me' }));

    expect(screen.getByRole('heading', { name: 'My Progress' })).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Enable reading aloud' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Normal' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'American English' })).toBeChecked();
  });

  it('keeps reading settings in memory when localStorage writes fail after a change', async () => {
    const user = userEvent.setup();

    render(<App />);

    await user.click(screen.getByRole('button', { name: 'Me' }));
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('localStorage write failed');
    });

    await user.click(screen.getByRole('switch', { name: 'Enable reading aloud' }));
    await user.click(screen.getByRole('radio', { name: 'Slow' }));
    await user.click(screen.getByRole('radio', { name: 'British English' }));

    expect(screen.getByRole('switch', { name: 'Enable reading aloud' })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: 'Slow' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'British English' })).toBeChecked();
    expect(screen.queryByRole('radio', { name: 'Australian English' })).not.toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'Canadian English' })).not.toBeInTheDocument();
  });

  it('supports Alt+1..5 global tab shortcuts and ? / Escape keyboard shortcuts dialog', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.keyboard('?');
    expect(screen.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Keyboard shortcuts' })).not.toBeInTheDocument();

    await user.keyboard('{Alt>}5{/Alt}');
    expect(screen.getByRole('heading', { name: 'My Progress' })).toBeInTheDocument();

    await user.keyboard('{Alt>}2{/Alt}');
    expect(screen.getByRole('heading', { name: 'A year of everyday English' })).toBeInTheDocument();
  });
});

describe('Me capability progress', () => {
  it('does not render capability results before progress has loaded, then focuses on the next target', async () => {
    const dayProgress = createDeferred<DayProgress[]>();
    const repository = createProgressRepository({
      listDayProgress: vi.fn().mockReturnValue(dayProgress.promise),
    });

    render(<MePage course={basicEnglishCourse} repository={repository} scenarioCapabilities={scenarioCapabilities} />);

    expect(screen.getByText('Loading capabilities...')).toBeInTheDocument();
    expect(screen.queryByText('Complete Day 1')).not.toBeInTheDocument();

    dayProgress.resolve([]);

    expect(await screen.findByText(`0 / ${scenarioCapabilities.length} unlocked`)).toBeInTheDocument();
    expect(screen.getByText('I can say who I am.')).toBeInTheDocument();
    expect(screen.getByText('Complete Day 1')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: `Show all ${scenarioCapabilities.length} capabilities` }),
    ).toBeInTheDocument();
  });

  it('unlocks capabilities for day progress whose current step is done', async () => {
    const repository = createProgressRepository({
      listDayProgress: vi.fn().mockResolvedValue([
        createDayProgress({
          status: 'in_progress',
          currentStep: 'done',
          completedStepIds: ['mastery-review', 'review', 'words', 'patterns', 'drills', 'translate', 'output'],
        }),
      ]),
    });

    render(<MePage course={basicEnglishCourse} repository={repository} scenarioCapabilities={scenarioCapabilities} />);

    expect(await screen.findByText(`1 / ${scenarioCapabilities.length} unlocked`)).toBeInTheDocument();
    const capabilitySection = screen.getByRole('heading', { name: 'I Can Say' }).closest('section');
    expect(capabilitySection).not.toBeNull();
    expect(within(capabilitySection!).getByText('I can say who I am.')).toBeInTheDocument();
  });
});
