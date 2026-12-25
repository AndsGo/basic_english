import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { SpeechProvider } from '../speech/SpeechProvider';
import { DictationPractice } from './DictationPractice';

const items = [{ id: 'book', text: 'book' }, { id: 'cup', text: 'cup' }, { id: 'bag', text: 'bag' }, { id: 'pen', text: 'pen' }];
const service = { isSupported: () => true, speak: vi.fn(() => ({ text: '', lang: 'en-US', rate: 1 })), stop: vi.fn() };
afterEach(() => { cleanup(); localStorage.clear(); vi.restoreAllMocks(); vi.clearAllMocks(); });

function setup(options: { enabled?: boolean; empty?: boolean; onEnableSpeech?: () => void; story?: boolean; startItems?: typeof items; enableBatchAdvance?: boolean; batchSize?: number; onExit?: () => void; renderContext?: (item: (typeof items)[number]) => React.ReactNode } = {}) {
  return render(<SpeechProvider enabled={options.enabled ?? true} rate="normal" service={service}>
    <DictationPractice source={options.story ? 'story' : 'flashcards'} sourceId="test" items={items}
      startItems={options.empty ? [] : (options.startItems ?? items)} showChineseHelp onExit={options.onExit ?? vi.fn()} onEnableSpeech={options.onEnableSpeech}
      enableBatchAdvance={options.enableBatchAdvance} batchSize={options.batchSize}
      renderContext={options.renderContext}
      renderTeaching={item => <>
        <p>Teaching {item.text}</p>
        <button type="button" data-dictation-action="review">Mock review {item.text}</button>
        <button type="button" data-dictation-action="known">Mock known {item.text}</button>
      </>} />
  </SpeechProvider>);
}

it('auto-starts directly into the answer field, conceals answers until resolved, and counts all outcomes across retries', async () => {
  const user = userEvent.setup();
  setup();
  expect(screen.getByRole('textbox', { name: 'Your answer' })).toHaveFocus();
  expect(service.speak).toHaveBeenLastCalledWith('book', 'normal', 'en-US');
  expect(screen.queryByText('Teaching book')).not.toBeInTheDocument();
  await user.type(screen.getByRole('textbox', { name: 'Your answer' }), 'BOOK!');
  await user.click(screen.getByRole('button', { name: 'Check answer' }));
  expect(screen.getByText('Teaching book')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Next' }));
  await user.type(screen.getByRole('textbox', { name: 'Your answer' }), 'cap');
  await user.click(screen.getByRole('button', { name: 'Check answer' }));
  expect(screen.queryByText('Teaching cup')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Check answer' })).toBeDisabled();
  await user.clear(screen.getByRole('textbox', { name: 'Your answer' }));
  await user.type(screen.getByRole('textbox', { name: 'Your answer' }), 'cup');
  await user.click(screen.getByRole('button', { name: 'Check answer' }));
  await user.click(screen.getByRole('button', { name: 'Next' }));
  await user.click(screen.getByRole('button', { name: 'Show answer' }));
  await user.click(screen.getByRole('button', { name: 'Next' }));
  await user.click(screen.getByRole('button', { name: 'Skip' }));
  for (const result of ['1 correct on the first try', '1 correct after retry', '1 answer shown', '1 skipped']) expect(screen.getByText(result)).toBeInTheDocument();
  const retryButton = screen.getByRole('button', { name: 'Practice these 3 again' });
  expect(retryButton).toHaveFocus();
  await user.keyboard('{Enter}');
  expect(service.speak).toHaveBeenLastCalledWith('cup', 'normal', 'en-US');
  for (let index = 0; index < 3; index++) await user.click(screen.getByRole('button', { name: 'Skip' }));
  expect(screen.getByText('Original practice: 1 of 4 correct on the first try.')).toBeInTheDocument();
});

it('auto-resumes a failed first attempt and draft silently at the same start, and only prompts when start position conflicts', async () => {
  const user = userEvent.setup();
  const view = setup();
  await user.type(screen.getByRole('textbox', { name: 'Your answer' }), 'buck');
  await user.click(screen.getByRole('button', { name: 'Check answer' }));
  await user.type(screen.getByRole('textbox', { name: 'Your answer' }), 's');
  view.unmount();
  service.speak.mockClear();

  // Conflicting start position shows prompt with Resume practice focused
  const conflictView = setup({ startItems: items.slice(2) });
  expect(screen.getByRole('button', { name: 'Resume practice' })).toHaveFocus();
  conflictView.unmount();

  // Same start position auto-resumes directly without setup screen or unwanted audio
  setup();
  expect(service.speak).not.toHaveBeenCalled();
  expect(screen.getByRole('textbox', { name: 'Your answer' })).toHaveValue('bucks');
  expect(screen.getByRole('textbox', { name: 'Your answer' })).toHaveFocus();
  await user.click(screen.getByRole('button', { name: 'Check answer' }));
  expect(screen.getByText('Answer shown. Listen and compare.')).toBeInTheDocument();
  expect(screen.getByText('Letters: uc → oo')).toBeInTheDocument();
  expect(screen.getByText('Extra letters: s')).toBeInTheDocument();
  expect(screen.getByRole('textbox', { name: 'Your answer' })).toHaveAttribute('readonly');
});

it('does not consume an attempt for blank input', async () => {
  const user = userEvent.setup();
  setup();
  await user.click(screen.getByRole('button', { name: 'Check answer' }));
  expect(screen.getByText('Type what you hear, or choose Skip.')).toBeInTheDocument();
  const input = screen.getByRole('textbox', { name: 'Your answer' });
  await user.type(input, 'book');
  await user.click(screen.getByRole('button', { name: 'Check answer' }));
  expect(screen.getByText('Teaching book')).toBeInTheDocument();
});

it('does not submit during IME composition and supports Enter after composition', async () => {
  const user = userEvent.setup();
  setup();
  const input = screen.getByRole('textbox', { name: 'Your answer' });
  await user.type(input, 'book');
  await act(async () => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true })); });
  expect(screen.queryByText('Teaching book')).not.toBeInTheDocument();
  await act(async () => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
  expect(screen.getByText('Teaching book')).toBeInTheDocument();
});

it.each([false, true])('supports zero-mouse shortcuts while typing and after check (story=%s)', async (story) => {
  const user = userEvent.setup();
  const onExit = vi.fn();
  setup({ story, onExit, renderContext: item => <p>Context for {item.text}</p> });
  const input = screen.getByRole('textbox', { name: 'Your answer' });
  await user.type(input, 'book');
  service.speak.mockClear();

  // Ctrl+Enter replays normal audio; Ctrl+Shift+Enter plays slow audio
  await act(async () => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true })); });
  expect(service.speak).toHaveBeenCalledOnce();
  expect(service.speak).toHaveBeenLastCalledWith('book', 'normal', 'en-US');
  await act(async () => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, shiftKey: true, bubbles: true })); });
  expect(service.speak).toHaveBeenLastCalledWith('book', 'slow', 'en-US');
  expect(input).toHaveValue('book');
  expect(screen.queryByText('Teaching book')).not.toBeInTheDocument();

  // Enter submits answer and moves focus to Next
  await act(async () => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
  expect(screen.getByText('Teaching book')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Next' })).toHaveFocus();

  // In resolved state, Ctrl+Enter, R, and S replay audio without leaving Next
  service.speak.mockClear();
  await user.keyboard('{Control>}{Enter}{/Control}');
  expect(service.speak).toHaveBeenLastCalledWith('book', 'normal', 'en-US');
  await user.keyboard('s');
  expect(service.speak).toHaveBeenLastCalledWith('book', 'slow', 'en-US');
  await user.keyboard('r');
  expect(service.speak).toHaveBeenLastCalledWith('book', 'normal', 'en-US');

  // Esc inside story context closes only context and restores focus to Next; Esc again exits dictation
  await user.click(screen.getByRole('button', { name: 'Read this page' }));
  expect(screen.getByText('Context for book')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Return to dictation' })).toHaveFocus();
  await user.keyboard('{Escape}');
  expect(screen.queryByText('Context for book')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Next' })).toHaveFocus();
  expect(onExit).not.toHaveBeenCalled();
  await user.keyboard('{Escape}');
  expect(onExit).toHaveBeenCalledOnce();
});

it('keeps an in-memory draft on storage failure and retries saving it', async () => {
  const user = userEvent.setup();
  const save = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
  setup();
  await user.type(screen.getByRole('textbox', { name: 'Your answer' }), 'boo');
  expect(screen.getByText('Kept for this visit. Could not save on this device.')).toBeInTheDocument();
  expect(screen.getByRole('textbox', { name: 'Your answer' })).toHaveValue('boo');
  save.mockRestore();
  await user.click(screen.getByRole('button', { name: 'Retry save' }));
  expect(screen.queryByText('Kept for this visit. Could not save on this device.')).not.toBeInTheDocument();
});

it('offers explicit speech enabling without silently changing preferences', async () => {
  const user = userEvent.setup();
  const onEnableSpeech = vi.fn();
  setup({ enabled: false, onEnableSpeech });
  expect(service.speak).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Play audio' })).toBeDisabled();
  expect(onEnableSpeech).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Enable speech' }));
  expect(onEnableSpeech).toHaveBeenCalledOnce();
});

it('preserves the draft and attempts when replay fails, then allows replay and checking', async () => {
  const user = userEvent.setup();
  setup();
  await user.type(screen.getByRole('textbox', { name: 'Your answer' }), 'book');
  service.speak.mockImplementationOnce(() => { throw new Error('audio unavailable'); });
  await user.click(screen.getByRole('button', { name: 'Play audio' }));
  expect(screen.getByText('Audio could not play. Try Play audio again. Your answer is still here.')).toBeInTheDocument();
  expect(screen.getByRole('textbox', { name: 'Your answer' })).toHaveValue('book');
  expect(screen.getByRole('textbox', { name: 'Your answer' })).toHaveFocus();
  await user.click(screen.getByRole('button', { name: 'Play slowly' }));
  expect(service.speak).toHaveBeenLastCalledWith('book', 'slow', 'en-US');
  await user.click(screen.getByRole('button', { name: 'Check answer' }));
  await user.click(screen.getByRole('button', { name: 'Next' }));
  for (let index = 0; index < 3; index++) await user.click(screen.getByRole('button', { name: 'Skip' }));
  expect(screen.getByText('1 correct on the first try')).toBeInTheDocument();
});

it('does not start an empty collection and focuses the heading when Start is disabled', () => {
  setup({ empty: true });
  expect(screen.getByRole('button', { name: 'Start' })).toBeDisabled();
  expect(screen.getByRole('heading', { name: 'Dictation' })).toHaveFocus();
  expect(screen.getByText('No eligible items here. Return to choose another collection.')).toBeInTheDocument();
  expect(service.speak).not.toHaveBeenCalled();
});

it('chains round after round via keyboard: retry missed first, Tab+Enter to skip retry, and Next batch without cursor regression', async () => {
  const user = userEvent.setup();
  setup({ startItems: items.slice(0, 2), enableBatchAdvance: true, batchSize: 2 });

  // Batch 1: miss item 1 ('book'), get item 2 ('cup') right
  await user.tab(); // Check answer
  await user.tab(); // Show answer
  await user.keyboard('{Enter}'); // Reveal answer for 'book'
  await user.keyboard('{Enter}'); // Next -> 'cup'
  await user.keyboard('cup{Enter}'); // Correct on 'cup'
  await user.keyboard('{Enter}'); // Next -> Practice complete

  // Retry button is primary & focused; Next 2 words is right after it in Tab order
  const retryBtn = screen.getByRole('button', { name: 'Practice these 1 again' });
  const nextBatchBtn = screen.getByRole('button', { name: 'Next 2 words' });
  expect(retryBtn).toHaveFocus();

  // Press Enter to retry missed 'book' first
  await user.keyboard('{Enter}');
  expect(screen.getByText('Word 1 of 1')).toBeInTheDocument();
  await user.keyboard('book{Enter}');
  await user.keyboard('{Enter}'); // Complete retry with 0 remaining errors

  // Even though retry ended at 'book' (index 0), Next 2 words starts at 'bag' (index 2), focused automatically!
  expect(nextBatchBtn.textContent).toBe('Next 2 words');
  expect(screen.getByRole('button', { name: 'Next 2 words' })).toHaveFocus();
  await user.keyboard('{Enter}');
  expect(service.speak).toHaveBeenLastCalledWith('bag', 'normal', 'en-US');

  // Miss 'bag', pass 'pen', then use Tab + Enter on completion to skip retry and reach end-of-deck restart
  await user.click(screen.getByRole('button', { name: 'Skip' }));
  await user.keyboard('pen{Enter}');
  await user.keyboard('{Enter}');
  expect(screen.getByRole('button', { name: 'Practice these 1 again' })).toHaveFocus();
  expect(screen.getByText('You have reached the end of these words.')).toBeInTheDocument();
  await user.tab();
  expect(screen.getByRole('button', { name: 'Restart from beginning' })).toHaveFocus();
  await user.keyboard('{Enter}');
  expect(service.speak).toHaveBeenLastCalledWith('book', 'normal', 'en-US');
});

it('shows context clues for homophones by default, plays example audio with Alt+Enter/E, gives first-error scaffolds, and batch-reviews missed words with 1', async () => {
  const user = userEvent.setup();
  const onReviewMissed = vi.fn().mockResolvedValue(undefined);
  const customItems = [
    { id: 'know', text: 'know', requiresContext: true, contextClue: 'I ___ your name.', exampleAudioText: 'I know your name.' },
    { id: 'friend', text: 'friend', requiresContext: false, contextClue: 'My ___ is kind.', exampleAudioText: 'My friend is kind.' },
  ];
  render(<SpeechProvider enabled rate="normal" service={service}>
    <DictationPractice source="flashcards" sourceId="ctx-test" items={customItems} startItems={customItems}
      showChineseHelp={false} onExit={vi.fn()} onReviewMissed={onReviewMissed}
      renderTeaching={item => <p>Teaching {item.text}</p>} />
  </SpeechProvider>);

  // Homophone shows masked sentence immediately
  expect(screen.getByText('I ___ your name.')).toBeInTheDocument();
  await user.keyboard('{Alt>}{Enter}{/Alt}');
  expect(service.speak).toHaveBeenLastCalledWith('I know your name.', 'normal', 'en-US');
  await user.keyboard('know{Enter}');
  await user.keyboard('e');
  expect(service.speak).toHaveBeenLastCalledWith('I know your name.', 'normal', 'en-US');
  await user.keyboard('{Enter}');

  // Normal word conceals sentence clue initially, then shows length + sentence clue after 1st wrong try
  expect(screen.queryByText(/My ___ is kind\./)).not.toBeInTheDocument();
  await user.keyboard('freind{Enter}');
  expect(screen.getByText('Hint: 6 letters · My ___ is kind.')).toBeInTheDocument();

  // Second failure shows character-level diff
  await user.keyboard('s{Enter}');
  expect(screen.getByText('Letters: ei → ie')).toBeInTheDocument();
  expect(screen.getByText('Extra letters: s')).toBeInTheDocument();
  await user.keyboard('{Enter}');

  // Summary screen allows pressing 1 to batch-add missed words to review
  expect(screen.getByRole('button', { name: 'Add 1 missed word to review' })).toBeInTheDocument();
  await user.keyboard('1');
  expect(onReviewMissed).toHaveBeenCalledWith(['friend']);
  expect(await screen.findByText('Added 1 missed word to review.')).toBeInTheDocument();
});
