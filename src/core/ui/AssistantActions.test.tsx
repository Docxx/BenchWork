import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryAdapter } from '../platform/memory';
import { createContributions } from '../modules/contributions';
import { createModuleContext } from '../modules/context';
import { manifest, quietLogger } from '../modules/testModules';
import { AssistantActions } from './AssistantActions';

function setup() {
  const platform = new MemoryAdapter({ folders: { 'C:/Vault': { '.benchwork': null } } });
  const deps = {
    platform,
    device: 'desktop' as const,
    contributions: createContributions(),
    logger: quietLogger,
  };
  const asker = createModuleContext(manifest('notes'), deps);
  const answerer = createModuleContext(manifest('ai'), deps);
  for (const label of ['Summarise', 'Find related', 'Make a list']) {
    asker.ctx.assistant.action({
      id: `notes.${label.replace(/ /g, '')}`,
      label,
      where: 'page',
      ask: (target) => ({ question: `${label}: ${target.path}` }),
    });
  }
  return { asker, answerer };
}

it('shows nothing until a module answers, then the first option and a menu for the rest', async () => {
  const { asker, answerer } = setup();
  const run = vi.fn(() => Promise.resolve());
  const { container } = render(
    <AssistantActions ctx={asker.ctx} where="page" target={{ path: 'Lab/Plan.md' }} />,
  );
  expect(container.textContent).toBe('');

  act(() => {
    answerer.ctx.assistant.handle({ id: 'ai.actions', name: 'Morgan', run });
  });
  fireEvent.click(screen.getByRole('button', { name: 'Summarise' }), { shiftKey: true });
  await waitFor(() => {
    expect(run).toHaveBeenCalledWith({
      question: 'Summarise: Lab/Plan.md',
      label: 'Summarise',
      edit: true,
    });
  });

  fireEvent.click(screen.getByRole('button', { name: 'More from Morgan' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Make a list' }));
  await waitFor(() => {
    expect(run).toHaveBeenLastCalledWith({
      question: 'Make a list: Lab/Plan.md',
      label: 'Make a list',
      edit: false,
    });
  });

  // Switching the answering module off takes the options away again.
  act(() => {
    answerer.dispose();
  });
  expect(container.textContent).toBe('');
});
