import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Exercise } from '../domain/types';
import { ExerciseRenderer } from './ExerciseRenderer';

afterEach(() => cleanup());

const exercises: Exercise[] = [
  {
    id: 'choice-1',
    type: 'choice',
    prompt: 'What does "name" mean?',
    options: ['a place', 'the word for a person or thing', 'a number'],
    correctOption: 'the word for a person or thing',
  },
  {
    id: 'order-1',
    type: 'sentence_order',
    tokens: ['China', 'from', 'I', 'am'],
    correctOrder: ['I', 'am', 'from', 'China'],
    finalSentence: 'I am from China',
  },
];

describe('ExerciseRenderer interactions', () => {
  it('supports 1-4 keyboard selection on choice drills and single-token undo without premature Try again on sentence order', async () => {
    const user = userEvent.setup();
    const onAnswer = vi.fn();
    render(<ExerciseRenderer exercises={exercises} onAnswer={onAnswer} />);

    // Number key 2 selects the second choice option
    await user.keyboard('2');
    expect(screen.getByRole('status')).toHaveTextContent('Correct');

    // Selecting partial tokens does not prematurely flash "Try again"
    await user.click(screen.getByRole('button', { name: 'I' }));
    await user.click(screen.getByRole('button', { name: 'China' }));
    expect(screen.getByText(/2 \/ 4 words placed/)).toBeInTheDocument();
    expect(screen.queryByText('Try again')).not.toBeInTheDocument();

    // Tapping a placed word chip removes only that single word
    await user.click(screen.getByRole('button', { name: 'Remove word China' }));
    expect(screen.getByText(/1 \/ 4 words placed/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'China' })).not.toBeDisabled();

    // Completing the sentence shows Correct
    await user.click(screen.getByRole('button', { name: 'am' }));
    await user.click(screen.getByRole('button', { name: 'from' }));
    await user.click(screen.getByRole('button', { name: 'China' }));
    expect(screen.getAllByRole('status').map((node) => node.textContent)).toEqual(['Correct', 'Correct']);
  });
});
