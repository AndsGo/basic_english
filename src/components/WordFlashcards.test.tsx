import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Word } from '../domain/types';
import { SpeechProvider } from '../speech/SpeechProvider';
import { WordFlashcards } from './WordFlashcards';
import { week3Words } from '../content/week3';

const words: Word[] = [
  {
    id: 'name',
    text: 'name',
    category: 'general_thing',
    definition: 'the word for a person or thing',
    phonetic: '/ne\u026am/',
    chinese: '名字',
    example: 'My name is Li.',
    weekIntroduced: 1,
    tags: ['identity'],
  },
  {
    id: 'room',
    text: 'room',
    category: 'picturable_thing',
    definition: 'a part of a house',
    phonetic: '/ru\u02d0m/',
    chinese: '房间',
    example: 'My room is small.',
    weekIntroduced: 2,
    tags: ['home'],
  },
];

const speechService = {
  isSupported: () => true,
  speak: vi.fn(() => null),
  stop: vi.fn(),
};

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

describe('WordFlashcards', () => {
  it('conceals dictation teaching content and changes review only on explicit action (including 1/2 shortcuts), preserving the study face', async () => {
    const user = userEvent.setup();
    const onReview = vi.fn().mockResolvedValue(undefined);
    const onKnow = vi.fn().mockResolvedValue(undefined);
    renderWithSpeech(<WordFlashcards words={words} imageByWordId={{ room: '/room.png' }} showChineseHelp onKnow={onKnow} onReview={onReview} />);
    await user.click(screen.getByRole('button', { name: 'Flip' }));
    await user.keyboard('d');
    expect(screen.getByRole('img')).toHaveAttribute('src', '/room.png');
    expect(screen.queryByText('/ruːm/')).not.toBeInTheDocument();
    expect(screen.queryByText('房间')).not.toBeInTheDocument();
    expect(screen.queryByText('My room is small.')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Read word room' })).not.toBeInTheDocument();
    await user.keyboard('room{Enter}');
    expect(screen.getByText('/ruːm/')).toBeInTheDocument();
    expect(screen.getByText('房间')).toBeInTheDocument();
    expect(onKnow).not.toHaveBeenCalled();
    expect(onReview).not.toHaveBeenCalled();
    await user.keyboard('1');
    expect(onReview).toHaveBeenCalledWith(words[1]);
    await user.keyboard('2');
    expect(onKnow).toHaveBeenCalledWith(words[1]);
    await user.keyboard('{Escape}');
    expect(screen.getByText('a part of a house')).toBeInTheDocument();
    expect(screen.getByText('1 / 2')).toBeInTheDocument();
  });

  it('starts immediately at the current image-ordered position without wrapping to earlier words', async () => {
    const user = userEvent.setup();
    renderWithSpeech(<WordFlashcards words={words} imageByWordId={{ room: '/room.png' }} onKnow={vi.fn()} onReview={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.click(screen.getByRole('button', { name: 'Dictation' }));
    expect(screen.getByText('Word 1 of 1')).toBeInTheDocument();
    expect(speechService.speak).toHaveBeenLastCalledWith('name', 'normal', 'en-US');
    await user.click(screen.getByRole('button', { name: 'Skip' }));
    expect(screen.getByText('1 skipped')).toBeInTheDocument();
  });

  it('explains frequency with explicit records, preserving navigation speech and the example on Flip', async () => {
    const frequencyWords = ['always', 'never'].map((id) => week3Words.find((word) => word.id === id)!);
    renderWithSpeech(
      <WordFlashcards words={frequencyWords} imageByWordId={{ always: '/always.png', never: '/never.png' }} onKnow={vi.fn()} onReview={vi.fn()} />,
    );
    expect(screen.getAllByRole('listitem')).toHaveLength(7);
    expect(screen.getAllByRole('listitem').every((item) => item.getAttribute('aria-label')?.endsWith(': yes'))).toBe(true);
    expect(screen.getByText('Every time.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(speechService.speak).toHaveBeenCalled();
    expect(screen.getByText('Sleep at school')).toBeInTheDocument();
    expect(screen.getAllByRole('listitem').every((item) => item.getAttribute('aria-label')?.endsWith(': no'))).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: 'Flip' }));
    expect(screen.getByText('I never sleep at school.')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Daily record' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Previous' }));
    expect(screen.getByText('Every time.')).toBeInTheDocument();
  });

  it('shows a concrete first action with an accessible order sequence', () => {
    const first = week3Words.find((word) => word.id === 'first')!;
    renderWithSpeech(
      <WordFlashcards words={[first]} imageByWordId={{ first: '/first.png' }} onKnow={vi.fn()} onReview={vi.fn()} />,
    );

    expect(screen.getByText('first: Put on clothes.')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Going out: example order' })).toBeInTheDocument();
    expect(screen.getByRole('list')).toHaveTextContent('Put on clothes.');
    expect(screen.getByRole('list')).toHaveTextContent('Go to school.');
  });

  it('uses the same fact statement to distinguish true from false', async () => {
    const truthWords: Word[] = [
      { id: 'true', text: 'true', category: 'general_thing', definition: 'in agreement with fact', phonetic: '/truː/', chinese: '真实的', example: 'This is true.', weekIntroduced: 1, tags: [] },
      { id: 'false', text: 'false', category: 'general_thing', definition: 'not in agreement with fact', phonetic: '/fɔːls/', chinese: '错误的', example: 'This is false.', weekIntroduced: 1, tags: [] },
    ];
    renderWithSpeech(
      <WordFlashcards words={truthWords} imageByWordId={{ true: '/true.png', false: '/false.png' }} onKnow={vi.fn()} onReview={vi.fn()} />,
    );

    expect(screen.getByLabelText('Fact check')).toHaveTextContent('True. The cat is in the basket.');
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByLabelText('Fact check')).toHaveTextContent('False. The cat is not in the basket.');
  });

  it('shows image-backed words first on the front side', () => {
    renderWithSpeech(
      <WordFlashcards words={words} imageByWordId={{ room: '/room.png' }} onKnow={vi.fn()} onReview={vi.fn()} />,
    );

    expect(screen.getByRole('img', { name: 'room flashcard illustration' })).toHaveAttribute('src', '/room.png');
    expect(screen.getByRole('heading', { name: 'room' })).toBeInTheDocument();
    expect(screen.getByText('1 / 2')).toBeInTheDocument();
    expect(screen.queryByText('a part of a house')).not.toBeInTheDocument();
  });

  it('shows phonetics on the front side', () => {
    renderWithSpeech(
      <WordFlashcards words={words} imageByWordId={{ room: '/room.png' }} onKnow={vi.fn()} onReview={vi.fn()} />,
    );

    expect(screen.getByText('/ru\u02d0m/')).toBeInTheDocument();
  });

  it('shows phonetics on the back side', async () => {
    renderWithSpeech(
      <WordFlashcards words={words} imageByWordId={{ room: '/room.png' }} onKnow={vi.fn()} onReview={vi.fn()} />,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Flip' }));

    expect(screen.getByText('/ru\u02d0m/')).toBeInTheDocument();
  });

  it('flips to definition and example with optional Chinese hidden by default', async () => {
    renderWithSpeech(
      <WordFlashcards words={words} imageByWordId={{ room: '/room.png' }} onKnow={vi.fn()} onReview={vi.fn()} />,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Flip' }));

    expect(screen.getByText('a part of a house')).toBeInTheDocument();
    expect(screen.getByText('My room is small.')).toBeInTheDocument();
    const wordSpeechButton = screen.getByRole('button', { name: 'Read word room' });
    expect(wordSpeechButton).toBeInTheDocument();
    expect(wordSpeechButton.parentElement).toHaveClass('flashcard-word-heading');
    expect(screen.queryByText('房间')).not.toBeInTheDocument();
  });

  it('shows Chinese on the back when enabled', async () => {
    renderWithSpeech(
      <WordFlashcards
        words={words}
        imageByWordId={{ room: '/room.png' }}
        showChineseHelp
        onKnow={vi.fn()}
        onReview={vi.fn()}
      />,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Flip' }));

    const chinese = screen.getByText('房间');
    expect(chinese).toHaveAttribute('lang', 'zh');
    expect(screen.getByText(/Chinese:/)).toBeInTheDocument();
  });

  it('saves review feedback and keeps the learner in the deck', async () => {
    const onReview = vi.fn().mockResolvedValue(undefined);
    renderWithSpeech(
      <WordFlashcards words={words} imageByWordId={{ room: '/room.png' }} onKnow={vi.fn()} onReview={onReview} />,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Flip' }));
    await userEvent.click(screen.getByRole('button', { name: 'Add to review' }));

    expect(onReview).toHaveBeenCalledWith(words[1]);
    expect(await screen.findByText('Added to Review')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'room' })).toBeInTheDocument();
  });

  it('saves known feedback', async () => {
    const onKnow = vi.fn().mockResolvedValue(undefined);
    renderWithSpeech(
      <WordFlashcards words={words} imageByWordId={{ room: '/room.png' }} onKnow={onKnow} onReview={vi.fn()} />,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Flip' }));
    await userEvent.click(screen.getByRole('button', { name: 'I know this' }));

    expect(onKnow).toHaveBeenCalledWith(words[1]);
    expect(await screen.findByText('Marked Known')).toBeInTheDocument();
  });

  it('navigates next and previous, resetting to the front side', async () => {
    renderWithSpeech(
      <WordFlashcards words={words} imageByWordId={{ room: '/room.png' }} onKnow={vi.fn()} onReview={vi.fn()} />,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Flip' }));
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));

    expect(screen.getByRole('heading', { name: 'name' })).toBeInTheDocument();
    expect(screen.getByText('2 / 2')).toBeInTheDocument();
    expect(screen.queryByText('the word for a person or thing')).not.toBeInTheDocument();
    expect(screen.getByText('No image yet')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Previous' }));

    expect(screen.getByRole('heading', { name: 'room' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
  });

  it('reads the front word only when the learner moves through image flashcards', async () => {
    renderWithSpeech(
      <WordFlashcards words={words} imageByWordId={{ room: '/room.png' }} onKnow={vi.fn()} onReview={vi.fn()} />,
    );

    expect(speechService.speak).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(speechService.speak).toHaveBeenLastCalledWith('name', 'normal', 'en-US');

    await userEvent.click(screen.getByRole('button', { name: 'Previous' }));
    expect(speechService.speak).toHaveBeenLastCalledWith('room', 'normal', 'en-US');
  });

  it('clamps the current card when the deck shrinks', async () => {
    const { rerender } = renderWithSpeech(
      <WordFlashcards words={words} imageByWordId={{ room: '/room.png' }} onKnow={vi.fn()} onReview={vi.fn()} />,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByRole('heading', { name: 'name' })).toBeInTheDocument();

    rerender(
      <SpeechProvider enabled rate="normal" service={speechService}>
        <WordFlashcards words={[words[1]]} imageByWordId={{ room: '/room.png' }} onKnow={vi.fn()} onReview={vi.fn()} />
      </SpeechProvider>,
    );

    expect(screen.getByRole('heading', { name: 'room' })).toBeInTheDocument();
    expect(screen.getByText('1 / 1')).toBeInTheDocument();
  });

  it('keeps navigation disabled while save feedback is pending', async () => {
    let resolveReview: () => void = () => undefined;
    const onReview = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveReview = resolve;
        }),
    );
    renderWithSpeech(
      <WordFlashcards words={words} imageByWordId={{ room: '/room.png' }} onKnow={vi.fn()} onReview={onReview} />,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Flip' }));
    await userEvent.click(screen.getByRole('button', { name: 'Add to review' }));

    expect(screen.getByRole('button', { name: 'Flip' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();

    resolveReview();

    expect(await screen.findByText('Added to Review')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next' })).not.toBeDisabled();
  });

  it('announces save feedback to assistive technology via a status role', async () => {
    const onReview = vi.fn().mockResolvedValue(undefined);
    renderWithSpeech(
      <WordFlashcards words={words} imageByWordId={{ room: '/room.png' }} onKnow={vi.fn()} onReview={onReview} />,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Flip' }));
    await userEvent.click(screen.getByRole('button', { name: 'Add to review' }));

    const status = await screen.findByRole('status');
    expect(status).toHaveTextContent('Added to Review');
  });

  it('announces save errors assertively via an alert role', async () => {
    const onReview = vi.fn().mockRejectedValue(new Error('offline'));
    renderWithSpeech(
      <WordFlashcards words={words} imageByWordId={{ room: '/room.png' }} onKnow={vi.fn()} onReview={onReview} />,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Flip' }));
    await userEvent.click(screen.getByRole('button', { name: 'Add to review' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Could not save. Try again.');
  });

  it('supports tapping the card surface to flip, keyboard shortcuts (Space, ArrowLeft/Right, R, 1, 2), and horizontal swipe', async () => {
    const user = userEvent.setup();
    const onKnow = vi.fn().mockResolvedValue(undefined);
    const onReview = vi.fn().mockResolvedValue(undefined);
    renderWithSpeech(
      <WordFlashcards words={words} imageByWordId={{ room: '/room.png' }} onKnow={onKnow} onReview={onReview} />,
    );

    const card = screen.getByRole('article');
    // Tap surface flips to back
    await user.click(card);
    expect(screen.getByText('a part of a house')).toBeInTheDocument();

    // Space flips back to front
    await user.keyboard(' ');
    expect(screen.queryByText('a part of a house')).not.toBeInTheDocument();

    // R replays current word audio
    await user.keyboard('r');
    expect(speechService.speak).toHaveBeenLastCalledWith('room', 'normal', 'en-US');

    // Key 1 marks Add to review directly
    await user.keyboard('1');
    expect(onReview).toHaveBeenCalledWith(words[1]);

    // ArrowRight moves to next card
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('heading', { name: 'name' })).toBeInTheDocument();

    // Key 2 marks Known
    await user.keyboard('2');
    expect(onKnow).toHaveBeenCalledWith(words[0]);

    // Horizontal swipe right returns to previous card
    fireEvent.touchStart(screen.getByRole('article'), { touches: [{ clientX: 90, clientY: 180 }] });
    fireEvent.touchEnd(screen.getByRole('article'), { changedTouches: [{ clientX: 210, clientY: 184 }] });
    expect(screen.getByRole('heading', { name: 'room' })).toBeInTheDocument();
  });

  it('unlocks homophone words with masked clues, switches practice scope by progress/week, and adds missed words to review on summary', async () => {
    const user = userEvent.setup();
    const onReview = vi.fn().mockResolvedValue(undefined);
    const homophoneAndWeekWords: Word[] = [
      ...words,
      {
        id: 'know',
        text: 'know',
        category: 'operation',
        definition: 'have knowledge of',
        phonetic: '/nəʊ/',
        chinese: '知道',
        example: 'I know your name.',
        weekIntroduced: 1,
        tags: ['mind'],
      },
    ];
    renderWithSpeech(
      <WordFlashcards
        words={homophoneAndWeekWords}
        currentWeek={1}
        onKnow={vi.fn()}
        onReview={onReview}
      />,
    );

    await user.keyboard('d');
    const scopeSelect = screen.getByRole('combobox', { name: 'Practice scope' });
    // Switch to Current progress (Week 1): includes 'name' and unlocked homophone 'know', excludes Week 2 'room'
    await user.selectOptions(scopeSelect, 'progress');
    expect(screen.getByText('Word 1 of 2')).toBeInTheDocument();
    expect(speechService.speak).toHaveBeenLastCalledWith('name', 'normal', 'en-US');
    await user.keyboard('name{Enter}');
    await user.keyboard('{Enter}');

    // Word 2 of 2 is 'know' with masked sentence clue shown by default
    expect(screen.getByText('I ___ your name.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Skip' }));

    // Batch-add missed word ('know') to review from summary screen
    await user.click(screen.getByRole('button', { name: 'Add 1 missed word to review' }));
    expect(onReview).toHaveBeenCalledWith(homophoneAndWeekWords[2]);
  });
});
