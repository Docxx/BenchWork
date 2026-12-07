import { useMemo, useState } from 'react';
import type { ModuleContext } from '@core/api';
import { CheckTab } from './CheckTab';
import { LinesTab } from './LinesTab';
import { CrossesTab } from './CrossesTab';
import { emptyPlan, PlannerTab, type Plan } from './PlannerTab';
import { SchemeTab } from './SchemeTab';
import { StocksTab } from './StocksTab';
import { LookContext, type Look } from './look';
import { useFly, type FlyStore } from './store';

const TABS = [
  { id: 'stocks', label: 'Stocks' },
  { id: 'planner', label: 'Cross planner' },
  { id: 'crosses', label: 'Crosses' },
  { id: 'scheme', label: 'Design a scheme' },
  { id: 'lines', label: 'Transgenic lines' },
  { id: 'check', label: 'Check records' },
] as const;
type Tab = (typeof TABS)[number]['id'];

/** Fly room: stocks, the cross planner, and crosses being tracked. */
export function FlyRoomView({
  ctx,
  store,
  start,
}: {
  ctx: ModuleContext;
  store: FlyStore;
  /** A tab to open at, such as `crosses` from the Home card, or `stock:<code>` or `cross:<code>` from a label. */
  start?: string | null;
}) {
  // A cross's label opens it on the Crosses tab: `cross:<code>`.
  const crossCode = start?.startsWith('cross:') ? start.slice('cross:'.length).toUpperCase() : null;
  const [tab, setTab] = useState<Tab>(
    crossCode ? 'crosses' : (TABS.find((t) => t.id === start)?.id ?? 'stocks'),
  );
  const labelCode = start?.startsWith('stock:') ? start.slice('stock:'.length) : null;
  const [plan, setPlan] = useState<Plan>(emptyPlan);
  const [openCross, setOpenCross] = useState<string | null>(null);
  const { settings, crosses } = useFly(store);
  const scannedCross = crossCode ? (crosses.find((c) => c.code === crossCode)?.path ?? null) : null;
  const look = settings.look;
  const setLook = (changes: Partial<Look>) =>
    void store.saveSettings({ ...settings, look: { ...look, ...changes } });
  const lookContext = useMemo(
    () => ({ look, markers: settings.markers }),
    [look, settings.markers],
  );

  return (
    <LookContext.Provider value={lookContext}>
      <div className="fly-view">
        <div className="fly-head">
          <div className="ribbon-tabs fly-tabs" role="tablist" aria-label="Fly room">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={t.id === tab}
                onClick={() => {
                  setTab(t.id);
                }}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div className="fly-look" role="group" aria-label="How genotypes look">
            <select
              aria-label="Genotypes"
              value={look.genotypes}
              onChange={(e) => {
                setLook({ genotypes: e.target.value === 'line' ? 'line' : 'fractions' });
              }}
            >
              <option value="fractions">Copies one over the other</option>
              <option value="line">One line</option>
            </select>
            <label className="choice">
              <input
                type="checkbox"
                checked={look.colour}
                onChange={(e) => {
                  setLook({ colour: e.target.checked });
                }}
              />
              Colour by chromosome
            </label>
          </div>
        </div>
        {tab === 'lines' && <LinesTab ctx={ctx} store={store} />}
        {tab === 'scheme' && <SchemeTab store={store} />}
        {tab === 'check' && <CheckTab ctx={ctx} store={store} />}
        {tab === 'stocks' && (
          <StocksTab
            ctx={ctx}
            store={store}
            labelCode={labelCode}
            onPlan={(stock, as) => {
              const parent = { stock: stock.name, genotype: stock.genotype };
              setPlan(as === 'mother' ? { ...plan, mother: parent } : { ...plan, father: parent });
              setTab('planner');
            }}
          />
        )}
        {tab === 'planner' && (
          <PlannerTab
            store={store}
            plan={plan}
            onPlan={setPlan}
            onTracked={(path) => {
              setOpenCross(path);
              setTab('crosses');
            }}
          />
        )}
        {tab === 'crosses' && (
          <CrossesTab
            ctx={ctx}
            store={store}
            open={openCross ?? scannedCross}
            onOpen={setOpenCross}
            onCrossOn={(next) => {
              setPlan(next);
              setTab('planner');
            }}
          />
        )}
      </div>
    </LookContext.Provider>
  );
}
