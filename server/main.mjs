import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { games, gameOrder, protocol, Study, atomic, validateRating } from './study.mjs';
import { Boards } from './board.mjs';
import { Provider } from './provider.mjs';
import { Runner, promptHash } from './agent.mjs';
import { analyze, csv } from './analysis.mjs';
import { chartSvg, reportHtml } from './report.mjs';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));
const dev = process.argv.includes('--dev'),
  port = dev ? 4174 : 4173,
  origin = 'http://127.0.0.1:' + port;
const app = express();
app.disable('x-powered-by');
const server = app.listen(port, '127.0.0.1');
await new Promise((resolve, reject) => {
  server.once('listening', resolve);
  server.once('error', reject);
}).catch((e) => {
  console.error(e.code === 'EADDRINUSE' ? 'GameHub is already listening at ' + origin : e.message);
  process.exit(1);
});
const directory = path.resolve(dev ? '.local/development/data' : 'data');
const privateDir = path.resolve(dev ? '.local/development/private' : '.local/formal');
const study = new Study(directory),
  boards = new Boards(study, privateDir),
  provider = new Provider();
const runner = new Runner(study, boards, provider, origin);
if (!study.data.settings.model) {
  study.data.settings.model = 'gpt-6.2-sol';
  study.save();
}
const practice = new Study(path.join(privateDir, 'practice'), { practice: true });
const practiceBoards = new Boards(practice, privateDir);
const rehearsal = new Runner(practice, practiceBoards, provider, origin);
rehearsal.limit = 1;
const fleet = (id) => (practice.data.rows.some((r) => r.id === id) ? rehearsal : runner);
const forBoard = (token) => (practiceBoards.tickets.has(token) ? practiceBoards : boards);
const namesFile = path.join(privateDir, 'names.json');
const names = fs.existsSync(namesFile) ? JSON.parse(fs.readFileSync(namesFile)) : {};
const leases = new Map();
app.use((req, res, next) => {
  if (req.headers.host !== '127.0.0.1:' + port || (req.headers.origin && req.headers.origin !== origin))
    return res.sendStatus(403);
  if (
    req.method === 'POST' &&
    (!req.is('application/json') || req.headers['sec-fetch-site'] === 'cross-site')
  )
    return res.sendStatus(403);
  res.set({
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN'
  });
  next();
});
app.use(express.json({ limit: '1mb' }));
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
app.get('/api/state', (_req, res) =>
  res.json({
    games,
    gameOrder,
    protocol,
    rows: study.data.rows,
    settings: study.data.settings,
    dev,
    promptHash,
    practiceRows: practice.data.rows.slice(-15),
    practiceSettings: practice.data.settings,
    runner: {
      active: [...runner.state().active, ...rehearsal.state().active],
      queue: runner.queue,
      history: [...runner.history, ...rehearsal.history]
    }
  })
);
app.get('/api/results', (_req, res) => res.json(analyze(study.data.rows)));
app.get('/api/account', async (_req, res) => res.json(await provider.status()));
app.post('/api/login', async (_req, res) => res.json(await provider.login()));
app.post('/api/settings', async (req, res) => {
  if (
    study.data.rows.some((r) => r.group === 'ai' && ['playing', 'complete'].includes(r.status)) ||
    runner.queue.length
  )
    throw Error('The formal model and effort are locked after collection starts.');
  const { model, effort } = req.body;
  if (
    !(await provider.status()).models.some(
      (m) => m.id === model && m.vision && m.efforts.includes(effort)
    )
  )
    throw Error('Unsupported model and effort.');
  study.data.settings = { model, effort };
  study.save();
  res.json({ ok: true });
});
app.get('/api/private/names', (_req, res) => res.json(names));
app.post('/api/private/names', (req, res) => {
  const { subject, name } = req.body;
  if (!/^P0[1-6]$/.test(subject) || typeof name !== 'string' || name.length > 150)
    throw Error('Invalid name or participant.');
  names[subject] = name.trim();
  atomic(namesFile, names);
  res.json({ ok: true });
});
app.post('/api/preview', (req, res) => {
  const { game, version } = req.body;
  if (!Object.hasOwn(games, game) || !['original', 'modified'].includes(version))
    throw Error('Unknown game.');
  const b = boards.create(game, version);
  res.json({ url: b.url });
});
app.post('/api/human/start', (req, res) => {
  const row = study.next(req.body.subject);
  if (!row) return res.json({ done: true });
  if (req.body.id && req.body.id !== row.id)
    throw Error('The participant schedule has advanced. Reopen the participant profile.');
  const old = leases.get(row.subject);
  if (old) boards.drop(old);
  const b = boards.create(row.game, row.version, row);
  leases.set(row.subject, b);
  if (row.status !== 'rating') row.status = 'playing';
  study.save();
  res.json({
    id: row.id,
    subject: row.subject,
    position: row.position,
    name: games[row.game].name,
    phase: row.status,
    url: b.url,
    token: b.token,
    metrics: row.metrics,
    seconds: row.seconds || 0
  });
});
app.post('/api/board/:token', (req, res) => {
  const host = forBoard(req.params.token),
    b = host.tickets.get(req.params.token);
  if (!b?.row) return res.sendStatus(410);
  host.progress(b, req.body);
  res.json({ ended: b.ended, seconds: b.row.seconds, metrics: b.row.metrics, reason: b.row.endReason });
});
app.post('/api/human/pause', (req, res) => {
  const b = boards.tickets.get(req.body.token);
  if (b?.row?.group === 'human') {
    if (req.body.packet) boards.progress(b, req.body.packet);
    boards.drop(b);
    leases.delete(b.row.subject);
  }
  res.json({ ok: true });
});
app.post('/api/human/rate', (req, res) => {
  const b = boards.tickets.get(req.body.token);
  if (b?.row?.group !== 'human' || b.row.status !== 'rating')
    throw Error('This session is not ready for a rating.');
  if (!((b.row.metrics?.valid || 0) + (b.row.metrics?.invalid || 0))) {
    throw Error('No gameplay attempts were observed. Repeat the exposure before rating.');
  }
  study.complete(b.row, req.body.rating);
  boards.drop(b);
  leases.delete(b.row.subject);
  fs.rmSync(b.file, { force: true });
  res.json({ done: !study.next(b.row.subject) });
});
app.post('/api/human/retry', (req, res) => {
  const b = boards.tickets.get(req.body.token);
  if (
    b?.row?.group !== 'human' ||
    b.row.status !== 'rating' ||
    b.row.metrics?.valid + b.row.metrics?.invalid > 0
  )
    throw Error('Cannot repeat this session.');
  Object.assign(b.row, { status: 'pending', seconds: null, metrics: null, endReason: null });
  fs.rmSync(b.file, { force: true });
  study.save();
  boards.drop(b);
  res.json({ ok: true });
});
app.post('/api/human/edit', (req, res) => {
  const row = study.row(req.body.id),
    { rating, why, seconds } = req.body;
  if (
    row.group !== 'human' ||
    typeof why !== 'string' ||
    !why.trim() ||
    why.length > 2000 ||
    (seconds !== null && (!Number.isFinite(seconds) || seconds < 0))
  )
    throw Error('Identify a real human record, its source, and a valid duration.');
  if (row !== study.next(row.subject) && row.status !== 'complete')
    throw Error('Enter outstanding sessions in their assigned order.');
  const valid = validateRating(rating);
  study.data.audit.push({
    id: row.id,
    at: new Date().toISOString(),
    why,
    before: { rating: row.rating, seconds: row.seconds, status: row.status }
  });
  const b = leases.get(row.subject);
  if (b?.row.id === row.id) {
    boards.drop(b);
    leases.delete(row.subject);
  }
  row.seconds = seconds;
  row.enteredBy = 'administrator';
  study.complete(row, valid);
  res.json({ ok: true });
});
app.get('/board/:token/{*file}', (req, res) => forBoard(req.params.token).serve(req, res));
app.post('/api/practice/settings', async (req, res) => {
  const { model, effort } = req.body;
  if (
    !(await provider.status()).models.some(
      (m) => m.id === model && m.vision && m.efforts.includes(effort)
    )
  )
    throw Error('Unsupported model and effort.');
  practice.data.settings = { model, effort };
  practice.save();
  res.json({ ok: true });
});
app.post('/api/practice', async (req, res) => {
  const { game, version } = req.body;
  if (!Object.hasOwn(games, game) || !['original', 'modified'].includes(version))
    throw Error('Unknown game version.');
  if (rehearsal.active.size)
    throw Error('A practice browser is already running. Stop it before starting another.');
  const row = {
    id: randomUUID(),
    group: 'ai',
    subject: 'Practice',
    practice: true,
    game,
    version,
    status: 'pending',
    rating: null
  };
  practice.data.rows.push(row);
  practice.save();
  await rehearsal.schedule([row]);
  res.json({ id: row.id });
});
app.post('/api/ai/start', async (req, res) => {
  const { id, game, version } = req.body;
  const rows = id
    ? [study.row(id)]
    : study.data.rows.filter(
        (r) => r.group === 'ai' && (!game || r.game === game) && (!version || r.version === version)
      );
  await runner.schedule(
    id || !game
      ? rows
      : rows.filter((r) => r.status === 'pending' && !runner.queue.includes(r.id)).slice(0, 1)
  );
  res.json({ ok: true });
});
app.post('/api/ai/control', async (req, res) => {
  const { id, command } = req.body;
  const target = fleet(id);
  if (command === 'restart') {
    const row = target.study.row(id);
    if (row.status === 'complete') throw Error('A completed formal score cannot be rerun.');
    if (target.active.has(id)) {
      target.control(id, 'stop');
      while (target.active.has(id)) await new Promise((r) => setTimeout(r, 100));
    }
    await target.schedule([row]);
  } else target.control(id, command);
  res.json({ ok: true });
});
app.get('/api/ai/frame/:id', (req, res) => {
  const j = fleet(req.params.id).active.get(req.params.id);
  if (!j?.frame) return res.sendStatus(404);
  res.type('jpeg').send(j.frame);
});
function trialFolder(id) {
  const target = fleet(id).study,
    row = target.row(id);
  if (!row.attempt || row.group !== 'ai') throw Error('No AI attempt is available.');
  return path.join(target.directory, 'trials', row.attempt);
}
app.get('/api/trial/:id', (req, res) => {
  const file = path.join(trialFolder(req.params.id), 'events.jsonl');
  res.json(
    fs
      .readFileSync(file, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
  );
});
app.get('/api/trial/:id/frame/:file', (req, res) => {
  const { id, file } = req.params;
  if (!/^(final|view-\d+)\.jpg$/.test(file)) return res.sendStatus(404);
  res.sendFile(file, { root: trialFolder(id), dotfiles: 'allow' });
});
app.get('/api/live/:id', (req, res) => {
  const { id } = req.params,
    jobs = fleet(id).active;
  if (!jobs.has(id)) return res.sendStatus(404);
  res.set({ 'Content-Type': 'text/event-stream', Connection: 'keep-alive' });
  res.flushHeaders();
  let last, action;
  const timer = setInterval(() => {
    const j = jobs.get(id);
    if (!j) {
      res.write('event: finished\ndata: {}\n\n');
      res.end();
      clearInterval(timer);
      return;
    }
    if (j.frame && (last !== j.frame || action !== j.lastInput)) {
      last = j.frame;
      action = j.lastInput;
      res.write(
        'data: ' +
          JSON.stringify({
            image: 'data:image/jpeg;base64,' + last.toString('base64'),
            point: j.point,
            input: action
          }) +
          '\n\n'
      );
    }
  }, 160);
  req.on('close', () => clearInterval(timer));
});
app.get('/api/export/:format', async (req, res) => {
  const { rows } = study.data,
    a = analyze(rows);
  switch (req.params.format) {
    case 'csv':
      return res.attachment('gamehub-ratings.csv').send(csv(rows));
    case 'json':
      return res.attachment('gamehub-study.json').json(study.data);
    case 'svg':
      return res
        .attachment('gamehub-effects.svg')
        .type('svg')
        .send(chartSvg(a, req.query.metric || 'total'));
    case 'pdf': {
      const browser = await runner.browser(),
        page = await browser.newPage();
      try {
        await page.setContent(reportHtml(a, protocol.description));
        const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
        if (pdf.length >= 10000000) throw Error('Report exceeds the 10 MB limit.');
        return res.attachment('gamehub-study-report.pdf').send(pdf);
      } finally {
        await page.close();
      }
    }
    default:
      return res.sendStatus(404);
  }
});
app.post('/api/quit', (_req, res) => {
  res.json({ ok: true });
  setImmediate(close);
});
app.use('/icons', express.static('node_modules/lucide-static/icons'));
app.use('/fonts/sans', express.static('node_modules/@fontsource/dm-sans/files'));
app.use('/fonts/mono', express.static('node_modules/@fontsource/space-mono/files'));
app.use(express.static('web', { etag: false, maxAge: 0 }));
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  res.status(400).json({ error: err.message });
});
console.log('GameHub ' + (dev ? 'development' : 'formal study') + ' · ' + origin + ' · Ctrl+C to close');
if (!process.argv.includes('--no-open')) spawn('open', [origin], { stdio: 'ignore' }).unref();
let stopping = false;
async function close() {
  if (stopping) return;
  stopping = true;
  server.close();
  await Promise.all([runner.close(), rehearsal.close()]);
  await provider.close();
  for (let i = 0; (runner.active.size || rehearsal.active.size) && i < 100; i++)
    await new Promise((r) => setTimeout(r, 50));
  study.save();
  server.closeAllConnections();
  process.exit(0);
}
process.on('SIGINT', close);
process.on('SIGTERM', close);
