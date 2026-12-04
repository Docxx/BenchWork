import { createElement } from 'react';
import { Bug, Dna, FlaskConical } from 'lucide-react';
import { defineModule } from '@core/api';
import { FlyToday } from './CrossesTab';
import { ExperimentWidget } from './ExperimentWidget';
import { checkOpen, experimentTool, experimentType, fillOpen } from './experimentWork';
import { registerFlyTools } from './assistant';
import { GeneData } from './genes';
import { GenesWidget } from './GenesWidget';
import { FlyRoomView } from './FlyRoomView';
import { steps } from './schedule';
import { FlyStore } from './store';
import './flyroom.css';

/**
 * Fly room, a personal module: fly stocks, a cross planner that works out
 * the progeny with their ratios and markers, and crosses tracked from
 * set-up to collecting. Stocks and crosses are small records in the vault.
 */

const VIEW = 'flyroom.view';

export default defineModule({
  activate(ctx) {
    const store = new FlyStore(ctx);
    void store.load();
    ctx.vault.watch((change) => {
      void store.refresh(change.paths);
    });

    // What Morgan can look up here, while it is on: stocks, flips, crosses and plans.
    // Fly genes and human orthologs, fetched only when first needed.
    const genes = new GeneData(ctx);
    registerFlyTools(ctx, store, genes);
    ctx.views.registerWidget({
      id: 'flyroom.genes',
      title: 'Genes',
      icon: createElement(Dna, { size: 17, strokeWidth: 1.75, 'aria-hidden': true }),
      starts: { side: true },
      render: (page) => createElement(GenesWidget, { ctx, data: genes, page }),
    });

    ctx.views.registerPageView({
      id: VIEW,
      title: 'Fly room',
      render: (param) => createElement(FlyRoomView, { key: param ?? '', ctx, store, start: param }),
      tool: {
        icon: createElement(Bug, { size: 18, strokeWidth: 1.75, 'aria-hidden': true }),
        hint: 'Fly stocks, cross planner and crosses',
      },
    });

    // A stock's QR label, `benchwork://s/<code>`, opens it here.
    ctx.views.registerLinkHandler({
      id: 'flyroom.stock-links',
      kind: 's',
      open: (code) => void ctx.app.openView(VIEW, `stock:${code}`),
    });

    // A cross's QR label, `benchwork://c/<code>`, opens it here too.
    ctx.views.registerLinkHandler({
      id: 'flyroom.cross-links',
      kind: 'c',
      open: (code) => void ctx.app.openView(VIEW, `cross:${code}`),
    });

    ctx.views.registerWidget({
      id: 'flyroom.today',
      starts: { home: true },
      title: 'Fly room today',
      icon: createElement(Bug, { size: 17, strokeWidth: 1.75, 'aria-hidden': true }),
      render: () =>
        createElement(FlyToday, {
          store,
          onOpen: () => void ctx.app.openView(VIEW, 'crosses'),
        }),
    });

    // Each cross's steps on the calendar.
    ctx.views.registerCalendarSource({
      id: 'flyroom.crosses',
      title: 'Crosses',
      marks: (from, to) => {
        const { crosses, settings } = store.snapshot();
        return Promise.resolve(
          crosses
            .filter((c) => c.status !== 'Done' && c.status !== 'Failed')
            .flatMap((c) =>
              steps(c.setUp, c.temperature, settings.timings)
                .filter((s) => s.id !== 'collect' && !c.done.includes(s.id))
                .filter((s) => s.date >= from && s.date <= to)
                .map((s) => ({ date: s.date, title: `${c.name}: ${s.title}`, path: c.path })),
            ),
        );
      },
    });

    // Experiment notes: the keys in Properties, the check beside the page,
    // and what Morgan can look up. Notes stay hand-written Markdown; nothing
    // here writes to one unless asked.
    ctx.pageTypes.register(experimentType());
    ctx.assistant.register(experimentTool(ctx));
    ctx.views.registerWidget({
      id: 'flyroom.experiment',
      title: 'Experiment check',
      icon: createElement(FlaskConical, { size: 17, strokeWidth: 1.75, 'aria-hidden': true }),
      starts: { side: true },
      render: (page) => createElement(ExperimentWidget, { ctx, store, page }),
    });
    ctx.commands.register({
      id: 'flyroom.checkExperiment',
      title: 'Check this experiment note',
      run: async () => {
        for (const line of await checkOpen(ctx, store.snapshot())) ctx.app.notify(line);
      },
    });
    ctx.commands.register({
      id: 'flyroom.fillExperiment',
      title: 'Fill in this experiment note',
      run: async () => {
        const filled = await fillOpen(ctx, store.snapshot());
        ctx.app.notify(
          filled === 0
            ? 'Nothing in this note to fill in.'
            : `Filled in ${String(filled)} ${filled === 1 ? 'key' : 'keys'} from the note.`,
        );
      },
    });
  },
});
