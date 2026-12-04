import { expect, test, type Route } from '@playwright/test';

/** One streamed reply from the Messages API, as server-sent events. */
function sse(blocks: ({ text: string } | { tool: string; id: string; input: object })[]): string {
  const events: [string, object][] = [
    [
      'message_start',
      {
        type: 'message_start',
        message: {
          id: 'msg_e2e',
          type: 'message',
          role: 'assistant',
          model: 'claude-opus-5-5',
          content: [],
          stop_reason: null,
          stop_sequence: null,
          usage: { input_tokens: 1200, output_tokens: 1 },
        },
      },
    ],
  ];
  blocks.forEach((block, index) => {
    if ('text' in block) {
      events.push(
        [
          'content_block_start',
          { type: 'content_block_start', index, content_block: { type: 'text', text: '' } },
        ],
        [
          'content_block_delta',
          { type: 'content_block_delta', index, delta: { type: 'text_delta', text: block.text } },
        ],
      );
    } else {
      events.push(
        [
          'content_block_start',
          {
            type: 'content_block_start',
            index,
            content_block: { type: 'tool_use', id: block.id, name: block.tool, input: {} },
          },
        ],
        [
          'content_block_delta',
          {
            type: 'content_block_delta',
            index,
            delta: { type: 'input_json_delta', partial_json: JSON.stringify(block.input) },
          },
        ],
      );
    }
    events.push(['content_block_stop', { type: 'content_block_stop', index }]);
  });
  const usesTool = blocks.some((b) => 'tool' in b);
  events.push(
    [
      'message_delta',
      {
        type: 'message_delta',
        delta: { stop_reason: usesTool ? 'tool_use' : 'end_turn', stop_sequence: null },
        usage: { output_tokens: 150 },
      },
    ],
    ['message_stop', { type: 'message_stop' }],
  );
  return events.map(([name, data]) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`).join('');
}

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': 'POST, OPTIONS',
};

test('asks the vault a question and opens the note the answer came from', async ({ page }) => {
  const sent: { headers: Record<string, string>; body: { messages: unknown[]; model: string } }[] =
    [];
  const replies = [
    sse([{ tool: 'search', id: 'toolu_1', input: { query: 'Toll readout' } }]),
    sse([{ text: 'You chose **Drs-GFP** as the Toll readout [S1].' }]),
  ];
  await page.route('https://api.anthropic.com/**', async (route: Route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: CORS });
      return;
    }
    sent.push({
      headers: await request.allHeaders(),
      body: request.postDataJSON() as { messages: unknown[]; model: string },
    });
    await route.fulfill({
      status: 200,
      headers: { ...CORS, 'content-type': 'text/event-stream' },
      body: replies[sent.length - 1] ?? sse([{ text: 'No more replies.' }]),
    });
  });

  await page.goto('/');
  await page.evaluate(async () => {
    const memory = window.__benchworkMemory;
    if (!memory) throw new Error('Use the memory platform');
    memory.addFolder('C:/Vault', {
      '.benchwork/config.json': '{"version":1,"modules":{"ai":{"enabled":true}}}',
      'Lab/Toll readout.md':
        '# Toll readout\n\nWe chose Drs-GFP as the Toll readout on 3 November.\n',
      'Lab/Plan.md': '# Plan\n\nNext week: crosses.\n',
    });
    await memory.secureWrite('ai.api-key', JSON.stringify('sk-ant-e2e'));
    memory.queuePick('C:/Vault');
  });
  await page.getByRole('button', { name: 'Open vault', exact: true }).click();
  const tree = page.getByRole('tree', { name: 'Notebooks' });
  await tree.getByRole('treeitem', { name: 'Lab' }).click();
  await tree.getByRole('treeitem', { name: 'Plan' }).click();
  await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveValue('Plan');

  await page.getByRole('tab', { name: 'Morgan' }).click();
  const panel = page.getByRole('region', { name: 'Morgan' });
  await panel
    .getByRole('textbox', { name: 'Question' })
    .fill('What did I pick as the Toll readout?');
  await panel.getByRole('button', { name: 'Ask', exact: true }).click();

  await expect(panel.getByText('Drs-GFP', { exact: true })).toBeVisible();
  expect(sent).toHaveLength(2);
  expect(sent[0]?.headers.authorization).toBe('Bearer sk-ant-e2e');
  expect(sent[0]?.headers['anthropic-beta']).toContain('server-side-fallback');
  expect(sent[0]?.body.model).toBe('claude-opus-5-5');
  expect(JSON.stringify(sent[0]?.body.messages)).toContain('Lab/Plan.md');
  // The search ran in the vault, and its result went back to the model.
  expect(JSON.stringify(sent[1]?.body.messages)).toContain('We chose Drs-GFP');

  await panel.getByRole('button', { name: 'Source: Toll readout' }).first().click();
  await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveValue('Toll readout');

  // The conversation was saved as a page, with the source as a link.
  const saved = () =>
    page.evaluate(() => {
      const files = window.__benchworkMemory?.snapshot() ?? {};
      const path = Object.keys(files).find((p) => p.startsWith('Morgan/'));
      return path === undefined ? '' : (files[path] ?? '');
    });
  await expect.poll(saved).toContain('What did I pick as the Toll readout?');
  expect(await saved()).toMatch(/\[\[(Lab\/)?Toll readout\|S1\]\]/);
});

test('changes a page when asked, shows the change, and undoes it', async ({ page }) => {
  let calls = 0;
  const replies = [
    sse([
      {
        tool: 'edit_page',
        id: 'toolu_1',
        input: {
          path: 'Lab/Tasks.md',
          old_text: '- [ ] Run the PCR',
          new_text: '- [x] Run the PCR',
        },
      },
    ]),
    sse([{ text: 'Ticked off the PCR task.' }]),
  ];
  await page.route('https://api.anthropic.com/**', async (route: Route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: CORS });
      return;
    }
    calls += 1;
    await route.fulfill({
      status: 200,
      headers: { ...CORS, 'content-type': 'text/event-stream' },
      body: replies[calls - 1] ?? sse([{ text: 'No more replies.' }]),
    });
  });
  await page.goto('/');
  await page.evaluate(async () => {
    const memory = window.__benchworkMemory;
    if (!memory) throw new Error('Use the memory platform');
    memory.addFolder('C:/Vault', {
      '.benchwork/config.json': '{"version":1,"modules":{"ai":{"enabled":true}}}',
      'Lab/Tasks.md': '# Tasks\n\n- [ ] Run the PCR\n- [ ] Pour gels\n',
    });
    await memory.secureWrite('ai.api-key', JSON.stringify('sk-ant-e2e'));
    memory.queuePick('C:/Vault');
  });
  await page.getByRole('button', { name: 'Open vault', exact: true }).click();
  const tree = page.getByRole('tree', { name: 'Notebooks' });
  await tree.getByRole('treeitem', { name: 'Lab' }).click();
  await tree.getByRole('treeitem', { name: 'Tasks' }).click();
  await page.getByRole('tab', { name: 'Morgan' }).click();
  const panel = page.getByRole('region', { name: 'Morgan' });
  await panel.getByRole('textbox', { name: 'Question' }).fill('Tick off the PCR task');
  await panel.getByRole('button', { name: 'Ask', exact: true }).click();

  const changes = panel.getByRole('list', { name: 'Changes Morgan made' });
  await expect(changes.getByText('Edited Tasks')).toBeVisible();
  const file = () =>
    page.evaluate(() => window.__benchworkMemory?.snapshot()['Lab/Tasks.md'] ?? '');
  await expect.poll(file).toContain('- [x] Run the PCR');
  await expect(page.locator('.page-editor input[type=checkbox]').first()).toBeChecked();

  await changes.getByRole('button', { name: 'Undo' }).click();
  await expect(changes.getByText('Undone')).toBeVisible();
  await expect.poll(file).toContain('- [ ] Run the PCR');
});

test('turns handwriting into a lab note on that day’s page', async ({ page }) => {
  const sent: { body: { messages: { content: unknown }[]; tools?: { name: string }[] } }[] = [];
  const note = {
    plan: '',
    bench_notes: 'Flipped [[Drs-GFP]] into fresh food.',
    experiments: '- 2 h heat shock at 37 °C',
    tomorrow: '- [ ] Score larvae',
    unclear: ['37 °C?'],
  };
  await page.route('https://api.anthropic.com/**', async (route: Route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: CORS });
      return;
    }
    sent.push({ body: request.postDataJSON() as (typeof sent)[number]['body'] });
    await route.fulfill({
      status: 200,
      headers: { ...CORS, 'content-type': 'text/event-stream' },
      body: sse([
        { text: 'Check the temperature.' },
        { tool: 'give_answer', id: 'toolu_1', input: note },
      ]),
    });
  });

  await page.goto('/');
  await page.evaluate(async () => {
    const memory = window.__benchworkMemory;
    if (!memory) throw new Error('Use the memory platform');
    memory.addFolder('C:/Vault', {
      '.benchwork/config.json':
        '{"version":1,"modules":{"ai":{"enabled":true},"handwriting":{"enabled":true}}}',
      'templates/Daily.md':
        '# {{date:dddd D MMMM YYYY}}\n\n## Plan\n\n## Bench notes\n\n## Experiments\n\n## Tomorrow\n',
      'Lab/Bench.md': '# Bench\n\nNotes from the bench.\n',
    });
    await memory.secureWrite('ai.api-key', JSON.stringify('sk-ant-e2e'));
    memory.queuePick('C:/Vault');
  });
  await page.getByRole('button', { name: 'Open vault', exact: true }).click();
  const tree = page.getByRole('tree', { name: 'Notebooks' });
  await tree.getByRole('treeitem', { name: 'Lab' }).click();
  await tree.getByRole('treeitem', { name: 'Bench' }).click();
  await page.locator('.page-editor p').first().click();
  await page.getByRole('tab', { name: 'Insert' }).click();
  await page
    .getByRole('toolbar', { name: 'Insert' })
    .getByRole('button', { name: 'Drawing' })
    .click();
  const drawing = page.locator('.ink-embed .ink-area');
  const box = await drawing.boundingBox();
  if (!box) throw new Error('No drawing');
  await page.mouse.move(box.x + 40, box.y + 60);
  await page.mouse.down();
  for (let i = 1; i <= 8; i += 1) await page.mouse.move(box.x + 40 + i * 12, box.y + 60 + i * 2);
  await page.mouse.up();
  // The stroke is saved before the drawing is read.
  await expect
    .poll(() =>
      page.evaluate(() =>
        Object.entries(window.__benchworkMemory?.snapshot() ?? {}).some(
          ([p, text]) => p.endsWith('.ink.json') && (text ?? '').includes('"points"'),
        ),
      ),
    )
    .toBe(true);

  // The options are drawn as the pointer comes in, so leave first: it is inside after drawing.
  await page.mouse.move(0, 0);
  await page.locator('.ink-embed').hover();
  await page.getByRole('button', { name: 'Make a lab note' }).click();

  const panel = page.getByRole('region', { name: 'Morgan' });
  const suggestion = panel.getByRole('region', { name: 'Suggestion' });
  await expect(suggestion).toContainText('Flipped');
  await expect(suggestion).toContainText('37 °C?');
  // A picture of the writing went with the question, and the answer came back through the tool.
  const first = sent[0]?.body;
  expect(JSON.stringify(first?.messages[0]?.content)).toContain('"type":"image"');
  expect(first?.tools?.some((t) => t.name === 'give_answer')).toBe(true);

  await suggestion.getByRole('button', { name: 'Add to lab note' }).click();
  await expect(suggestion.getByText(/Done: Add to lab note/)).toBeVisible();
  const daily = await page.evaluate(() => {
    const files = window.__benchworkMemory?.snapshot() ?? {};
    const d = new Date();
    const day = `${String(d.getFullYear())}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return files[`Daily/${day.slice(0, 7)}/${day}.md`] ?? '';
  });
  expect(daily).toMatch(
    /## Bench notes\n\nFlipped \[\[Drs-GFP\]\] into fresh food\.\n\nWritten by hand in \[\[[^\]]*Bench\]\]\.\n\n## Experiments\n\n- 2 h heat shock/,
  );
  expect(daily).toContain('## Tomorrow\n\n- [ ] Score larvae');
  // The drawing itself is unchanged.
  await expect(drawing).toBeVisible();
});

test('adds a paper to a mind map as suggested cards, kept with one click', async ({ page }) => {
  const sent: { messages: { content: unknown }[] }[] = [];
  const answer = {
    summary: 'Drs-GFP reports Toll activity in the fat body.',
    paper_under: 'toll',
    findings: [
      { text: 'Drs-GFP rises after infection.', page: 3, under: 'toll', new_branch: '' },
      { text: 'Imd is not needed.', page: 5, under: '', new_branch: 'Other pathways' },
    ],
    figures: [
      {
        page: 1,
        caption: 'Fig. 1: Blue square',
        finding: 0,
        known: '',
        box: { x: 0.2, y: 0.2, w: 0.6, h: 0.6 },
      },
    ],
  };
  await page.route('https://api.anthropic.com/**', async (route: Route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: CORS });
      return;
    }
    sent.push(request.postDataJSON() as (typeof sent)[number]);
    await route.fulfill({
      status: 200,
      headers: { ...CORS, 'content-type': 'text/event-stream' },
      body: sse([{ tool: 'give_answer', id: 'toolu_1', input: answer }]),
    });
  });

  await page.goto('/');
  await page.evaluate(async () => {
    const memory = window.__benchworkMemory;
    if (!memory) throw new Error('Use the memory platform');
    memory.addFolder('C:/Vault', {
      '.benchwork/config.json':
        '{"version":1,"modules":{"ai":{"enabled":true},"mind-maps":{"enabled":true}}}',
      'Lab/Immunity.canvas.json': JSON.stringify({
        version: 1,
        items: [
          { id: 'toll', kind: 'text', text: 'Toll pathway', x: 0, y: 0, width: 220, height: 100 },
        ],
        links: [],
      }),
      // A one-page PDF with a blue square, for the figure to be cut from.
      'Papers/Drs reporter.pdf': [
        '%PDF-1.4',
        '1 0 obj <</Type /Catalog /Pages 2 0 R>> endobj',
        '2 0 obj <</Type /Pages /Kids [3 0 R] /Count 1>> endobj',
        '3 0 obj <</Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R>> endobj',
        '4 0 obj <</Length 27>> stream',
        '0 0 1 rg 50 50 100 100 re f',
        'endstream endobj',
        'trailer <</Root 1 0 R>>',
        '%%EOF',
      ].join('\n'),
    });
    await memory.secureWrite('ai.api-key', JSON.stringify('sk-ant-e2e'));
    memory.queuePick('C:/Vault');
  });
  await page.getByRole('button', { name: 'Open vault', exact: true }).click();
  const tree = page.getByRole('tree', { name: 'Notebooks' });
  await tree.getByRole('treeitem', { name: 'Lab' }).click();
  await tree.getByRole('treeitem', { name: 'Immunity' }).click();

  await page.getByRole('button', { name: 'Add a paper' }).click();
  const chooser = page.getByRole('dialog', { name: 'Add a paper to this map' });
  await chooser.getByRole('button', { name: /Drs reporter/ }).click();

  const bar = page.getByRole('status').filter({ hasText: 'suggested cards' });
  await expect(bar).toContainText('5 suggested cards from Drs reporter');
  // The paper went as a PDF, with the map's cards to place findings under.
  const first = JSON.stringify(sent[0]?.messages[0]?.content);
  expect(first).toContain('"type":"document"');
  expect(first).toContain('toll: Toll pathway');
  await expect(page.locator('.canvas-card.suggested')).toHaveCount(5);
  // Morgan's panel shows a short line, with the long question folded away.
  const panel = page.getByRole('region', { name: 'Morgan' });
  await expect(panel.getByText('Add "Drs reporter" to the map "Immunity".')).toBeVisible();
  await expect(panel.getByText(/one card per line/)).toBeHidden();
  // The view went to the new cards: once it settles, every one is on screen.
  await expect
    .poll(() =>
      page.evaluate(() => {
        const view = document.querySelector('.canvas-board')?.getBoundingClientRect();
        const cards = [...document.querySelectorAll('.canvas-card.suggested')].map((c) =>
          c.getBoundingClientRect(),
        );
        return (
          view !== undefined &&
          cards.length === 5 &&
          cards.every(
            (c) =>
              c.left >= view.left - 1 &&
              c.right <= view.right + 1 &&
              c.top >= view.top - 1 &&
              c.bottom <= view.bottom + 1,
          )
        );
      }),
    )
    .toBe(true);

  await bar.getByRole('button', { name: 'Keep all' }).click();
  await expect(page.locator('.canvas-card.suggested')).toHaveCount(0);
  await expect
    .poll(async () => {
      const text = await page.evaluate(
        () => window.__benchworkMemory?.snapshot()['Lab/Immunity.canvas.json'] ?? '',
      );
      const doc = JSON.parse(text) as {
        items: { kind: string; path?: string; suggested?: string }[];
        links: { from: string }[];
      };
      const figure = doc.items.find((i) => i.kind === 'image')?.path ?? '';
      const saved = await page.evaluate(
        (p) => p !== '' && p in (window.__benchworkMemory?.snapshot() ?? {}),
        figure,
      );
      return {
        cards: doc.items.length,
        waiting: doc.items.filter((i) => i.suggested !== undefined).length,
        fromToll: doc.links.filter((l) => l.from === 'toll').length,
        figure: figure.startsWith('attachments/Figures/') && figure.endsWith('.png') && saved,
      };
    })
    // The paper and its first finding hang from Toll pathway; the new branch from the paper.
    .toEqual({ cards: 6, waiting: 0, fromToll: 2, figure: true });
});

test('summarises a paper from the PDF reader, showing a short line for the question', async ({
  page,
}) => {
  const sent: { messages: { content: unknown }[] }[] = [];
  await page.route('https://api.anthropic.com/**', async (route: Route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: CORS });
      return;
    }
    sent.push(request.postDataJSON() as (typeof sent)[number]);
    await route.fulfill({
      status: 200,
      headers: { ...CORS, 'content-type': 'text/event-stream' },
      body: sse([{ text: 'It shows **Drs-GFP** reports Toll activity [S1].' }]),
    });
  });

  await page.goto('/');
  await page.evaluate(async () => {
    const memory = window.__benchworkMemory;
    if (!memory) throw new Error('Use the memory platform');
    memory.addFolder('C:/Vault', {
      '.benchwork/config.json':
        '{"version":1,"modules":{"ai":{"enabled":true},"handwriting":{"enabled":true},"references":{"enabled":true}}}',
      'Papers/Toll reporter.pdf': [
        '%PDF-1.4',
        '1 0 obj <</Type /Catalog /Pages 2 0 R>> endobj',
        '2 0 obj <</Type /Pages /Kids [3 0 R] /Count 1>> endobj',
        '3 0 obj <</Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R>> endobj',
        '4 0 obj <</Length 27>> stream',
        '0 0 1 rg 50 50 100 100 re f',
        'endstream endobj',
        'trailer <</Root 1 0 R>>',
        '%%EOF',
      ].join('\n'),
    });
    await memory.secureWrite('ai.api-key', JSON.stringify('sk-ant-e2e'));
    memory.queuePick('C:/Vault');
  });
  await page.getByRole('button', { name: 'Open vault', exact: true }).click();
  const tree = page.getByRole('tree', { name: 'Notebooks' });
  await tree.getByRole('treeitem', { name: 'Papers' }).click();
  await tree.getByRole('treeitem', { name: /Toll reporter/ }).click();

  await page
    .getByRole('toolbar', { name: 'Reading' })
    .getByRole('button', { name: 'Summarise this paper' })
    .click();
  const panel = page.getByRole('region', { name: 'Morgan' });
  await expect(panel.getByText('Summarise "Toll reporter".')).toBeVisible();
  await expect(panel.getByText('Drs-GFP', { exact: true })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Source: Toll reporter' }).first()).toBeVisible();
  expect(JSON.stringify(sent[0]?.messages[0]?.content)).toContain('"type":"document"');
});

test('files claims from a paper on the Evidence Shelf, only those ticked', async ({ page }) => {
  const claims = {
    items: [
      {
        kind: 'claim',
        text: 'Drs-GFP rises after infection.',
        quote: 'Drs-GFP rose five-fold.',
        page: 1,
        subjects: ['Toll'],
      },
      {
        kind: 'method',
        text: 'Flies were infected by pricking.',
        quote: 'We pricked flies.',
        page: 1,
        subjects: [],
      },
    ],
  };
  await page.route('https://api.anthropic.com/**', async (route: Route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: CORS });
      return;
    }
    await route.fulfill({
      status: 200,
      headers: { ...CORS, 'content-type': 'text/event-stream' },
      body: sse([{ tool: 'give_answer', id: 'toolu_1', input: claims }]),
    });
  });

  await page.goto('/');
  await page.evaluate(async () => {
    const memory = window.__benchworkMemory;
    if (!memory) throw new Error('Use the memory platform');
    memory.addFolder('C:/Vault', {
      '.benchwork/config.json':
        '{"version":1,"modules":{"ai":{"enabled":true},"handwriting":{"enabled":true},"references":{"enabled":true}}}',
      'Papers/Toll reporter.pdf': [
        '%PDF-1.4',
        '1 0 obj <</Type /Catalog /Pages 2 0 R>> endobj',
        '2 0 obj <</Type /Pages /Kids [3 0 R] /Count 1>> endobj',
        '3 0 obj <</Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R>> endobj',
        '4 0 obj <</Length 27>> stream',
        '0 0 1 rg 50 50 100 100 re f',
        'endstream endobj',
        'trailer <</Root 1 0 R>>',
        '%%EOF',
      ].join('\n'),
    });
    await memory.secureWrite('ai.api-key', JSON.stringify('sk-ant-e2e'));
    memory.queuePick('C:/Vault');
  });
  await page.getByRole('button', { name: 'Open vault', exact: true }).click();
  const tree = page.getByRole('tree', { name: 'Notebooks' });
  await tree.getByRole('treeitem', { name: 'Papers' }).click();
  await tree.getByRole('treeitem', { name: /Toll reporter/ }).click();

  const reading = page.getByRole('toolbar', { name: 'Reading' });
  await reading.getByRole('button', { name: /More from Morgan/ }).click();
  await page.getByRole('menuitem', { name: 'Find claims and methods' }).click();

  const suggestion = page.getByRole('region', { name: 'Suggestion' });
  await suggestion
    .getByRole('checkbox', { name: /Method, p. 1: Flies were infected by pricking/ })
    .uncheck();
  await suggestion.getByRole('button', { name: 'Send to the Evidence Shelf' }).click();
  await expect(suggestion.getByText(/Done: Send to the Evidence Shelf/)).toBeVisible();

  const notes = await page.evaluate(() =>
    Object.entries(window.__benchworkMemory?.snapshot() ?? {}).filter(([p]) =>
      p.startsWith('Research/Evidence/'),
    ),
  );
  expect(notes.map(([p]) => p)).toEqual(['Research/Evidence/Drs-GFP rises after infection.md']);
  expect(notes[0]?.[1]).toContain('[[Papers/Toll reporter.pdf#page=1]]');
  expect(notes[0]?.[1]).toContain('> Drs-GFP rose five-fold.');
});

test('summarises a page from its top bar, and drafts from what the person types', async ({
  page,
}) => {
  const sent: { messages: { content: unknown }[] }[] = [];
  const replies = [
    sse([
      {
        tool: 'give_answer',
        id: 'toolu_1',
        input: { summary: 'Crosses are planned.\n\n- Monday: set up' },
      },
    ]),
    sse([{ tool: 'give_answer', id: 'toolu_2', input: { draft: 'Flies were reared at 25 °C.' } }]),
  ];
  await page.route('https://api.anthropic.com/**', async (route: Route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: CORS });
      return;
    }
    sent.push(route.request().postDataJSON() as (typeof sent)[number]);
    await route.fulfill({
      status: 200,
      headers: { ...CORS, 'content-type': 'text/event-stream' },
      body: replies[sent.length - 1] ?? sse([{ text: 'No more.' }]),
    });
  });

  await page.goto('/');
  await page.evaluate(async () => {
    const memory = window.__benchworkMemory;
    if (!memory) throw new Error('Use the memory platform');
    memory.addFolder('C:/Vault', {
      '.benchwork/config.json': '{"version":1,"modules":{"ai":{"enabled":true}}}',
      'Lab/Plan.md': '# Plan\n\nCrosses next week.\n',
    });
    await memory.secureWrite('ai.api-key', JSON.stringify('sk-ant-e2e'));
    memory.queuePick('C:/Vault');
  });
  await page.getByRole('button', { name: 'Open vault', exact: true }).click();
  const tree = page.getByRole('tree', { name: 'Notebooks' });
  await tree.getByRole('treeitem', { name: 'Lab' }).click();
  await tree.getByRole('treeitem', { name: 'Plan' }).click();
  await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveValue('Plan');
  const saved = () =>
    page.evaluate(() => window.__benchworkMemory?.snapshot()['Lab/Plan.md'] ?? '');

  await page.getByRole('button', { name: 'Summarise this page' }).click();
  const panel = page.getByRole('region', { name: 'Morgan' });
  // The page went with the question, but the panel shows only a short line.
  await expect(panel.getByText('Summarise "Plan".')).toBeVisible();
  await expect.poll(() => sent.length).toBe(1);
  expect(JSON.stringify(sent[0]?.messages[0]?.content)).toContain('Crosses next week.');
  await panel.getByRole('button', { name: 'Add to the top of the page' }).click();
  await expect.poll(saved).toContain('> **Summary**');
  expect(await saved()).toMatch(/# Plan\n\n> \*\*Summary\*\*\n>\n> Crosses are planned\./);
  expect(await saved()).toContain('Crosses next week.');

  // Drafting waits for the person to say what to draft.
  await page.getByRole('button', { name: 'More from Morgan' }).click();
  await page.getByRole('menuitem', { name: 'Draft from my notes…' }).click();
  const box = panel.getByRole('textbox', { name: 'Question' });
  await expect(box).toHaveValue('Draft ');
  expect(sent).toHaveLength(1);
  await box.fill('Draft the rearing conditions');
  await panel.getByRole('button', { name: 'Ask', exact: true }).click();
  await panel.getByRole('button', { name: 'Add to the end of this page' }).click();
  await expect.poll(saved).toContain('Flies were reared at 25 °C.');
  await expect.poll(() => sent.length).toBe(2);
  const asked = JSON.stringify(sent[1]?.messages);
  expect(asked).toContain('Draft the rearing conditions');
  expect(asked).toContain('Never make up a key');
});

test('checks citations on a page and adds only those ticked, from the library', async ({
  page,
}) => {
  const answer = {
    items: [
      {
        sentence: 'Toll signalling drives Drosomycin in the fat body.',
        why: 'a finding from the literature',
        keys: ['lemaitre2007', 'invented2020'],
      },
      { sentence: 'Spatzle is cleaved by SPE.', why: 'a fact', keys: ['lemaitre2007'] },
    ],
  };
  await page.route('https://api.anthropic.com/**', async (route: Route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: CORS });
      return;
    }
    await route.fulfill({
      status: 200,
      headers: { ...CORS, 'content-type': 'text/event-stream' },
      body: sse([{ tool: 'give_answer', id: 'toolu_1', input: answer }]),
    });
  });

  await page.goto('/');
  await page.evaluate(async () => {
    const memory = window.__benchworkMemory;
    if (!memory) throw new Error('Use the memory platform');
    memory.addFolder('C:/Vault', {
      '.benchwork/config.json':
        '{"version":1,"modules":{"ai":{"enabled":true},"references":{"enabled":true}}}',
      'references/library.json': JSON.stringify([
        {
          id: 'lemaitre2007',
          title: 'The host defense of Drosophila melanogaster',
          author: [{ family: 'Lemaitre' }],
          issued: { 'date-parts': [[2007]] },
        },
      ]),
      'Thesis/Intro.md':
        '# Intro\n\nToll signalling drives Drosomycin in the fat body. Spatzle is cleaved by SPE.\n',
    });
    await memory.secureWrite('ai.api-key', JSON.stringify('sk-ant-e2e'));
    memory.queuePick('C:/Vault');
  });
  await page.getByRole('button', { name: 'Open vault', exact: true }).click();
  const tree = page.getByRole('tree', { name: 'Notebooks' });
  await tree.getByRole('treeitem', { name: 'Thesis' }).click();
  await tree.getByRole('treeitem', { name: 'Intro' }).click();
  await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveValue('Intro');

  // Wait for Morgan's options, then use the button or the menu beside it.
  await expect(page.locator('.assistant-action').first()).toBeVisible();
  const direct = page.getByRole('button', { name: 'Check citations' });
  if (await direct.isVisible()) await direct.click();
  else {
    await page.getByRole('button', { name: 'More from Morgan' }).click();
    await page.getByRole('menuitem', { name: 'Check citations' }).click();
  }
  const suggestion = page.getByRole('region', { name: 'Suggestion' });
  await suggestion.getByRole('checkbox', { name: /Spatzle is cleaved/ }).uncheck();
  await suggestion.getByRole('button', { name: 'Add citations' }).click();
  await expect(suggestion.getByText(/Done: Add citations/)).toBeVisible();
  const saved = await page.evaluate(
    () => window.__benchworkMemory?.snapshot()['Thesis/Intro.md'] ?? '',
  );
  expect(saved).toContain('in the fat body [@lemaitre2007]. Spatzle is cleaved by SPE.');
  expect(saved).not.toContain('invented2020');
});

test('makes an outline page from a mind map, linked on the map', async ({ page }) => {
  const sent: { messages: { content: unknown }[] }[] = [];
  await page.route('https://api.anthropic.com/**', async (route: Route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: CORS });
      return;
    }
    sent.push(route.request().postDataJSON() as (typeof sent)[number]);
    await route.fulfill({
      status: 200,
      headers: { ...CORS, 'content-type': 'text/event-stream' },
      body: sse([
        {
          tool: 'give_answer',
          id: 'toolu_1',
          input: { outline: '## Why a reporter\n\nWhat Drs-GFP shows.\n\nDraw on: [[Lab/Drs]]' },
        },
      ]),
    });
  });

  await page.goto('/');
  await page.evaluate(async () => {
    const memory = window.__benchworkMemory;
    if (!memory) throw new Error('Use the memory platform');
    memory.addFolder('C:/Vault', {
      '.benchwork/config.json':
        '{"version":1,"modules":{"ai":{"enabled":true},"mind-maps":{"enabled":true}}}',
      'Lab/Toll.canvas.json': JSON.stringify({
        version: 1,
        items: [
          {
            id: 'root',
            kind: 'text',
            text: 'Toll in the fat body',
            x: 0,
            y: 0,
            width: 220,
            height: 100,
          },
          {
            id: 'drs',
            kind: 'text',
            text: 'Drs-GFP reporter',
            x: 320,
            y: 0,
            width: 220,
            height: 100,
          },
        ],
        links: [{ id: 'l1', from: 'root', to: 'drs' }],
      }),
    });
    await memory.secureWrite('ai.api-key', JSON.stringify('sk-ant-e2e'));
    memory.queuePick('C:/Vault');
  });
  await page.getByRole('button', { name: 'Open vault', exact: true }).click();
  const tree = page.getByRole('tree', { name: 'Notebooks' });
  await tree.getByRole('treeitem', { name: 'Lab' }).click();
  await tree.getByRole('treeitem', { name: 'Toll' }).click();

  // Wait for Morgan's options, then use the button or the menu beside it.
  await expect(page.locator('.assistant-action').first()).toBeVisible();
  const direct = page.getByRole('button', { name: 'Make an outline page' });
  if (await direct.isVisible()) await direct.click();
  else {
    await page.getByRole('button', { name: 'More from Morgan' }).click();
    await page.getByRole('menuitem', { name: 'Make an outline page' }).click();
  }
  const panel = page.getByRole('region', { name: 'Morgan' });
  await expect(panel.getByText('Make an outline page from the map "Toll".')).toBeVisible();
  await expect.poll(() => sent.length).toBe(1);
  expect(JSON.stringify(sent[0]?.messages)).toContain('- Toll in the fat body');

  await panel.getByRole('button', { name: 'Add as a new page, linked on the map' }).click();
  await expect(panel.getByText(/Done: Add as a new page, linked on the map/)).toBeVisible();
  const files = await page.evaluate(() => window.__benchworkMemory?.snapshot() ?? {});
  expect(files['Lab/Toll outline.md']).toContain('## Why a reporter');
  // The open map takes the card in and saves it a moment later.
  await expect
    .poll(async () => {
      const text = await page.evaluate(
        () => window.__benchworkMemory?.snapshot()['Lab/Toll.canvas.json'] ?? '{}',
      );
      const map = JSON.parse(text) as { items: { kind: string; path?: string }[] };
      return map.items.some((i) => i.kind === 'page' && i.path === 'Lab/Toll outline.md');
    })
    .toBe(true);
});

test('pulls the actions out of a meeting into follow-up tasks, only those ticked', async ({
  page,
}) => {
  const actions = {
    items: [
      { task: 'Order balancers', person: 'Sam', due: '2026-11-20' },
      { task: 'Repeat the stain', person: 'Ray', due: '' },
    ],
  };
  await page.route('https://api.anthropic.com/**', async (route: Route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: CORS });
      return;
    }
    await route.fulfill({
      status: 200,
      headers: { ...CORS, 'content-type': 'text/event-stream' },
      body: sse([{ tool: 'give_answer', id: 'toolu_1', input: actions }]),
    });
  });

  await page.goto('/');
  await page.evaluate(async () => {
    const memory = window.__benchworkMemory;
    if (!memory) throw new Error('Use the memory platform');
    memory.addFolder('C:/Vault', {
      '.benchwork/config.json': JSON.stringify({
        version: 1,
        modules: Object.fromEntries(
          ['ai', 'research', 'meeting-organiser', 'tasks'].map((id) => [id, { enabled: true }]),
        ),
      }),
      'Lab/Follow-ups.md': '# Follow-ups\n',
      'Research/Meetings/Sam.meeting.yaml': [
        'id: meeting-sam',
        'date: 2026-11-16',
        'participants: Sam, Ray',
        'status: held',
        'notes: Sam will order the balancers by Friday. Ray to repeat the stain.',
        "taskTarget: '[[Lab/Follow-ups.md]]'",
        '',
      ].join('\n'),
    });
    await memory.secureWrite('ai.api-key', JSON.stringify('sk-ant-e2e'));
    memory.queuePick('C:/Vault');
  });
  await page.getByRole('button', { name: 'Open vault', exact: true }).click();
  await page
    .getByRole('navigation', { name: 'Vault' })
    .getByRole('button', { name: 'Meeting Organiser', exact: true })
    .click();
  await page
    .locator('.workflow-list-item')
    .filter({ has: page.locator('strong', { hasText: 'Sam' }) })
    .first()
    .click();

  await page.locator('.assistant-action').first().waitFor();
  const direct = page.getByRole('button', { name: 'Pull out the actions' });
  if (await direct.isVisible()) await direct.click();
  else {
    await page.getByRole('button', { name: /More from Morgan/ }).click();
    await page.getByRole('menuitem', { name: 'Pull out the actions' }).click();
  }

  const suggestion = page.getByRole('region', { name: 'Suggestion' });
  await suggestion.getByRole('checkbox', { name: /Repeat the stain/ }).uncheck();
  await suggestion.getByRole('button', { name: 'Add as follow-up tasks' }).click();
  await expect(suggestion.getByText(/Done: Add as follow-up tasks/)).toBeVisible();

  const files = await page.evaluate(() => window.__benchworkMemory?.snapshot() ?? {});
  expect(files['Lab/Follow-ups.md']).toMatch(/- \[ \] Order balancers @Sam 🆔 \S+ 📅 2026-11-20/u);
  expect(files['Lab/Follow-ups.md']).not.toContain('Repeat the stain');
  expect(files['Research/Meetings/Sam.meeting.yaml']).toContain('Order balancers');
});

test('summarises the week only when asked, with tools from the modules that are on', async ({
  page,
}) => {
  const sent: { messages: unknown[]; tools?: { name: string }[] }[] = [];
  await page.route('https://api.anthropic.com/**', async (route: Route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: CORS });
      return;
    }
    sent.push(route.request().postDataJSON() as (typeof sent)[number]);
    await route.fulfill({
      status: 200,
      headers: { ...CORS, 'content-type': 'text/event-stream' },
      body: sse([{ text: '## Still open\n\n- Order balancers, overdue' }]),
    });
  });

  await page.goto('/');
  await page.evaluate(async () => {
    const memory = window.__benchworkMemory;
    if (!memory) throw new Error('Use the memory platform');
    memory.addFolder('C:/Vault', {
      '.benchwork/config.json':
        '{"version":1,"modules":{"ai":{"enabled":true},"tasks":{"enabled":true}}}',
      'Lab/Plan.md': '# Plan\n\n- [ ] Order balancers 📅 2020-01-01\n',
    });
    await memory.secureWrite('ai.api-key', JSON.stringify('sk-ant-e2e'));
    memory.queuePick('C:/Vault');
  });
  await page.getByRole('button', { name: 'Open vault', exact: true }).click();
  // Tasks is on and ready, so Morgan has its tool.
  await expect(
    page
      .getByRole('navigation', { name: 'Vault' })
      .getByRole('button', { name: 'Tasks', exact: true }),
  ).toBeVisible();
  await page.getByRole('tab', { name: 'Morgan' }).click();
  const panel = page.getByRole('region', { name: 'Morgan' });
  // Nothing goes until the person asks.
  expect(sent).toHaveLength(0);
  await panel.getByRole('button', { name: 'Summarise my week' }).click();

  await expect(panel.getByText(/^Summarise my week \(.+\)\.$/)).toBeVisible();
  await expect(panel.getByText('Order balancers, overdue')).toBeVisible();
  expect(sent).toHaveLength(1);
  expect(JSON.stringify(sent[0]?.messages)).toContain('Coming up');
  expect(sent[0]?.tools?.map((t) => t.name)).toContain('module_tasks__find');
});

test('makes flashcards from a page into a new study set, only those ticked', async ({ page }) => {
  const cards = {
    cards: [
      { question: 'What does Drs-GFP report?', answer: 'Toll signalling.', where: 'Reporter' },
      { question: 'Which adaptor acts below Toll?', answer: 'MyD88.', where: '' },
    ],
  };
  await page.route('https://api.anthropic.com/**', async (route: Route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: CORS });
      return;
    }
    await route.fulfill({
      status: 200,
      headers: { ...CORS, 'content-type': 'text/event-stream' },
      body: sse([{ tool: 'give_answer', id: 'toolu_1', input: cards }]),
    });
  });

  await page.goto('/');
  await page.evaluate(async () => {
    const memory = window.__benchworkMemory;
    if (!memory) throw new Error('Use the memory platform');
    memory.addFolder('C:/Vault', {
      '.benchwork/config.json':
        '{"version":1,"modules":{"ai":{"enabled":true},"study-arcade":{"enabled":true}}}',
      'Lab/Toll.md': '# Toll\n\n## Reporter\n\nDrs-GFP reports Toll signalling.\n',
    });
    await memory.secureWrite('ai.api-key', JSON.stringify('sk-ant-e2e'));
    memory.queuePick('C:/Vault');
  });
  await page.getByRole('button', { name: 'Open vault', exact: true }).click();
  const tree = page.getByRole('tree', { name: 'Notebooks' });
  await tree.getByRole('treeitem', { name: 'Lab' }).click();
  await tree.getByRole('treeitem', { name: 'Toll' }).click();

  await page.locator('.assistant-action').first().waitFor();
  const direct = page.getByRole('button', { name: 'Make flashcards' });
  if (await direct.isVisible()) await direct.click();
  else {
    await page.getByRole('button', { name: 'More from Morgan' }).click();
    await page.getByRole('menuitem', { name: 'Make flashcards' }).click();
  }

  const suggestion = page.getByRole('region', { name: 'Suggestion' });
  await suggestion.getByRole('checkbox', { name: /Which adaptor/ }).uncheck();
  await suggestion.getByRole('button', { name: 'Add as a new study set' }).click();
  await expect(suggestion.getByText(/Done: Add as a new study set/)).toBeVisible();

  const set = await page.evaluate(
    () => window.__benchworkMemory?.snapshot()['Teaching/Quizzes/Toll cards.quiz.yaml'] ?? '',
  );
  expect(set).toContain('What does Drs-GFP report?');
  expect(set).toContain('[[Lab/Toll#Reporter]]');
  expect(set).not.toContain('Which adaptor');
});

test('practises a viva from a chapter and saves the feedback page', async ({ page }) => {
  const sent: { messages: unknown[]; system: unknown }[] = [];
  const turn = (id: string, input: object, name = 'ask_question') =>
    sse([{ tool: name, id, input }]);
  const replies = [
    turn('t1', { say: 'Why did you choose Drs-GFP?', kind: 'main', from: 'Chapter 3 [S1]' }),
    turn('t2', {
      say: 'Thank you. What else could raise Drs-GFP?',
      kind: 'follow-up',
      from: 'Chapter 3 [S1]',
    }),
    turn(
      't3',
      {
        overall: 'Clear on the reporter, thin on alternatives.',
        items: [
          { question: 1, strong: 'Knew the reporter.', weak: '', reread: '' },
          { question: 2, strong: '', weak: 'No other causes named.', reread: 'Chapter 3 [S1]' },
        ],
        weak_points: ['Name other causes of Drs induction.'],
      },
      'give_feedback',
    ),
  ];
  await page.route('https://api.anthropic.com/**', async (route: Route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: CORS });
      return;
    }
    sent.push(route.request().postDataJSON() as (typeof sent)[number]);
    await route.fulfill({
      status: 200,
      headers: { ...CORS, 'content-type': 'text/event-stream' },
      body: replies[sent.length - 1] ?? sse([{ text: 'No more.' }]),
    });
  });

  await page.goto('/');
  await page.evaluate(async () => {
    const memory = window.__benchworkMemory;
    if (!memory) throw new Error('Use the memory platform');
    memory.addFolder('C:/Vault', {
      '.benchwork/config.json': '{"version":1,"modules":{"ai":{"enabled":true}}}',
      'Thesis/Chapter 3.md': '# Chapter 3\n\nWe used Drs-GFP as a readout of Toll signalling.\n',
    });
    await memory.secureWrite('ai.api-key', JSON.stringify('sk-ant-e2e'));
    memory.queuePick('C:/Vault');
  });
  await page.getByRole('button', { name: 'Open vault', exact: true }).click();
  await page
    .getByRole('navigation', { name: 'Vault' })
    .getByRole('button', { name: 'Viva practice', exact: true })
    .click();

  await page.getByRole('button', { name: 'Add a chapter or source' }).click();
  await page
    .getByRole('dialog', { name: 'Add a chapter or source' })
    .getByRole('button', { name: /Chapter 3/ })
    .click();
  await page.getByRole('button', { name: 'Start the viva' }).click();

  await expect(page.getByText('Why did you choose Drs-GFP?')).toBeVisible();
  await expect(page.getByText('Question 1 of 10')).toBeVisible();
  expect(JSON.stringify(sent[0]?.messages)).toContain('We used Drs-GFP');
  expect(JSON.stringify(sent[0]?.system)).toContain('examiner');

  await page
    .getByRole('textbox', { name: 'Your answer' })
    .fill('It reads out Toll in the fat body.');
  await page.getByRole('button', { name: 'Answer', exact: true }).click();
  await expect(page.getByText('What else could raise Drs-GFP?')).toBeVisible();
  await expect(page.getByText('Follow-up on question 1')).toBeVisible();
  await page.getByRole('textbox', { name: 'Your answer' }).fill('Infection.');
  await page.getByRole('button', { name: 'Finish and get feedback' }).click();

  await expect(page.getByText('Your feedback is saved in the Morgan folder.')).toBeVisible();
  const saved = await page.evaluate(() =>
    Object.entries(window.__benchworkMemory?.snapshot() ?? {}).find(
      ([p]) => p.startsWith('Morgan/') && p.endsWith('Viva practice.md'),
    ),
  );
  expect(saved?.[1]).toContain('> It reads out Toll in the fat body.');
  expect(saved?.[1]).toContain('> Infection.');
  expect(saved?.[1]).toContain('Weak: No other causes named.');
  await page.getByRole('button', { name: 'Open the feedback' }).click();
  await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveValue(/Viva practice/);
});

test('offers nothing from Morgan on a page in a private folder', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(async () => {
    const memory = window.__benchworkMemory;
    if (!memory) throw new Error('Use the memory platform');
    memory.addFolder('C:/Vault', {
      '.benchwork/config.json': '{"version":1,"modules":{"ai":{"enabled":true}}}',
      '.benchwork/modules/ai/settings.json': JSON.stringify({ privateFolders: ['Health'] }),
      'Health/Notes.md': '# Notes\n\nPrivate.\n',
      'Lab/Plan.md': '# Plan\n\nCrosses next week.\n',
    });
    await memory.secureWrite('ai.api-key', JSON.stringify('sk-ant-e2e'));
    memory.queuePick('C:/Vault');
  });
  await page.getByRole('button', { name: 'Open vault', exact: true }).click();
  const tree = page.getByRole('tree', { name: 'Notebooks' });
  await tree.getByRole('treeitem', { name: 'Lab' }).click();
  await tree.getByRole('treeitem', { name: 'Plan' }).click();
  await expect(page.getByRole('button', { name: 'Summarise this page' })).toBeVisible();

  await tree.getByRole('treeitem', { name: 'Health' }).click();
  await tree.getByRole('treeitem', { name: 'Notes' }).click();
  await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveValue('Notes');
  await expect(page.locator('.assistant-action')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'More from Morgan' })).toHaveCount(0);
});

test('drafts a reading note into the literature note, only the parts ticked', async ({ page }) => {
  const draft = {
    question: 'Does fat body Toll drive the systemic response?',
    method: 'daGS driver with UAS-Tl.10b, RU486 fed to adults.',
    result: 'Drs rose within six hours.',
    caveat: 'One driver only, and no IMD control.',
    quotes: [{ quote: 'Drs-GFP rose by six hours.', page: 1, why: 'the timing' }],
    relevance: ['Supports feeding RU486 to adults rather than larvae.'],
    subjects: ['Toll pathway'],
  };
  await page.route('https://api.anthropic.com/**', async (route: Route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: CORS });
      return;
    }
    await route.fulfill({
      status: 200,
      headers: { ...CORS, 'content-type': 'text/event-stream' },
      body: sse([{ tool: 'give_answer', id: 'toolu_1', input: draft }]),
    });
  });

  await page.goto('/');
  await page.evaluate(async () => {
    const memory = window.__benchworkMemory;
    if (!memory) throw new Error('Use the memory platform');
    memory.addFolder('C:/Vault', {
      '.benchwork/config.json':
        '{"version":1,"modules":{"ai":{"enabled":true},"handwriting":{"enabled":true},"references":{"enabled":true}}}',
      '.benchwork/modules/references/pdf-citations.json':
        '{"Papers/Toll reporter.pdf":"smith2019toll"}',
      'references/smith2019toll.md':
        '---\ncitekey: smith2019toll\n---\n\n# Toll signalling\n\n## Notes\n\nMy own line, kept as it is.\n',
      'Papers/Toll reporter.pdf': [
        '%PDF-1.4',
        '1 0 obj <</Type /Catalog /Pages 2 0 R>> endobj',
        '2 0 obj <</Type /Pages /Kids [3 0 R] /Count 1>> endobj',
        '3 0 obj <</Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R>> endobj',
        '4 0 obj <</Length 27>> stream',
        '0 0 1 rg 50 50 100 100 re f',
        'endstream endobj',
        'trailer <</Root 1 0 R>>',
        '%%EOF',
      ].join('\n'),
    });
    await memory.secureWrite('ai.api-key', JSON.stringify('sk-ant-e2e'));
    memory.queuePick('C:/Vault');
  });
  await page.getByRole('button', { name: 'Open vault', exact: true }).click();
  const tree = page.getByRole('tree', { name: 'Notebooks' });
  await tree.getByRole('treeitem', { name: 'Papers' }).click();
  await tree.getByRole('treeitem', { name: /Toll reporter/ }).click();

  const reading = page.getByRole('toolbar', { name: 'Reading' });
  await reading.getByRole('button', { name: /More from Morgan/ }).click();
  await page.getByRole('menuitem', { name: 'Draft a reading note' }).click();

  const suggestion = page.getByRole('region', { name: 'Suggestion' });
  await suggestion.getByRole('checkbox', { name: /Caveat: One driver only/ }).uncheck();
  await suggestion.getByRole('button', { name: 'Add to the literature note' }).click();
  await expect(suggestion.getByText(/Done: Add to the literature note/)).toBeVisible();

  const note = await page.evaluate(
    () => window.__benchworkMemory?.snapshot()['references/smith2019toll.md'],
  );
  expect(note).toContain('My own line, kept as it is.');
  expect(note).toContain('### Findings and methods');
  expect(note).toContain('**Result.** Drs rose within six hours.');
  expect(note).not.toContain('One driver only');
  expect(note).toContain('[[Papers/Toll reporter.pdf#page=1|p. 1]]');
  expect(note).toContain('### Relevance to my work');
  expect(note).toContain('pdf: "[[Papers/Toll reporter.pdf]]"');
});
