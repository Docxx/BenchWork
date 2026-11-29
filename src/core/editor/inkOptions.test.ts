import { inkEmbedView, type InkAccess } from './inkEmbed';

describe("a drawing's options from modules", () => {
  it('show at once, and again when modules come or go, without the pointer moving', () => {
    let actions: { id: string; label: string }[] = [];
    const listening: { changed: (() => void) | null } = { changed: null };
    const access = {
      // Never loads, so no drawing surface is made.
      load: () => new Promise(() => undefined),
      save: () => Promise.resolve(),
      hooks: {},
      actions: () => actions,
      onActionsChange: (listener: () => void) => {
        listening.changed = listener;
        return () => {
          listening.changed = null;
        };
      },
    } as unknown as InkAccess;
    const view = inkEmbedView('attachments/Ink 1.ink.json', access, {
      editable: () => true,
      remove: () => undefined,
    });
    const labels = () => [...view.dom.querySelectorAll('.ink-option')].map((b) => b.textContent);
    expect(labels()).toEqual([]);

    actions = [{ id: 'handwriting.labNote', label: 'Make a lab note' }];
    listening.changed?.();
    expect(labels()).toEqual(['Make a lab note']);

    view.destroy();
    expect(listening.changed).toBeNull();
  });
});
