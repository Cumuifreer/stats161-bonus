import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { Study, gameOrder, validateRating } from '../server/study.mjs';

test('saved assignments remain balanced per game after reopening; incomplete AI trials retain no rating', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gamehub-study-'));
  try {
    const study = new Study(dir),
      rows = study.data.rows;
    assert.equal(rows.length, 88);
    assert.ok(rows.every((r) => r.rating === null));
    for (const game of gameOrder) {
      const records = rows.filter((r) => r.game === game);
      for (const version of ['original', 'modified']) {
        assert.equal(
          records.filter((r) => r.group === 'human' && r.version === version && r.within === 1).length,
          3
        );
        assert.deepEqual(
          records.filter((r) => r.group === 'ai' && r.version === version).map((r) => r.trial),
          [1, 2, 3, 4, 5]
        );
      }
    }
    const ai = rows.find((r) => r.group === 'ai');
    ai.status = 'playing';
    study.save();
    const reopened = new Study(dir);
    assert.deepEqual(
      reopened.data.rows.map((r) => r.id),
      rows.map((r) => r.id)
    );
    assert.equal(reopened.row(ai.id).status, 'pending');
    assert.equal(reopened.row(ai.id).rating, null);
    assert.equal(reopened.next('P01').position, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
test('ratings require all three integer scores and written feedback', () => {
  const ok = {
    engagement: 1,
    functionality: 10,
    continue: 5,
    pros: 'Observed benefit',
    cons: 'Observed issue',
    reason: 'Observed experience'
  };
  assert.deepEqual(validateRating(ok), ok);
  for (const invalid of [
    { engagement: 0 },
    { continue: 11 },
    { functionality: 1.5 },
    { cons: ' ' },
    { pros: null },
    { reason: '' }
  ]) {
    assert.throws(() => validateRating({ ...ok, ...invalid }));
  }
});
