import jstat from 'jstat';

import { games, gameOrder } from './study.mjs';
export const metrics = ['engagement', 'functionality', 'continue', 'total'];
export const metricNames = {
  engagement: 'Engagement',
  functionality: 'Functionality',
  continue: 'Willingness to continue',
  total: 'Total score'
};

function hasScores(row) {
  return (
    row.status === 'complete' &&
    metrics.slice(0, 3).every((key) => {
      const score = row.rating?.[key];
      return Number.isInteger(score) && score >= 1 && score <= 10;
    })
  );
}

function score(row, key) {
  const rating = row.rating;
  return key === 'total' ? rating.engagement + rating.functionality + rating.continue : rating[key];
}

function mean(values) {
  return values.length ? values.reduce((sum, x) => sum + x, 0) / values.length : null;
}

function forMetrics(fn) {
  return Object.fromEntries(metrics.map((key) => [key, fn(key)]));
}

// Independent sample means enter each contrast with coefficients +1 or -1.
// A paired comparison contributes a single sample of within-person differences.
function contrast(samples, signs) {
  const ns = samples.map((sample) => sample.length);
  if (ns.includes(0)) return { value: null, ci: null, ns };
  const means = samples.map(mean);
  const value = means.reduce((sum, x, i) => sum + signs[i] * x, 0);
  if (ns.includes(1)) return { value, ci: null, ns };

  const components = samples.map(
    (sample, i) => sample.reduce((sum, x) => sum + (x - means[i]) ** 2, 0) / ((ns[i] - 1) * ns[i])
  );
  const variance = components.reduce((sum, v) => sum + v, 0);
  if (variance === 0) return { value, ci: null, ns };
  const df = variance ** 2 / components.reduce((sum, v, i) => sum + v ** 2 / (ns[i] - 1), 0);
  const margin = jstat.studentt.inv(0.975, df) * Math.sqrt(variance);
  return { value, ci: [value - margin, value + margin], ns };
}

function cell(rows) {
  return { n: rows.length, means: forMetrics((key) => mean(rows.map((row) => score(row, key)))) };
}

function compare(human, ai) {
  if (human === null || ai === null) return null;
  const direction = (x) => (Math.abs(x) < 1e-10 ? 0 : Math.sign(x));
  const h = direction(human),
    a = direction(ai);
  if (h === 0 && a === 0) return 'both tied';
  if (h === 0 || a === 0) return 'one tied';
  return h === a ? 'same direction' : 'opposite directions';
}

function analyzeGame(id, rows) {
  const select = (group, version) =>
    rows.filter((row) => row.group === group && row.version === version);
  const versions = Object.fromEntries(
    ['original', 'modified'].map((version) => [
      version,
      { human: cell(select('human', version)), ai: cell(select('ai', version)) }
    ])
  );

  const modified = new Map(select('human', 'modified').map((row) => [row.subject, row]));
  const pairs = select('human', 'original')
    .filter((row) => modified.has(row.subject))
    .map((original) => ({ original, modified: modified.get(original.subject) }));
  const effects = { human: {}, ai: {}, gap: {} };
  const order = { originalFirst: {}, modifiedFirst: {}, difference: {} };
  const agreement = {};
  for (const key of metrics) {
    const pairedChange = (pair) => score(pair.modified, key) - score(pair.original, key);
    const differences = pairs.map(pairedChange);
    const originalFirst = pairs.filter((pair) => pair.original.within === 1).map(pairedChange);
    const modifiedFirst = pairs.filter((pair) => pair.modified.within === 1).map(pairedChange);
    const aiM = select('ai', 'modified').map((row) => score(row, key));
    const aiO = select('ai', 'original').map((row) => score(row, key));
    effects.human[key] = contrast([differences], [1]);
    effects.ai[key] = contrast([aiM, aiO], [1, -1]);
    effects.gap[key] = contrast([differences, aiM, aiO], [1, -1, 1]);
    order.originalFirst[key] = contrast([originalFirst], [1]);
    order.modifiedFirst[key] = contrast([modifiedFirst], [1]);
    order.difference[key] = contrast([originalFirst, modifiedFirst], [1, -1]);
    agreement[key] = compare(effects.human[key].value, effects.ai[key].value);
  }
  return { id, name: games[id].name, versions, effects, order, agreement };
}

export function analyze(rows) {
  const complete = rows.filter(hasScores);
  const count = (group) => complete.filter((row) => row.group === group).length;
  const ai = complete.filter((row) => row.group === 'ai');
  const attempts = ai
    .filter((row) => Number.isFinite(row.metrics?.valid) && Number.isFinite(row.metrics?.invalid))
    .map((row) => row.metrics.valid + row.metrics.invalid);
  const times = ai.map((row) => row.seconds).filter(Number.isFinite);
  const exposure = {
    ai: { attempts: mean(attempts), counted: attempts.length, seconds: mean(times), timed: times.length }
  };
  const models = [
    ...new Set(
      complete
        .filter((row) => row.group === 'ai' && row.model)
        .map((row) => [row.model, row.effort].filter(Boolean).join(' / '))
    )
  ].sort();
  return {
    progress: {
      human: { complete: count('human'), target: 48 },
      ai: { complete: count('ai'), target: 40 }
    },
    models,
    exposure,
    games: gameOrder.map((id) =>
      analyzeGame(
        id,
        complete.filter((row) => row.game === id)
      )
    )
  };
}

function csvField(value) {
  if (value === null || value === undefined) return '';
  let text = String(value);
  // Preserve raw comments in JSON. A text prefix prevents spreadsheet apps from
  // interpreting an untrusted comment as a formula when the CSV is opened.
  if (typeof value === 'string' && /^[\s]*[=+@-]|^[\t\r\n]/.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}

export function ratingRows(rows) {
  return rows.map(({ enteredBy, ...record }) => record);
}

export function csv(rows) {
  const hasAi = rows.some((row) => row.group === 'ai');
  const hasHuman = rows.some((row) => row.group === 'human');
  const fields = [
    'id',
    'group',
    'game',
    'version',
    'subject',
    'position',
    'within',
    'trial',
    'status',
    ...(hasAi ? ['seconds'] : []),
    'engagement',
    'functionality',
    'continue',
    'total',
    'pros',
    'cons',
    'reason',
    'model',
    'effort',
    'calls',
    ...(hasAi ? ['endReason'] : []),
    'completed',
    ...(hasAi ? ['metrics'] : [])
  ];
  const records = rows.map((row) => {
    const data = {
      ...row,
      ...row.rating,
      seconds: row.group === 'ai' ? row.seconds : null,
      endReason: row.group === 'ai' ? row.endReason : null,
      total: hasScores(row) ? score(row, 'total') : null,
      metrics: row.group === 'ai' && row.metrics ? JSON.stringify(row.metrics) : null
    };
    return fields.map((key) => csvField(data[key])).join(',');
  });
  const headers = fields.map((key) => hasHuman && key === 'seconds' ? 'ai_seconds' : key);
  return [headers.join(','), ...records].join('\r\n') + '\r\n';
}
