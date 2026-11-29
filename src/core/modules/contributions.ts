import { createStore, type StoreApi } from 'zustand/vanilla';
import type {
  AssistantActionSpec,
  AssistantTarget,
  AssistantHandlerSpec,
  AssistantToolSpec,
  CitationProviderSpec,
  CommandSpec,
  FileHandlerSpec,
  InkRecogniserSpec,
  InkToolSpec,
  StrokeFilterSpec,
  WidgetSpec,
  CalendarSourceSpec,
  ScheduleSourceSpec,
  PageTypeSpec,
  PageViewSpec,
  LinkHandlerSpec,
  SettingsPanelSpec,
  SidebarPanelSpec,
  TimerProviderSpec,
  ReadingAction,
} from '../api';

export interface LinkHandler extends LinkHandlerSpec {
  moduleId: string;
}

export interface SidebarPanel extends SidebarPanelSpec {
  moduleId: string;
}

export interface PageType extends PageTypeSpec {
  moduleId: string;
}

export interface Command extends CommandSpec {
  moduleId: string;
}

export interface FileHandler extends FileHandlerSpec {
  moduleId: string;
}

export interface SettingsPanel extends SettingsPanelSpec {
  moduleId: string;
}

export interface CitationProvider extends CitationProviderSpec {
  moduleId: string;
}

export interface PageView extends PageViewSpec {
  moduleId: string;
}

export interface Widget extends WidgetSpec {
  moduleId: string;
}

export interface CalendarSource extends CalendarSourceSpec {
  moduleId: string;
}

export interface ScheduleSource extends ScheduleSourceSpec {
  moduleId: string;
}

export interface StrokeFilter extends StrokeFilterSpec {
  moduleId: string;
}

export interface InkToolContribution extends InkToolSpec {
  moduleId: string;
}

export interface InkRecogniser extends InkRecogniserSpec {
  moduleId: string;
}

export interface ContributionsState {
  readingActions: (ReadingAction & { moduleId: string })[];
  timerProviders: (TimerProviderSpec & { moduleId: string })[];
  /** Sidebar panels from modules that are on, in the order they registered. */
  panels: SidebarPanel[];
  pageTypes: PageType[];
  commands: Command[];
  fileHandlers: FileHandler[];
  settingsPanels: SettingsPanel[];
  pageViews: PageView[];
  widgets: Widget[];
  calendarSources: CalendarSource[];
  scheduleSources: ScheduleSource[];
  linkHandlers: LinkHandler[];
  strokeFilters: StrokeFilter[];
  inkTools: InkToolContribution[];
  inkRecognisers: InkRecogniser[];
  /** At most one: the first module to register wins. */
  citationProviders: CitationProvider[];
  /** Tools modules offer the assistant. */
  assistantTools: (AssistantToolSpec & { moduleId: string })[];
  /** Visible options that ask the assistant, shown while an answering module is on. */
  assistantActions: (AssistantActionSpec & { moduleId: string })[];
  /** At most one: the module that answers actions' questions. */
  assistantHandlers: (AssistantHandlerSpec & { moduleId: string })[];
  /** Goes up when a module asks for citations to be redrawn. */
  citationVersion: number;
}

/** Everything modules have added to the UI. The UI reads it; modules add via their context. */
export type Contributions = StoreApi<ContributionsState>;

export function createContributions(): Contributions {
  return createStore<ContributionsState>()(() => ({
    readingActions: [],
    timerProviders: [],
    panels: [],
    pageTypes: [],
    commands: [],
    fileHandlers: [],
    settingsPanels: [],
    pageViews: [],
    widgets: [],
    calendarSources: [],
    scheduleSources: [],
    linkHandlers: [],
    strokeFilters: [],
    inkTools: [],
    inkRecognisers: [],
    citationProviders: [],
    assistantTools: [],
    assistantActions: [],
    assistantHandlers: [],
    citationVersion: 0,
  }));
}

/** Whether the answering module may see `path`; a check that fails counts as no. */
export function handlerReads(handler: AssistantHandlerSpec, path: string): boolean {
  try {
    return handler.readable?.(path) ?? true;
  } catch {
    return false;
  }
}

/** The assistant actions for a place and target that can run now: none while no module answers. */
export function assistantActionsFor(
  state: Pick<ContributionsState, 'assistantActions' | 'assistantHandlers'>,
  where: string,
  target: AssistantTarget,
): ContributionsState['assistantActions'] {
  const handler = state.assistantHandlers[0];
  if (!handler) return [];
  // Nothing is offered on a file the assistant may not see.
  if (!handlerReads(handler, target.path)) return [];
  return state.assistantActions.filter((a) => {
    if (a.where !== where) return false;
    try {
      return a.shows?.(target) ?? true;
    } catch {
      return false;
    }
  });
}

/** Builds an action's question and hands it to the module that answers. */
export async function runAssistantAction(
  state: Pick<ContributionsState, 'assistantActions' | 'assistantHandlers'>,
  id: string,
  target: AssistantTarget,
  edit: boolean,
): Promise<void> {
  const handler = state.assistantHandlers[0];
  const action = state.assistantActions.find((a) => a.id === id);
  if (!handler) throw new Error('Switch on the AI module to use this.');
  if (!action) throw new Error('That action is no longer available.');
  if (!handlerReads(handler, target.path)) {
    throw new Error(`${handler.name} cannot read files in private folders.`);
  }
  const request = await action.ask(target);
  if (request === null) return;
  await handler.run({ ...request, label: action.label, edit: edit || action.typeFirst === true });
}

/** The handler for a file, by its ending; the longest matching ending wins. */
export function handlerFor(handlers: readonly FileHandler[], path: string): FileHandler | null {
  const name = path.toLowerCase();
  let best: { handler: FileHandler; length: number } | null = null;
  for (const handler of handlers) {
    for (const ext of handler.extensions) {
      if (
        name.endsWith(ext) &&
        (best === null ||
          ext.length > best.length ||
          (ext.length === best.length && !!best.handler.fallback && !handler.fallback))
      ) {
        best = { handler, length: ext.length };
      }
    }
  }
  return best?.handler ?? null;
}
