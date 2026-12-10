import fs from 'node:fs';
import path from 'node:path';
import { randomInt, randomUUID } from 'node:crypto';

export const games = {
  water: {
    name: 'Water Sort',
    change: 'Mystery Water',
    genre: 'Sorting puzzle',
    detail: 'Pour colored layers between tubes until each tube holds one color.'
  },
  gems: {
    name: 'Gem Match',
    change: 'Bomb Gems',
    genre: 'Match three',
    detail: 'Swap neighboring gems and build cascades across the board.'
  },
  2048: {
    name: '2048',
    change: 'Visual Merge Example',
    genre: 'Number puzzle',
    detail: 'Slide numbered tiles across the grid and combine equal values.'
  },
  retro: {
    name: 'Retroban',
    change: 'Deadlock Warning',
    genre: 'Box pushing',
    detail: 'Push crates onto their goals in a pixel-art warehouse.'
  }
};
export const gameOrder = ['water', 'gems', '2048', 'retro'];
export const protocol = {
  id: 'gamehub-1',
  width: 1000,
  height: 850,
  seconds: 120,
  attempts: 12,
  description:
    'Play the opening board with the mouse or keyboard. Read the game instructions. For each of the four games, stop at the first board completion or loss, 12 attempted moves, or 120 seconds of active time, whichever occurs first. An attempted move is a pour, adjacent swap, slide, or directional step. Undo is available where the game provides it. Stay on the opening board and play manually. Pauses are excluded. AI inference latency during play is included. Rate this experience immediately afterward.'
};
export function validateRating(r) {
  for (const k of ['engagement', 'functionality', 'continue'])
    if (!Number.isInteger(r?.[k]) || r[k] < 1 || r[k] > 10)
      throw Error('Enter all three scores as integers from 1 to 10.');
  for (const k of ['pros', 'cons', 'reason'])
    if (typeof r[k] !== 'string' || !r[k].trim() || r[k].length > 6000)
      throw Error('Include a brief reason, pros and cons (each under 6,000 characters).');
  return Object.fromEntries(
    ['engagement', 'functionality', 'continue', 'pros', 'cons', 'reason'].map((k) => [
      k,
      typeof r[k] === 'string' ? r[k].trim() : r[k]
    ])
  );
}
function shuffled(items) {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function newStudy() {
  const people = Array.from({ length: 6 }, (_, i) => 'P0' + (i + 1));
  const first = Object.fromEntries(gameOrder.map((g) => [g, new Set(shuffled(people).slice(0, 3))]));
  const rows = [];
  function add(fields) {
    rows.push({
      id: randomUUID(),
      status: 'pending',
      ...(fields.group === 'ai' ? { seconds: null } : {}),
      rating: null,
      metrics: null,
      ...fields
    });
  }
  for (const subject of people) {
    let position = 0;
    for (const game of shuffled(gameOrder)) {
      const versions = first[game].has(subject) ? ['original', 'modified'] : ['modified', 'original'];
      versions.forEach((version, i) =>
        add({ group: 'human', subject, game, version, position: ++position, within: i + 1 })
      );
    }
  }
  for (let trial = 1; trial <= 5; trial++) {
    const cells = gameOrder.flatMap((game) =>
      ['original', 'modified'].map((version) => ({ game, version }))
    );
    for (const cell of shuffled(cells)) add({ group: 'ai', subject: 'Trial ' + trial, trial, ...cell });
  }
  return {
    protocol,
    created: new Date().toISOString(),
    settings: { model: '', effort: 'xhigh' },
    rows
  };
}
export function atomic(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(file + '.tmp', JSON.stringify(value, null, 2) + '\n', { mode: 0o600 });
  fs.renameSync(file + '.tmp', file);
}
function finishHumanRecord(row) {
  delete row.metrics;
  delete row.endReason;
}
export class Study {
  constructor(directory, { practice = false, privateDir } = {}) {
    this.directory = directory;
    this.file = path.join(directory, 'study.json');
    this.historyFile = path.join(privateDir ?? path.join(directory, 'private'), 'entry-history.json');
    this.history = fs.existsSync(this.historyFile)
      ? JSON.parse(fs.readFileSync(this.historyFile))
      : { sources: {}, audit: [] };
    this.data = fs.existsSync(this.file)
      ? JSON.parse(fs.readFileSync(this.file))
      : practice
        ? { rows: [], settings: { model: 'gpt-6.2-sol', effort: 'xhigh' } }
        : newStudy();
    let migrated = false;
    for (const edit of this.data.audit ?? []) {
      delete edit.why;
      if (edit.before) delete edit.before.seconds;
      if (!this.history.audit.some((saved) => saved.id === edit.id && saved.at === edit.at))
        this.history.audit.push(edit);
      migrated = true;
    }
    delete this.data.audit;
    for (const r of this.data.rows) {
      if (r.group === 'human' && 'enteredBy' in r) {
        if (r.enteredBy) this.history.sources[r.id] ??= r.enteredBy;
        delete r.enteredBy;
        migrated = true;
      }
      if (r.group === 'human' && 'seconds' in r) {
        if (privateDir) {
          const file = path.join(privateDir, 'checkpoints', r.id + '.json');
          if (r.status === 'playing' && Number.isFinite(r.seconds)) {
            const saved = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file)) : {};
            saved.remaining ??= Math.max(0, protocol.seconds - r.seconds);
            atomic(file, saved);
          } else if (r.status !== 'playing') {
            fs.rmSync(file, { force: true });
          }
        }
        delete r.seconds;
      }
      if (r.group === 'human' && r.status === 'complete') {
        const recordedPlay = r.endReason && (r.metrics?.valid > 0 || r.metrics?.invalid > 0);
        if (recordedPlay && !this.history.sources[r.id]) {
          this.history.sources[r.id] = 'participant';
          migrated = true;
        }
        finishHumanRecord(r);
      }
      if (r.group === 'ai' && r.status === 'playing') {
        r.status = 'pending';
        r.interruption = 'Service stopped before rating.';
      }
    }
    if (migrated) atomic(this.historyFile, this.history);
    this.save();
  }
  save() {
    atomic(this.file, this.data);
  }
  row(id) {
    const row = this.data.rows.find((r) => r.id === id);
    if (!row) throw Error('Unknown session.');
    return row;
  }
  next(subject) {
    return this.data.rows.find(
      (r) => r.group === 'human' && r.subject === subject && r.status !== 'complete'
    );
  }
  complete(row, rating, enteredBy) {
    const valid = validateRating(rating);
    const at = new Date().toISOString();
    if (row.group === 'human') {
      if (row.status !== 'complete') this.history.sources[row.id] ??= enteredBy;
      if (enteredBy === 'administrator') {
        this.history.audit.push({ id: row.id, at, before: { rating: row.rating, status: row.status } });
      }
      atomic(this.historyFile, this.history);
      finishHumanRecord(row);
    }
    row.rating = valid;
    row.status = 'complete';
    row.completed = at;
    this.save();
  }
}
