import { ChevronDown, Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { AssistantActionSpec, AssistantTarget, ModuleContext } from '../api';
import { Menu } from './Menu';

/**
 * The assistant's options for one place: nothing while there are none, one
 * button for one option, and the first as a button with the rest in a
 * small menu beside it. Holding Shift while choosing lets the person change
 * the question before it goes.
 */
export function AssistantOptions({
  actions,
  name,
  onRun,
  className,
}: {
  actions: readonly Pick<AssistantActionSpec, 'id' | 'label'>[];
  /** The assistant's name, or null while none is on. */
  name: string | null;
  onRun: (id: string, edit: boolean) => void;
  className?: string | undefined;
}) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [first, ...rest] = actions;
  if (!first || name === null) return null;
  return (
    <span className={`assistant-actions ${className ?? ''}`.trim()}>
      <button
        type="button"
        className="assistant-action"
        title={`${first.label} (hold Shift to change the question first)`}
        onClick={(e) => {
          onRun(first.id, e.shiftKey);
        }}
      >
        <Sparkles size={14} strokeWidth={1.75} aria-hidden />
        {first.label}
      </button>
      {rest.length > 0 && (
        <button
          type="button"
          className="assistant-action assistant-more"
          aria-label={`More from ${name}`}
          aria-haspopup="menu"
          onClick={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            setMenu({ x: box.left, y: box.bottom + 4 });
          }}
        >
          <ChevronDown size={14} strokeWidth={1.75} aria-hidden />
        </button>
      )}
      {menu && (
        <Menu
          label={name}
          x={menu.x}
          y={menu.y}
          items={rest.map((a) => ({
            label: a.label,
            group: name,
            onSelect: () => {
              onRun(a.id, false);
            },
          }))}
          onClose={() => {
            setMenu(null);
          }}
        />
      )}
    </span>
  );
}

/** The assistant's options for a place a module draws, such as a drawing or a reference. */
export function AssistantActions({
  ctx,
  where,
  target,
  className,
}: {
  ctx: ModuleContext;
  where: string;
  target: AssistantTarget;
  className?: string;
}) {
  // Redraws when actions, or the module that answers them, come or go.
  const [, setVersion] = useState(0);
  useEffect(() => {
    const handle = ctx.assistant.subscribe(() => {
      setVersion((v) => v + 1);
    });
    return () => {
      handle.dispose();
    };
  }, [ctx]);
  return (
    <AssistantOptions
      actions={ctx.assistant.actions(where, target)}
      name={ctx.assistant.name()}
      className={className}
      onRun={(id, edit) => {
        ctx.assistant.run(id, target, { edit }).catch((err: unknown) => {
          ctx.app.notify(err instanceof Error ? err.message : String(err));
        });
      }}
    />
  );
}
