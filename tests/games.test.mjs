import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { chromium } from 'playwright-core';
import { Boards } from '../server/board.mjs';

let browser, server, base;
const boards = new Boards(null, '');
before(async () => {
  const app = express();
  app.get('/board/:token/{*file}', (req, res) => boards.serve(req, res));
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = 'http://127.0.0.1:' + server.address().port;
  browser = await chromium.launch({ channel: 'chrome' });
});
after(async () => {
  await browser?.close();
  server?.closeAllConnections();
  await new Promise((r) => server.close(r));
});

test('revealed water remains visible after Undo and Restart on the same deal', async () => {
  const p = await browser.newPage();
  try {
    await p.goto(base + boards.create('water', 'modified').url);
    await p.locator('#btn-start').click();
    const hidden = () => p.locator('.mystery').count();
    assert.equal(await hidden(), 9);
    // Choose a tube that is not already solved so the upstream pour is legal.
    const i = await p
      .locator('.tube')
      .evaluateAll((ts) =>
        ts.findIndex((t) => !t.classList.contains('done') && t.querySelector('.mystery'))
      );
    await p.locator('.tube').nth(i).click();
    await p.locator('.tube').nth(3).click();
    assert.equal(await p.locator('#hud-moves').textContent(), '1');
    const n = await hidden();
    assert.ok(n < 9);
    await p.locator('#btn-undo').click();
    assert.equal(await hidden(), n);
    await p.locator('.tube').nth(i).click();
    await p.locator('.tube').nth(4).click();
    await p.locator('#btn-restart').click();
    assert.equal(await hidden(), n);
    assert.equal(await p.locator('#hud-moves').textContent(), '0');
  } finally {
    await p.close();
  }
});

test('four in a row creates a colored bomb; matching it clears the bounded 3×3 area', async () => {
  const p = await browser.newPage({ viewport: { width: 1000, height: 1100 } });
  try {
    await p.addInitScript(() => {
      let seed = 893;
      Math.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    });
    // Expose the board only inside the intercepted test response.
    await p.route('**/game.js', async (route) => {
      const response = await route.fetch();
      let script = await response.text();
      script = script.replace(
        '      score += cells.size',
        '      window.removals.push([...cells]);\n      score += cells.size'
      );
      script = script.replace(
        '  newGame();\n})();',
        `  newGame();
      window.removals=[];
      window.fixture={set(rows){grid=rows;sel=null;draw();},get(){return grid;},busy(){return busy;}};
      })();`
      );
      await route.fulfill({ response, body: script });
    });
    await p.goto(base + boards.create('gems', 'modified').url);
    const baseline = () =>
      Array.from({ length: 8 }, (_, r) => Array.from({ length: 8 }, (_, c) => (r + c) % 6));
    let grid = baseline();
    grid[6].splice(1, 4, 1, 1, 3, 1);
    grid[5][3] = 1;
    await p.evaluate((g) => fixture.set(g), grid);
    const box = await p.locator('canvas').boundingBox();
    async function click(r, c) {
      await p.mouse.click(box.x + ((c + 0.5) * box.width) / 8, box.y + ((r + 0.5) * box.height) / 8);
    }
    await click(5, 3);
    await click(6, 3);
    const gem = await p.evaluate(() => fixture.get()[6][3]);
    assert.equal(gem, 7);
    assert.equal(await p.locator('#moves').textContent(), '19');
    grid = baseline();
    grid[6].splice(2, 3, 1, gem, 3);
    grid[5][4] = 1;
    await p.evaluate((g) => {
      fixture.set(g);
      window.removals = [];
    }, grid);
    await click(5, 4);
    await click(6, 4);
    assert.equal(await p.evaluate(() => fixture.busy()), true);
    await p.waitForFunction(() => !fixture.busy());
    assert.deepEqual(
      (await p.evaluate(() => window.removals[0])).sort((a, b) => a - b),
      [42, 43, 44, 50, 51, 52, 58, 59, 60]
    );
    assert.equal(await p.locator('#moves').textContent(), '18');
  } finally {
    await p.close();
  }
});

test('2048 tutorial agrees with the original pre-spawn merge and a once-only merge', async () => {
  for (const version of ['original', 'modified']) {
    const p = await browser.newPage();
    try {
      await p.goto(base + boards.create('2048', version).url);
      await p.waitForFunction(() => window.gameManager?.ui);
      assert.equal(await p.locator('.merge-demo').count(), version === 'original' ? 0 : 2);
      const after = await p.evaluate(() => {
        const g = gameManager;
        g.grid = new Grid(4);
        [2, 2, 4].forEach((v, x) => g.grid.insertTile(new Tile({ x, y: 0 }, v)));
        g.addRandomTile = () => {};
        g.move(3);
        return g.grid.cells.map((col) => col[0]?.value ?? 0);
      });
      assert.deepEqual(after, [4, 4, 0, 0]);
    } finally {
      await p.close();
    }
  }
});

test('Retroban warns for a pushed non-goal corner; Undo remains manual and a goal corner is safe', async () => {
  for (const goal of [false, true]) {
    const p = await browser.newPage();
    try {
      const board = ['#####', goal ? '#. .#' : '#  .#', '#$ $#', '#@  #', '#####', ''].join('\n');
      await p.route('**/Novoban.xsb', (route) =>
        route.fulfill({ body: board, contentType: 'text/plain' })
      );
      await p.goto(base + boards.create('retro', 'modified').url);
      await p.locator('.tile.player').waitFor();
      await p.getByText('Click to start').click();
      await p.waitForTimeout(100);
      await p.keyboard.press('ArrowUp');
      assert.equal(await p.locator('.move-count').textContent(), '1');
      assert.equal(await p.getByRole('status').isVisible(), !goal);
      await p.keyboard.press('u');
      assert.equal(await p.locator('.move-count').textContent(), '0');
      assert.equal(await p.getByRole('status').isVisible(), false);
    } finally {
      await p.close();
    }
  }
});
