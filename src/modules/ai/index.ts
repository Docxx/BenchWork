import { createElement } from 'react';
import { Sparkles } from 'lucide-react';
import { defineModule } from '@core/api';
import { AskPanel } from './AskPanel';
import { sdkSender } from './client';
import { Conversation } from './conversation';
import { SettingsPanel } from './SettingsPanel';
import { SettingsStore } from './settings';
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
      title: 'Assistant',
      icon: createElement(Sparkles, { size: 17, 'aria-hidden': true }),
      starts: { side: true },
      render: (page) => createElement(AskPanel, { ctx, conversation, page }),
    });
    ctx.views.registerSettingsPanel({
      id: 'ai.settings',
      render: () => createElement(SettingsPanel, { ctx, store }),
    });
  },
});
