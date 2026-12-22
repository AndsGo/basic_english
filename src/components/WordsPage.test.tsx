import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { basicEnglishCourse } from '../content/course';
import { week1Course } from '../content/week1';
import type { ReviewItem } from '../domain/review';
import { SpeechProvider } from '../speech/SpeechProvider';
import type { ProgressRepository, WordProgress } from '../storage/progressRepository';
import { WordsPage } from './WordsPage';

it('switches stories and restores their independent reading and answer records', async () => {
  const user = userEvent.setup();
  const repository = createRepository();
  const saveWordProgress = vi.spyOn(repository, 'saveWordProgress');
  renderWithSpeech(<WordsPage course={basicEnglishCourse} repository={repository} />);
  await user.click(screen.getByRole('button', { name: 'Read a story with under' }));
  expect(screen.getByRole('heading', { name: 'Where is my bag?' })).toBeInTheDocument();
  for (let index = 0; index < 3; index++) await user.click(screen.getByRole('button', { name: 'Next page' }));
  await user.click(screen.getByRole('button', { name: 'Finish story' }));
  await user.click(screen.getByRole('button', { name: 'No, it is under the table.' }));
  expect(screen.getByRole('status')).toHaveTextContent('Under means below.');
  await user.selectOptions(screen.getByRole('combobox', { name: 'Choose a story' }), 'open-the-box');
  expect(screen.getByText('1 / 4')).toBeInTheDocument();
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(screen.queryByText(/Week 3.*Read/)).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Read story word open' })).toBeInTheDocument();
  await user.selectOptions(screen.getByRole('combobox', { name: 'Choose a story' }), 'under-the-chair');
  expect(screen.getByText(/Week 3.*Read/)).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Your turn' })).toBeInTheDocument();
  expect(saveWordProgress).not.toHaveBeenCalled();
  localStorage.removeItem('basic-english-story-under-the-chair-read');
});

const speechService = {
  isSupported: () => true,
  speak: vi.fn(() => null),
  stop: vi.fn(),
};

it('can browse beyond the first library batch and resets when searching', async () => {
  const user = userEvent.setup();
  renderWithSpeech(<WordsPage course={basicEnglishCourse} repository={createRepository()} />);
  await user.click(screen.getByRole('button', { name: '850 Library' }));
  expect(screen.getAllByRole('listitem')).toHaveLength(120);
  await user.click(screen.getByRole('button', { name: 'Show more' }));
  expect(screen.getAllByRole('listitem')).toHaveLength(240);
  while (screen.queryByRole('button', { name: 'Show more' })) {
    await user.click(screen.getByRole('button', { name: 'Show more' }));
  }
  expect(screen.getByRole('listitem', { name: /^young / })).toBeInTheDocument();
  await user.type(screen.getByRole('searchbox'), 'young');
  expect(screen.getAllByRole('listitem')).toHaveLength(1);
  await user.clear(screen.getByRole('searchbox'));
  expect(screen.getAllByRole('listitem')).toHaveLength(120);
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.clearAllMocks();
});

function renderWithSpeech(ui: ReactNode) {
  return render(
    <SpeechProvider enabled rate="normal" service={speechService}>
      {ui}
    </SpeechProvider>,
  );
}

function createRepository(): ProgressRepository {
  const wordProgress: WordProgress[] = [];
  const reviewItems: ReviewItem[] = [];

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
    async saveWordProgress(progress) {
      const existingIndex = wordProgress.findIndex((item) => item.id === progress.id);

      if (existingIndex >= 0) {
        wordProgress[existingIndex] = progress;
      } else {
        wordProgress.push(progress);
      }
    },
    async listReviewWords() {
      return wordProgress.filter((progress) => progress.status === 'review' || progress.status === 'seen');
    },
    async saveReviewItem(item) {
      const existingIndex = reviewItems.findIndex((reviewItem) => reviewItem.id === item.id);

      if (existingIndex >= 0) {
        reviewItems[existingIndex] = item;
      } else {
        reviewItems.push(item);
      }
    },
    async listReviewItems(status) {
      return reviewItems.filter((item) => (status ? item.status === status : true));
    },
    async getReviewItem(id) {
      return reviewItems.find((item) => item.id === id) ?? null;
    },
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
  };
}

describe('WordsPage', () => {
  it('defaults to the existing list mode', () => {
    renderWithSpeech(<WordsPage course={week1Course} repository={createRepository()} />);

    expect(screen.getByRole('heading', { name: 'Course Words' })).toBeInTheDocument();
    expect(screen.getByText('the word for a person or thing')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'List' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByLabelText('Word flashcards')).not.toBeInTheDocument();
  });

  it('shows phonetics in list mode', () => {
    renderWithSpeech(<WordsPage course={week1Course} repository={createRepository()} />);

    expect(screen.getByText('/neɪm/')).toBeInTheDocument();
  });

  it('keeps phonetics visible when Chinese help is off', () => {
    renderWithSpeech(<WordsPage course={week1Course} repository={createRepository()} />);

    expect(screen.getByText('/neɪm/')).toBeInTheDocument();
    expect(screen.queryByText(/Chinese:/)).not.toBeInTheDocument();
  });

  it('switches to flashcards and renders image-backed content', async () => {
    renderWithSpeech(
      <WordsPage course={week1Course} repository={createRepository()} imageByWordId={{ student: '/student.png' }} />,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Flashcards' }));

    expect(screen.getByLabelText('Word flashcards')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'student flashcard illustration' })).toBeInTheDocument();
  });

  it('shows the Basic English 850 library with course coverage', async () => {
    renderWithSpeech(<WordsPage course={basicEnglishCourse} repository={createRepository()} />);

    await userEvent.click(screen.getByRole('button', { name: '850 Library' }));

    expect(screen.getByRole('heading', { name: 'Basic English 850 Library' })).toBeInTheDocument();
    expect(screen.getByText('850 / 850')).toBeInTheDocument();
    expect(screen.getByText('100% course coverage')).toBeInTheDocument();
    expect(screen.getByRole('listitem', { name: /account in course/i })).toBeInTheDocument();
    expect(screen.getByRole('listitem', { name: /against in course/i })).toBeInTheDocument();
  });

  it('filters the Basic English 850 library by search and course status', async () => {
    renderWithSpeech(<WordsPage course={basicEnglishCourse} repository={createRepository()} />);

    await userEvent.click(screen.getByRole('button', { name: '850 Library' }));
    await userEvent.click(screen.getByRole('button', { name: 'Future' }));
    await userEvent.type(screen.getByLabelText('Search Basic English 850 words'), 'a');

    expect(screen.getByText('No words match this filter.')).toBeInTheDocument();
    expect(screen.queryByRole('listitem', { name: /account in course/i })).not.toBeInTheDocument();
  });

  it('does not show missing-image fallback for real course flashcards', async () => {
    renderWithSpeech(<WordsPage course={basicEnglishCourse} repository={createRepository()} />);

    await userEvent.click(screen.getByRole('button', { name: 'Flashcards' }));

    expect(screen.queryByText('No image yet')).not.toBeInTheDocument();
    expect(screen.getByRole('img')).toHaveAttribute('alt', expect.stringContaining('flashcard illustration'));
  });

  it('shows Chinese help on the flashcard back when enabled', async () => {
    renderWithSpeech(
      <WordsPage course={week1Course} repository={createRepository()} imageByWordId={{ name: '/name.png' }} showChineseHelp />,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Flashcards' }));
    await userEvent.click(screen.getByRole('button', { name: 'Flip' }));

    expect(screen.getByText(/Chinese:/)).toBeInTheDocument();
  });

  it('saves known word progress from flashcards', async () => {
    const repository = createRepository();
    const onProgressChange = vi.fn();
    renderWithSpeech(
      <WordsPage
        course={week1Course}
        repository={repository}
        imageByWordId={{ name: '/name.png' }}
        onProgressChange={onProgressChange}
      />,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Flashcards' }));
    await userEvent.click(screen.getByRole('button', { name: 'Flip' }));
    await userEvent.click(screen.getByRole('button', { name: 'I know this' }));

    await waitFor(async () => {
      await expect(repository.listReviewWords()).resolves.toHaveLength(0);
    });
    expect(onProgressChange).toHaveBeenCalled();
    expect(screen.getByText('Marked Known')).toBeInTheDocument();
  });

  it('saves review word progress and creates one active review item', async () => {
    const repository = createRepository();
    renderWithSpeech(
      <WordsPage course={week1Course} repository={repository} imageByWordId={{ name: '/name.png' }} />,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Flashcards' }));
    await userEvent.click(screen.getByRole('button', { name: 'Flip' }));
    await userEvent.click(screen.getByRole('button', { name: 'Add to review' }));
    await userEvent.click(screen.getByRole('button', { name: 'Add to review' }));

    expect(await repository.listReviewWords()).toHaveLength(1);
    const activeReviews = await repository.listReviewItems('active');
    expect(activeReviews).toHaveLength(1);
    expect(activeReviews[0]).toMatchObject({ type: 'word', wordId: 'name', prompt: 'name', sourceDayId: 'words-page' });
    expect(screen.getByText('Added to Review')).toBeInTheDocument();
  });

  it('resolves an active word review item when the learner marks the word known', async () => {
    const repository = createRepository();
    renderWithSpeech(
      <WordsPage course={week1Course} repository={repository} imageByWordId={{ name: '/name.png' }} />,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Flashcards' }));
    await userEvent.click(screen.getByRole('button', { name: 'Flip' }));
    await userEvent.click(screen.getByRole('button', { name: 'Add to review' }));
    expect(await repository.listReviewItems('active')).toHaveLength(1);

    await userEvent.click(screen.getByRole('button', { name: 'I know this' }));

    expect(await repository.listReviewItems('active')).toHaveLength(0);
    expect(await repository.listReviewItems('known')).toHaveLength(1);
    expect(screen.getByText('Marked Known')).toBeInTheDocument();
  });

  it('paginates and filters the 900+ course words list by search query and story availability', async () => {
    const user = userEvent.setup();
    renderWithSpeech(<WordsPage course={basicEnglishCourse} repository={createRepository()} />);

    expect(screen.getByText(/Showing 120 of \d+ words\./)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Show more words' }));
    expect(screen.getByText(/Showing 240 of \d+ words\./)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'With story' }));
    expect(screen.getByRole('button', { name: 'Read a story with give' })).toBeInTheDocument();

    await user.type(screen.getByRole('searchbox', { name: 'Search course words' }), 'give');
    expect(screen.getByRole('button', { name: 'Read a story with give' })).toBeInTheDocument();
  });
});
