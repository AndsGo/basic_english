import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { SpeechProvider } from '../speech/SpeechProvider';
import { DictationPractice } from './DictationPractice';

const items = [{ id: 'book', text: 'book' }, { id: 'cup', text: 'cup' }, { id: 'bag', text: 'bag' }, { id: 'pen', text: 'pen' }];
const service = { isSupported: () => true, speak: vi.fn(() => ({ text: '', lang: 'en-US', rate: 1 })), stop: vi.fn() };
afterEach(() => { cleanup(); localStorage.clear(); vi.restoreAllMocks(); vi.clearAllMocks(); });

function setup(options: { enabled?: boolean; empty?: boolean; onEnableSpeech?: () => void; story?: boolean } = {}) {
  return render(<SpeechProvider enabled={options.enabled ?? true} rate="normal" service={service}>
    <DictationPractice source={options.story ? 'story' : 'flashcards'} sourceId="test" items={items}
      startItems={options.empty ? [] : items} showChineseHelp onExit={vi.fn()} onEnableSpeech={options.onEnableSpeech}
      renderTeaching={item => <p>Teaching {item.text}</p>} />
  </SpeechProvider>);
}

it('conceals answers until resolved and counts all outcomes without changing original retry results', async () => {
  const user = userEvent.setup();
  setup();
  await user.click(screen.getByRole('button', { name: 'Start' }));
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
  await user.click(screen.getByRole('button', { name: 'Practice these 3 again' }));
  expect(service.speak).toHaveBeenLastCalledWith('cup', 'normal', 'en-US');
  for (let index = 0; index < 3; index++) await user.click(screen.getByRole('button', { name: 'Skip' }));
  expect(screen.getByText('Original practice: 1 of 4 correct on the first try.')).toBeInTheDocument();
});

it('resumes a failed first attempt and draft silently, then reveals after the second failure', async () => {
  const user = userEvent.setup();
  const view = setup();
  await user.click(screen.getByRole('button', { name: 'Start' }));
  await user.type(screen.getByRole('textbox', { name: 'Your answer' }), 'buck');
  await user.click(screen.getByRole('button', { name: 'Check answer' }));
  await user.type(screen.getByRole('textbox', { name: 'Your answer' }), 's');
  view.unmount();
  service.speak.mockClear();
  setup();
  await user.click(screen.getByRole('button', { name: 'Resume practice' }));
  expect(service.speak).not.toHaveBeenCalled();
  expect(screen.getByRole('textbox', { name: 'Your answer' })).toHaveValue('bucks');
  await user.click(screen.getByRole('button', { name: 'Check answer' }));
  expect(screen.getByText('Answer shown. Listen and compare.')).toBeInTheDocument();
  expect(screen.getByText('Changed word: bucks → book')).toBeInTheDocument();
  expect(screen.getByRole('textbox', { name: 'Your answer' })).toHaveAttribute('readonly');
});

it('does not consume an attempt for blank input', async () => {
  const user = userEvent.setup();
  setup();
  await user.click(screen.getByRole('button', { name: 'Start' }));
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
  await user.click(screen.getByRole('button', { name: 'Start' }));
  const input = screen.getByRole('textbox', { name: 'Your answer' });
  await user.type(input, 'book');
  await act(async () => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true })); });
  expect(screen.queryByText('Teaching book')).not.toBeInTheDocument();
  await act(async () => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
  expect(screen.getByText('Teaching book')).toBeInTheDocument();
});

it.each([false, true])('checks with Enter and replays with Ctrl+Enter (story=%s)', async (story) => {
  const user = userEvent.setup();
  setup({ story });
  await user.click(screen.getByRole('button', { name: 'Start' }));
  const input = screen.getByRole('textbox', { name: 'Your answer' });
  await user.type(input, 'book');
  service.speak.mockClear();
  await act(async () => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true })); });
  expect(service.speak).toHaveBeenCalledOnce();
  expect(service.speak).toHaveBeenLastCalledWith('book', 'normal', 'en-US');
  expect(input).toHaveValue('book');
  expect(screen.queryByText('Teaching book')).not.toBeInTheDocument();
  await act(async () => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
  expect(screen.getByText('Teaching book')).toBeInTheDocument();
});

it('keeps an in-memory draft on storage failure and retries saving it', async () => {
  const user = userEvent.setup();
  const save = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
  setup();
  await user.click(screen.getByRole('button', { name: 'Start' }));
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
  await user.click(screen.getByRole('button', { name: 'Start' }));
  expect(service.speak).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Play audio' })).toBeDisabled();
  expect(onEnableSpeech).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Enable speech' }));
  expect(onEnableSpeech).toHaveBeenCalledOnce();
});

it('preserves the draft and attempts when replay fails, then allows replay and checking', async () => {
  const user = userEvent.setup();
  setup();
  await user.click(screen.getByRole('button', { name: 'Start' }));
  await user.type(screen.getByRole('textbox', { name: 'Your answer' }), 'book');
  service.speak.mockImplementationOnce(() => { throw new Error('audio unavailable'); });
  await user.click(screen.getByRole('button', { name: 'Play audio' }));
  expect(screen.getByText('Audio could not play. Try Play audio again. Your answer is still here.')).toBeInTheDocument();
  expect(screen.getByRole('textbox', { name: 'Your answer' })).toHaveValue('book');
  await user.click(screen.getByRole('button', { name: 'Play slowly' }));
  expect(service.speak).toHaveBeenLastCalledWith('book', 'slow', 'en-US');
  await user.click(screen.getByRole('button', { name: 'Check answer' }));
  await user.click(screen.getByRole('button', { name: 'Next' }));
  for (let index = 0; index < 3; index++) await user.click(screen.getByRole('button', { name: 'Skip' }));
  expect(screen.getByText('1 correct on the first try')).toBeInTheDocument();
});

it('does not start an empty collection', () => {
  setup({ empty: true });
  expect(screen.getByRole('button', { name: 'Start' })).toBeDisabled();
  expect(screen.getByText('No eligible items here. Return to choose another collection.')).toBeInTheDocument();
  expect(service.speak).not.toHaveBeenCalled();
});

it('focuses the setup heading on entry and the answer field on Start', async () => {
  const user = userEvent.setup();
  setup();
  expect(screen.getByRole('heading', { name: 'Dictation' })).toHaveFocus();
  await user.click(screen.getByRole('button', { name: 'Start' }));
  expect(screen.getByRole('textbox', { name: 'Your answer' })).toHaveFocus();
});
