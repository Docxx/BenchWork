import { createElement } from 'react';
import { Gamepad2, Layers } from 'lucide-react';
import { defineModule } from '@core/api';
import { flashcardsAction } from './assistant';
import { DueCards, VIEW } from './DueCards';
import { StudySession } from './session';
import { StudyView } from './StudyView';
let session: StudySession | null = null;
export default defineModule({
  activate(ctx) {
    const current = new StudySession(ctx);
    session = current;
    ctx.views.registerPageView({
      id: VIEW,
      title: 'Study Arcade',
      tool: {
        icon: createElement(Gamepad2, { size: 18 }),
        hint: 'Personal quizzes and flashcards',
      },
      render: () => createElement(StudyView, { ctx, session: current }),
    });
    ctx.views.registerWidget({
      id: 'study-arcade.due',
      title: 'Cards due today',
      icon: createElement(Layers, { size: 17, strokeWidth: 1.75, 'aria-hidden': true }),
      starts: { home: true },
      render: () => createElement(DueCards, { ctx, session: current }),
    });
    // Shown only while Morgan is on.
    ctx.assistant.action(flashcardsAction(ctx, current, 'page'));
    ctx.assistant.action(flashcardsAction(ctx, current, 'pdf'));
  },
  async deactivate() {
    await session?.close();
    session = null;
  },
});
