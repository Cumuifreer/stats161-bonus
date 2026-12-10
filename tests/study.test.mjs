import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { Boards } from '../server/board.mjs';
import { Study, atomic, gameOrder, protocol, validateRating } from '../server/study.mjs';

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

test('human play resumes with the remaining time but completed records omit timing and correction notes', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gamehub-resume-'));
  try {
    const privateDir = path.join(dir, 'private');
    const study = new Study(dir);
    const [playing, complete] = study.data.rows.filter((r) => r.group === 'human');
    const ai = study.data.rows.find((r) => r.group === 'ai');
    ai.seconds = 35;
    Object.assign(playing, { seconds: 117, status: 'playing' });
    Object.assign(complete, { seconds: 16, status: 'complete', enteredBy: 'administrator' });
    const before = { rating: null, status: 'pending' };
    study.data.audit.push({ id: complete.id, why: 'test note', before: { ...before, seconds: null } });
    study.save();
    const file = (id) => path.join(privateDir, 'checkpoints', id + '.json');
    const checkpoint = { game: { moves: 3 } };
    atomic(file(playing.id), checkpoint);
    atomic(file(complete.id), checkpoint);

    const reopened = new Study(dir, { privateDir });
    assert.equal(reopened.row(ai.id).seconds, 35);
    assert.equal(reopened.row(complete.id).enteredBy, 'administrator');
    assert.deepEqual(reopened.data.audit, [{ id: complete.id, before }]);
    assert.equal(fs.existsSync(file(complete.id)), false);
    const row = reopened.row(playing.id);
    const boards = new Boards(reopened, privateDir);
    const first = boards.create(row.game, row.version, row);
    assert.deepEqual(first.saved.game, checkpoint.game);
    assert.equal(first.seconds, 117);
    first.last = Date.now() - 1000;
    boards.progress(first);
    boards.drop(first);
    const resumed = boards.create(row.game, row.version, row);
    assert.equal(resumed.seconds, first.seconds);
    resumed.last = Date.now() - 3000;
    boards.progress(resumed);
    assert.equal(resumed.seconds, protocol.seconds);
    assert.equal(row.status, 'rating');
    assert.equal(row.endReason, 'Time limit');
    assert.equal(fs.existsSync(file(row.id)), false);
    const stored = JSON.parse(fs.readFileSync(reopened.file));
    assert.ok(stored.rows.filter((r) => r.group === 'human').every((r) => !('seconds' in r)));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
