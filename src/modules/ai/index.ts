import { createElement } from 'react';
import { GraduationCap, Sparkles } from 'lucide-react';
import { defineModule } from '@core/api';
import { AskPanel } from './AskPanel';
import { sdkSender } from './client';
import { Conversation } from './conversation';
import { draftAction, summariseAction } from './pageActions';
import { SettingsPanel } from './SettingsPanel';
import { SettingsStore } from './settings';
import { readable } from './tools';
import { Viva } from './viva';
import { VivaView } from './VivaView';
import { weekRequest } from './week';
import './ai.css';

export default defineModule({
  activate(ctx) {
    const store = new SettingsStore(ctx);
    // One conversation for the panel, kept while the panel is moved or hidden.
    const conversation = new Conversation(ctx, store, sdkSender(ctx));
    ctx.onDispose(() => {
      conversation.stop();
    });
    ctx.views.registerWidget({
      id: 'ai.ask',
      title: 'Morgan',
      icon: createElement(Sparkles, { size: 17, 'aria-hidden': true }),
      starts: { side: true },
      render: (page) => createElement(AskPanel, { ctx, conversation, page }),
    });
    // Options in other modules, such as "Make a lab note", ask through here.
    // Morgan answers options only once its settings are read, so private
    // folders are known before any option shows; options appear then.
    let alive = true;
    ctx.onDispose(() => {
      alive = false;
    });
    void store
      .load()
      .catch(() => null)
      .then(() => {
        if (!alive) return;
        ctx.assistant.handle({
          id: 'ai.actions',
          name: 'Morgan',
          readable: (path) => store.current !== null && readable(path, store.current),
          run: async (request) => {
            conversation.start(request);
            await ctx.views.showWidget('ai.ask');
          },
        });
      });
    // Options on every page, while Morgan is on.
    ctx.assistant.action(summariseAction(ctx));
    ctx.assistant.action(draftAction(ctx));
    // Only when asked: never sent or scheduled by itself.
    ctx.commands.register({
      id: 'ai.week',
      title: 'Summarise my week with Morgan',
      run: async () => {
        conversation.start(weekRequest());
        await ctx.views.showWidget('ai.ask');
      },
    });
    // Viva practice: one at a time, kept while the view is moved or hidden.
    const viva = new Viva(ctx, store, sdkSender(ctx));
    ctx.onDispose(() => {
      viva.stop();
    });
    ctx.views.registerPageView({
      id: 'ai.viva',
      title: 'Viva practice',
      render: () => createElement(VivaView, { ctx, viva, settings: store }),
      tool: {
        icon: createElement(GraduationCap, { size: 18, strokeWidth: 1.75, 'aria-hidden': true }),
        hint: 'Examiner questions from your chapters, with feedback',
      },
    });
    ctx.views.registerSettingsPanel({
      id: 'ai.settings',
      render: () => createElement(SettingsPanel, { ctx, store }),
    });
  },
});
