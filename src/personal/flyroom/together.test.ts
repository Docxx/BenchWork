// @vitest-environment jsdom
import type { ModuleDefinition } from '@core/api';
import { createModuleContext, type AppBridge } from '@core/modules/context';
import { createContributions } from '@core/modules/contributions';
import { manifest } from '@core/modules/testModules';
import { MemoryAdapter } from '@core/platform/memory';
import research from '../../modules/research/index';
import flyroom from './index';

async function start(order: [string, ModuleDefinition][]) {
  const platform = new MemoryAdapter({ folders: { 'C:/Vault': {} } });
  await platform.setVaultRoot('C:/Vault');
  const contributions = createContributions();
  const handles = [];
  for (const [id, definition] of order) {
    const handle = createModuleContext(manifest(id), {
      platform,
      device: 'desktop',
      contributions,
      app: () => ({ items: () => Promise.resolve([]) }) as unknown as AppBridge,
      logger: { info: () => undefined, warn: () => undefined, error: () => undefined },
    });
    await definition.activate(handle.ctx);
    handles.push(handle);
  }
  const types = contributions.getState().pageTypes.map((t) => t.type);
  for (const h of handles) h.dispose();
  return types;
}

describe('Fly room beside Research', () => {
  it('starts with Research on, whichever starts first', async () => {
    for (const order of [
      [
        ['research', research],
        ['flyroom', flyroom],
      ],
      [
        ['flyroom', flyroom],
        ['research', research],
      ],
    ] as [string, ModuleDefinition][][]) {
      const types = await start(order);
      expect(types).toContain('experiment');
      expect(types).toContain('fly-experiment');
    }
  });
});
