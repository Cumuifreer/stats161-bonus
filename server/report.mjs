import { metrics, metricNames } from './analysis.mjs';
import { protocol } from './study.mjs';

const xml = (text) =>
  String(text).replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]
  );
const fixed = (value) => (value === null ? '—' : Number(value.toFixed(1)).toFixed(1));
const signed = (value) => (value === null ? '—' : (value > 0 ? '+' : '') + fixed(value));
const ink = { human: '#007a72', ai: '#82549e' };

export function chartSvg(analysis, metric = 'total') {
  if (!metrics.includes(metric)) throw new Error('Unknown rating dimension');
  const games = analysis.games;
  const estimates = games.flatMap((game) => ['human', 'ai'].map((group) => game.effects[group][metric]));
  const numbers = estimates.flatMap((est) => est.ci || (est.value === null ? [] : [est.value]));
  const largest = Math.max(metric === 'total' ? 6 : 2, ...numbers.map(Math.abs));
  const scale = 10 ** Math.floor(Math.log10(largest / 2));
  const step = [1, 2, 2.5, 5, 10].find((d) => d * scale >= largest / 2) * scale;
  const left = 148,
    right = 653,
    mid = (left + right) / 2;
  const x = (value) => mid + (value * (right - left)) / (4 * step);
  const cols = Array.from({ length: 5 }, (_, i) => {
    const t = step * (i - 2);
    return `<line x1="${x(t)}" x2="${x(t)}" y1="78" y2="276" stroke="${t === 0 ? '#778080' : '#dfE5e4'}" stroke-dasharray="${t === 0 ? '4 4' : '0'}"/><text x="${x(t)}" y="298" text-anchor="middle">${t > 0 ? '+' : ''}${t}</text>`;
  }).join('');
  const rows = games
    .map((game, index) => {
      const y = 100 + index * 49;
      let row = `<text x="16" y="${y + 4}" font-weight="650" fill="#223331">${xml(game.name)}</text>`;
      for (const [g, group] of ['human', 'ai'].entries()) {
        const { value, ci } = game.effects[group][metric];
        const cy = y + (g ? 6 : -6);
        if (value === null) continue;
        if (ci) {
          row += `<path d="M ${x(ci[0])} ${cy} H ${x(ci[1])} M ${x(ci[0])} ${cy - 4} v 8 M ${x(ci[1])} ${cy - 4} v 8" fill="none" stroke="${ink[group]}" stroke-width="1.8"/>`;
        }
        const title = `<title>${xml(game.name)} · ${group} · ${signed(value)}${ci ? ' (' + ci.map(signed).join(', ') + ')' : ''}</title>`;
        row += g
          ? `<rect x="${x(value) - 4}" y="${cy - 4}" width="8" height="8" fill="${ink[group]}">${title}</rect>`
          : `<circle cx="${x(value)}" cy="${cy}" r="4.5" fill="${ink[group]}">${title}</circle>`;
      }
      return row;
    })
    .join('');
  const caption = numbers.length
    ? 'Bars show approximate 95% confidence intervals when estimable.'
    : 'Waiting for completed version comparisons.';
  return `<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${xml(metricNames[metric])} change by game" width="700" height="335" viewBox="0 0 700 335">
  <title>${xml(metricNames[metric])} change after modification</title><desc>Modified minus original in rating points. Human estimates use complete pairs. AI estimates use independent trials. ${caption}</desc>
  <rect width="700" height="335" rx="12" fill="#fff"/><g font-family="system-ui, sans-serif" fill="#425552" font-size="13">
  <text x="16" y="26" font-weight="700" fill="#223331" font-size="19">${xml(metricNames[metric])} change</text>
  <text x="16" y="50">Modified minus original · rating points</text>
  <circle cx="510" cy="23" r="5" fill="${ink.human}"/><text x="522" y="28">Human</text>
  <rect x="596" y="18" width="9" height="9" fill="${ink.ai}"/><text x="612" y="28">AI</text>
  ${cols}${rows}<text x="16" y="324" font-size="12">${caption}</text></g></svg>`;
}

const modifications = {
  water: [
    'Mystery Water',
    'Each tube initially shows only its top color. Pouring exposes layers, and each revealed layer remains identifiable. The deal, legal pours and win condition are shared.'
  ],
  gems: [
    'Bomb Gems',
    'A four-gem match creates a bomb. Matching the bomb clears its surrounding 3 × 3 area with visual feedback. Ordinary matches, refill rules and the move budget are shared.'
  ],
  2048: [
    'Visual Merge Example',
    'The instructions illustrate a left move from 2, 2, 4, empty to 4, 4, empty, empty before the new tile appears. The example explains the once-per-move merge rule.'
  ],
  retro: [
    'Deadlock Warning',
    'A push into a non-goal corner formed by perpendicular walls triggers a warning and an Undo reminder. The player chooses whether to undo.'
  ]
};

const css = `
  @page { size: Letter; margin: 0.56in 0.65in 0.53in; }
  * { box-sizing: border-box; } html { color: #19332e; } body { margin: 0; font: 10pt/1.42 -apple-system,BlinkMacSystemFont,"Helvetica Neue",Arial,sans-serif; }
  header { display: flex; justify-content: space-between; border-bottom: 1px solid #99ada7; padding-bottom: 7px; margin-bottom: 18px; color: #426055; letter-spacing: .03em; font-size: 8.2pt; font-weight: 650; }
  section { break-after: page; } section:last-child { break-after: auto; }
  h1, h2, h3, p, table, figure { margin: 0; } h1,h2 { font-family: Georgia,"Times New Roman",serif; font-weight: 500; line-height: 1.04; letter-spacing: -.045em; }
  h1 { font-size: 36pt; max-width: 550px; margin: 14px 0 13px; } h2 { font-size: 25pt; margin-bottom: 12px; }
  h3 { font-size: 12pt; margin: 16px 0 4px; } p + p { margin-top: 5px; }
  small, .note { font-size: 8.5pt; color: #436057; } .intro { font-size: 13pt; color: #36574d; margin-bottom: 16px; }
  table { border-collapse: collapse; width: 100%; margin-top: 7px; font-variant-numeric: tabular-nums; } th,td { vertical-align: top; text-align: left; padding: 5px 7px; border-bottom: 1px solid #d8e0dc; } th { color: #345b4d; background: #eef3ef; font-weight: 650; } .numeric td:not(:first-child), .numeric th:not(:first-child) { text-align: right; } .nowrap { white-space: nowrap; }
  .mods td:first-child { width: 23%; font-weight: 650; } .mods td { padding: 8px 7px; } .mods small { display:block; }
  .means {font-size:9pt;} .means th,.means td {padding:3.5px 6px;} .means td:nth-child(2), .means th:nth-child(2), .effects td:nth-child(2), .effects th:nth-child(2) {text-align:left;} .effects {font-size:8.6pt;} .effects th,.effects td {padding:5px 5px;} .groupstart td {border-top:1px solid #8ea39a;}
  figure { margin: 10px 0 3px; } figure svg {display:block;width:100%;height:auto;max-height:245px;}
  .sample {display:flex;gap:30px;padding:10px 0;border-top:1px solid #9ab2a5;border-bottom:1px solid #9ab2a5;margin:8px 0 13px;}
  .sample b {font-size:16pt; font-weight:550; margin-right:5px;}
  .accent { color:#006c60; } .order{font-size:9pt;} .order td,.order th{padding:6px;} ul { padding-left:18px;margin:5px 0; } li+li {margin-top:4px;}
  a {color:#245a4a;} .conclusions p { margin-top:7px; } @media screen {body{max-width:825px;margin:25px auto;padding:15px;}section {margin:0 0 42px;}}
`;

function interval(estimate) {
  if (estimate.value === null) return '—';
  const limits = estimate.ci?.map(signed).join(', ');
  return signed(estimate.value) + (limits ? ' [' + limits + ']' : '');
}

function header(title, page) {
  return `<header><span>GameHub · UCLA STAT 161</span><span>${title} · ${page} / 4</span></header>`;
}

function gameConclusion(game) {
  const human = game.effects.human.total.value,
    ai = game.effects.ai.total.value;
  if (human === null && ai === null) return 'Both version comparisons are pending.';
  const direction = (value) =>
    value === null
      ? 'awaits data'
      : value === 0
        ? 'is tied'
        : value > 0
          ? 'favors the modification'
          : 'favors the original';
  const gap = game.effects.gap.total.value;
  return `The paired human mean ${direction(human)}${human === null ? '' : ' (' + signed(human) + ')'}. The AI mean ${direction(ai)}${ai === null ? '' : ' (' + signed(ai) + ')'}. ${gap === null ? 'The between-group comparison awaits both estimates.' : 'The human change minus the AI change is ' + signed(gap) + ' points.'}`;
}

export function reportHtml(analysis, protocolText = protocol.description) {
  const { games, progress } = analysis;
  const full =
    progress.human.complete === progress.human.target && progress.ai.complete === progress.ai.target;
  const tableMods = games
    .map(
      (game) =>
        `<tr><td>${game.name}<small>${modifications[game.id][0]}</small></td><td>${modifications[game.id][1]}</td></tr>`
    )
    .join('');
  const tableMeans = games
    .flatMap((game) =>
      ['human', 'ai'].flatMap((group) =>
        ['original', 'modified'].map((version, i) => {
          const cell = game.versions[version][group];
          return `<tr class="${group === 'human' && !i ? 'groupstart' : ''}"><td>${!i && group === 'human' ? game.name : ''}</td><td>${group === 'ai' ? 'AI' : 'Human'} · ${version}</td><td>${cell.n}</td>${metrics.map((key) => '<td>' + fixed(cell.means[key]) + '</td>').join('')}</tr>`;
        })
      )
    )
    .join('');
  const tableEffects = games
    .flatMap((game) =>
      metrics.map(
        (key, i) =>
          `<tr class="${!i ? 'groupstart' : ''}"><td>${!i ? game.name : ''}</td><td>${key === 'continue' ? 'Continue' : metricNames[key]}</td>${['human', 'ai', 'gap'].map((group) => '<td class="nowrap">' + interval(game.effects[group][key]) + '</td>').join('')}</tr>`
      )
    )
    .join('');
  const tableOrder = games
    .map((game) => {
      const { originalFirst, modifiedFirst, difference } = game.order;
      return `<tr><td>${game.name}</td><td>${originalFirst.total.ns[0]} / ${modifiedFirst.total.ns[0]}</td><td>${signed(originalFirst.total.value)}</td><td>${signed(modifiedFirst.total.value)}</td><td>${interval(difference.total)}</td></tr>`;
    })
    .join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>AI agents as playtesters</title><style>${css}</style></head><body>
  <section>${header('Study design', 1)}
  <h1>AI agents as playtesters</h1><p class="intro">Can AI agents understand human gameplay experiences beyond simply solving games efficiently?</p>
  <div class="sample"><span><b>${progress.human.complete} / ${progress.human.target}</b> human ratings</span><span><b>${progress.ai.complete} / ${progress.ai.target}</b> AI ratings</span></div>
  <p><strong>${full ? 'Completed sample.' : 'Interim report.'}</strong> ${full ? 'Every planned rating is available.' : 'All estimates use the completed ratings available at export.'} The primary comparison is the change in total rating between each game’s two versions. Component ratings show which aspects of the experience changed.</p>
  <h3>Four game modifications</h3><table class="mods"><thead><tr><th>Game and modification</th><th>Design change</th></tr></thead><tbody>${tableMods}</tbody></table>
  <h3>Participants and procedure</h3>
  <p>The design calls for six other players with no prior exposure to either version. Each plays both versions of all four games. For each game, random assignment puts three players in each version order. Participants see a neutral session screen and rate each experience before moving on.</p>
  <p>The AI design calls for five independent sessions per game version. Each run starts with a fresh browser and model context. The agent observes screenshots and operates the game with the available controls. The prompt withholds version identity, study hypotheses and earlier ratings.</p>
  ${protocolText ? '<p>' + xml(protocolText) + '</p>' : ''}
  <p><strong>Model and reasoning effort.</strong> ${analysis.models.length ? xml(analysis.models.join(', ')) : 'No completed model run has supplied a configuration.'}</p>
  </section>
  <section>${header('Observed ratings', 2)}<h2>Ratings by game and version</h2>
  <p>Engagement, functionality and willingness to continue each range from 1 to 10. The total is their sum, from 3 to 30. The functionality rating is accompanied by written pros and cons in the raw records.</p>
  <table class="numeric means"><thead><tr><th>Game</th><th>Group · version</th><th>n</th><th>Engagement</th><th>Functionality</th><th>Continue</th><th>Total</th></tr></thead><tbody>${tableMeans}</tbody></table>
  <p class="note">Cell means use every completed rating for that group and version. An em dash indicates unavailable data. Incomplete human pairs can contribute to a cell mean.</p>
  <figure>${chartSvg(analysis)}</figure>
  <h3>Exposure during completed sessions</h3><p>${['human', 'ai']
    .map((group) => {
      const exp = analysis.exposure[group];
      return (
        (group === 'ai' ? 'AI' : 'Human') +
        ' sessions averaged ' +
        fixed(exp.seconds) +
        ' active seconds (n = ' +
        exp.timed +
        ') and ' +
        fixed(exp.attempts) +
        ' attempted moves (n = ' +
        exp.counted +
        ').'
      );
    })
    .join(' ')}</p></section>
  <section>${header('Human–AI comparison', 3)}<h2>Response to each modification</h2>
  <p>Positive changes favor the modified version. The gap is the human change minus the AI change. Brackets give approximate 95% confidence intervals in rating points.</p>
  <table class="numeric effects"><thead><tr><th>Game</th><th>Measure</th><th>Human change</th><th>AI change</th><th>Human–AI gap</th></tr></thead><tbody>${tableEffects}</tbody></table>
  <div class="conclusions"><h3>Direction and magnitude of total-score changes</h3>${games.map((game) => '<p><strong>' + game.name + '.</strong> ' + gameConclusion(game) + '</p>').join('')}</div>
  </section>
  <section>${header('Order and interpretation', 4)}<h2>Order effects and limitations</h2>
  <p>The two columns below show mean within-player changes in total rating, modified minus original, split by which version was played first. The final column compares these means. The order groups can differ through carryover, practice, fatigue and chance.</p>
  <table class="numeric order"><thead><tr><th>Game</th><th>Pairs O / M first</th><th>Original first</th><th>Modified first</th><th>Difference [95% CI]</th></tr></thead><tbody>${tableOrder}</tbody></table>
  <h3>Estimation</h3>
  <p>For humans, each complete pair contributes one modified-minus-original difference. A Student t interval uses the variation between those differences. AI trial numbers identify independent runs within each version. Their comparison uses two independent sample means and a Welch interval.</p>
  <p>The group gap combines variation in human paired differences with variation in each independent AI version group. The interval combines their variance estimates using Welch–Satterthwaite degrees of freedom. The order-group comparison uses the same two-sample calculation as the AI comparison.</p>
  <p>Estimates appear as soon as the necessary groups have observations. Intervals require at least two observations in every component and positive estimated sampling variance. A point estimate without brackets has insufficient information for a displayed interval.</p>
  <h3>Scope of the comparison</h3>
  <ul><li>Six volunteer players and five model sessions per version offer limited precision. Repeated sessions of one model represent variation in that setup, while human variability includes differences between players.</li>
  <li>The same human plays both versions. Balanced order limits systematic order imbalance in the full sample, while partial samples and learning between versions can influence observed changes.</li>
  <li>Short sessions sample early play. A player may never encounter a particular mechanic. Input speed, prior puzzle knowledge and the screenshot interface can affect what is experienced.</li>
  <li>Ratings are bounded ordinal scales. Means, totals and t intervals treat point differences as comparable. Intervals are approximate, pointwise and unadjusted across games and dimensions. Small-sample intervals can extend outside attainable score ranges.</li></ul>
  <h3>Reproduction</h3><p>Use the repository README, saved anonymous order assignments, raw ratings, trial logs and versioned agent prompt to reconstruct this report. The dashboard and this export use the same analysis code.</p>
  </section></body></html>`;
}
