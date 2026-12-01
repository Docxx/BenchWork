import { useEffect, useState } from 'react';
import type { ModuleContext } from '@core/api';
import { MODELS, type AiSettings, type ModelId, type SettingsStore } from './settings';

export function SettingsPanel({ ctx, store }: { ctx: ModuleContext; store: SettingsStore }) {
  const [settings, setSettings] = useState<AiSettings | null>(null);
  const [hasKey, setHasKey] = useState(false);
  const [key, setKey] = useState('');
  const [folders, setFolders] = useState<string[]>([]);
  const [spent, setSpent] = useState(0);

  useEffect(() => {
    let live = true;
    void Promise.all([store.load(), store.key(), store.spent(), ctx.vault.listDir('')]).then(
      ([loaded, saved, total, entries]) => {
        if (!live) return;
        setSettings(loaded);
        setHasKey(saved !== null);
        setSpent(total);
        setFolders(entries.filter((e) => e.isDir && !e.name.startsWith('.')).map((e) => e.path));
      },
    );
    return () => {
      live = false;
    };
  }, [ctx, store]);

  if (settings === null) return <p className="hint">Loading…</p>;

  const change = (next: AiSettings) => {
    setSettings(next);
    void store.save(next);
  };
  const shown = [...new Set([...folders, ...settings.privateFolders])].sort((a, b) =>
    a.localeCompare(b),
  );

  return (
    <div className="ai-settings">
      <p>
        Morgan answers from your vault using Claude, a cloud model from Anthropic. When you ask
        something, your question and the notes it reads to answer are sent to Anthropic. You need
        your own API key from the Anthropic Console.
      </p>

      <h4>API key</h4>
      {hasKey ? (
        <p>
          A key is saved on this device.{' '}
          <button
            type="button"
            className="quiet"
            onClick={() => {
              void store.setKey(null).then(() => {
                setHasKey(false);
              });
            }}
          >
            Remove key
          </button>
        </p>
      ) : (
        <form
          className="ai-key"
          onSubmit={(e) => {
            e.preventDefault();
            const typed = key.trim();
            if (typed === '') return;
            void store.setKey(typed).then(() => {
              setKey('');
              setHasKey(true);
            });
          }}
        >
          <input
            type="password"
            aria-label="Anthropic API key"
            placeholder="sk-ant-…"
            autoComplete="off"
            spellCheck={false}
            value={key}
            onChange={(e) => {
              setKey(e.target.value);
            }}
          />
          <button type="submit" disabled={key.trim() === ''}>
            Save key
          </button>
        </form>
      )}
      <p className="hint">Kept encrypted on this device only. Each device needs the key once.</p>

      <h4>Model</h4>
      <div className="ai-models" role="radiogroup" aria-label="Model">
        {(Object.keys(MODELS) as ModelId[]).map((id) => (
          <label key={id}>
            <input
              type="radio"
              name="ai-model"
              checked={settings.model === id}
              onChange={() => {
                change({ ...settings, model: id });
              }}
            />
            {MODELS[id].label}
          </label>
        ))}
      </div>

      <h4>Monthly limit</h4>
      <label className="ai-limit">
        Stop asking once this month's spend reaches $
        <input
          type="number"
          min={0}
          step={1}
          aria-label="Monthly limit in US dollars"
          value={settings.monthlyLimit}
          onChange={(e) => {
            const value = Number(e.target.value);
            if (Number.isFinite(value) && value >= 0) change({ ...settings, monthlyLimit: value });
          }}
        />
      </label>
      <p className="hint">
        About ${spent.toFixed(2)} spent this month, estimated from what Anthropic reports. 0 means
        no limit.
      </p>

      <h4>Changes</h4>
      <label className="choice">
        <input
          type="checkbox"
          checked={settings.makeChanges}
          onChange={(e) => {
            change({ ...settings, makeChanges: e.target.checked });
          }}
        />
        Make changes when I ask
      </label>
      <p className="hint">
        Morgan edits, creates, renames and moves pages when you ask it to, and shows each change
        with Undo. It only recycles a page after you confirm, and never changes private folders.
      </p>

      <h4>Private folders</h4>
      <p className="hint">Morgan never searches or reads these folders.</p>
      <div className="ai-folders">
        {shown.map((folder) => (
          <label key={folder}>
            <input
              type="checkbox"
              checked={settings.privateFolders.includes(folder)}
              onChange={(e) => {
                const rest = settings.privateFolders.filter((f) => f !== folder);
                change({
                  ...settings,
                  privateFolders: e.target.checked ? [...rest, folder] : rest,
                });
              }}
            />
            {folder}
          </label>
        ))}
      </div>
    </div>
  );
}
