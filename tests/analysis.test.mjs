import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze, csv, ratingRows } from '../server/analysis.mjs';
import { chartSvg, reportHtml } from '../server/report.mjs';

function record(group, subject, version, engagement, within) {
  return {
    id: [group, subject, version].join('-'),
    game: 'water',
    group,
    subject,
    version,
    within,
    status: 'complete',
    rating: { engagement, functionality: 5, continue: 5 }
  };
}

function closeTo(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-5, `Expected ${expected}, received ${actual}`);
}

test('paired and independent intervals match R reference calculations, including the group gap', () => {
  const rows = [];
  [2, 1, -1].forEach((d, i) => {
    const originalFirst = i < 2;
    rows.push(
      record('human', 'P0' + (i + 1), 'original', 5, originalFirst ? 1 : 2),
      record('human', 'P0' + (i + 1), 'modified', 5 + d, originalFirst ? 2 : 1)
    );
  });
  rows.push(record('human', 'P04', 'original', 8, 1));
  for (const [version, values] of [
    ['modified', [7, 9, 9, 8]],
    ['original', [5, 4, 7]]
  ]) {
    values.forEach((value, i) => rows.push(record('ai', 'Trial ' + (i + 1), version, value)));
  }
  const { progress, games } = analyze(rows);
  const { versions, effects, order, agreement } = games[0];
  assert.equal(progress.human.complete, 7);
  assert.equal(progress.ai.complete, 7);
  assert.equal(versions.original.human.n, 4);
  closeTo(versions.original.human.means.total, 15.75);
  assert.deepEqual(effects.human.total.ns, [3]);
  assert.deepEqual(effects.ai.total.ns, [4, 3]);
  closeTo(effects.human.total.value, 2 / 3);
  closeTo(effects.ai.total.value, 35 / 12);
  closeTo(effects.gap.total.value, -2.25);
  const references = [
    [effects.human.total, -3.1279163669301, 4.4612497002634],
    [effects.ai.total, -0.18269644990485, 6.01602978323818],
    [effects.gap.total, -5.6605879627315, 1.1605879627315]
  ];
  for (const [result, lo, hi] of references) {
    closeTo(result.ci[0], lo);
    closeTo(result.ci[1], hi);
  }
  assert.equal(order.difference.total.value, 2.5);
  assert.equal(order.difference.total.ci, null);
  assert.equal(agreement.total, 'same direction');
  assert.equal(effects.ai.functionality.ci, null);
});

test('missing observations remain blank through the report and raw export', () => {
  const pending = {
    group: 'human',
    game: 'water',
    version: 'original',
    subject: 'P01',
    status: 'pending'
  };
  const result = analyze([pending]);
  assert.deepEqual(result.games[0].effects.human.total, { value: null, ci: null, ns: [0] });
  assert.equal(result.games[0].versions.original.human.means.total, null);
  assert.equal(result.games[0].agreement.total, null);
  assert.match(chartSvg(result), /Waiting for completed version comparisons/);
  assert.match(reportHtml(result), /Interim report/);
  assert.doesNotMatch(reportHtml(result), /NaN|undefined/);
  assert.match(csv([pending]), /"pending",,+\r\n$/);
});

test('CSV safely handles multiline feedback, quotes and spreadsheet expressions', () => {
  const row = record('ai', 'Trial 1', 'original', 8);
  row.rating.pros = 'tabs, "quotes"\nand lines';
  row.rating.cons = ' =1+1';
  const raw = csv([row]);
  assert.ok(raw.includes('"tabs, ""quotes""\nand lines"'));
  assert.ok(raw.includes('"\' =1+1"'));
  assert.ok(raw.includes('"18"'));
});

test('rating views omit the entry method while the stored records retain it', () => {
  const rows = ['participant', 'administrator'].map((enteredBy, index) => ({
    ...record('human', 'P0' + (index + 1), 'original', 6, 1), enteredBy
  }));
  const visible = ratingRows(rows);
  assert.deepEqual(visible, rows.map((row) => record('human', row.subject, 'original', 6, 1)));
  assert.deepEqual(rows.map((row) => row.enteredBy), ['participant', 'administrator']);
  assert.equal(csv(rows), csv(visible));
  assert.ok(!csv(rows).split('\r\n')[0].split(',').includes('enteredBy'));
});
