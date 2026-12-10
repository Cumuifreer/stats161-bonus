import { api, esc, icon, num, intro, total, ver, btn, statusLabel } from './ui.js';
const dims = {
  total: 'Total score',
  engagement: 'Engagement',
  functionality: 'Functionality',
  continue: 'Willingness to continue'
};
export let dimension = 'total';
export function setDimension(k) {
  if (k in dims) dimension = k;
}
const interval = (v) => (v.ci ? `${num(v.ci[0])} to ${num(v.ci[1])}` : '—');
export async function results(s) {
  const a = await api('results'),
    k = dimension;
  const dl = (type, label) =>
    `<a class="smallbtn" href="/api/export/${type}${type === 'svg' ? '?metric=' + k : ''}" download>${icon('download')}${label}</a>`;
  const tab = (head, rows) =>
    `<div class="tblwrap"><table><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
  const tr = (cells) => '<tr>' + cells.map((c) => '<td>' + c + '</td>').join('') + '</tr>';
  return (
    intro(
      'Results',
      'Ratings and comparisons update as each session is saved.',
      `<div class="actions">${dl('csv', 'CSV')}${dl('json', 'JSON')}${dl('pdf', 'English PDF')}</div>`
    ) +
    `<div class="metrics">${[
      ['users', 'Human ratings', a.progress.human.complete + ' / 48'],
      ['bot', 'AI ratings', a.progress.ai.complete + ' / 40'],
      ['activity', 'AI mean attempts', num(a.exposure.ai.attempts)],
      ['clock', 'AI mean time', num(a.exposure.ai.seconds) + ' s']
    ]
      .map(
        ([i, n, v]) =>
          `<div class="stat"><div class="badgeicon">${icon(i)}</div><div><b>${v}</b><small>${n}</small></div></div>`
      )
      .join('')}</div>
 <div class="panel"><div class="panelhead"><h2>Change in ratings</h2><div class="actions"><select id="dimension" aria-label="Rating dimension">${Object.entries(
   dims
 )
   .map(([id, n]) => `<option value="${id}" ${id === k ? 'selected' : ''}>${n}</option>`)
   .join(
     ''
   )}</select>${dl('svg', 'Chart')}</div></div><div class="chart"><img src="/api/export/svg?metric=${k}&t=${a.progress.ai.complete + a.progress.human.complete}" alt="Modified minus original scores with 95% confidence intervals"></div><p>Points show modified minus original. Bars show 95% t intervals where estimable. Small samples can produce wide intervals.</p></div>
 <div class="panel"><div class="panelhead"><h2>Mean ratings by version</h2></div>${tab(
   ['Game', 'Version', 'Group', 'n', 'Engagement', 'Functionality', 'Continue', 'Total / 30'],
   a.games.flatMap((g) =>
     ['original', 'modified'].flatMap((v) =>
       ['human', 'ai'].map((t) => {
         const c = g.versions[v][t];
         return tr([
           g.name,
           ver(v),
           t === 'ai' ? 'AI' : 'Human',
           c.n,
           ...['engagement', 'functionality', 'continue', 'total'].map((d) => num(c.means[d]))
         ]);
       })
     )
   )
 )}</div>
 <div class="panel"><h2>Human–AI comparison</h2><p>${dims[k]} · Human changes use completed pairs. AI changes use independent trials.</p>${tab(
   ['Game', 'Human Δ [95% CI]', 'AI Δ [95% CI]', 'Human Δ − AI Δ [95% CI]', 'Direction'],
   a.games.map((g) =>
     tr([
       g.name,
       ...['human', 'ai', 'gap'].map(
         (t) => num(g.effects[t][k].value) + ' [' + interval(g.effects[t][k]) + ']'
       ),
       g.agreement[k] || '—'
     ])
   )
 )}</div>
 <div class="panel"><h2>Playing order</h2><p>Mean within-person change by which version was played first. The order contrast is original-first minus modified-first.</p>${tab(
   ['Game', 'Original-first Δ (pairs)', 'Modified-first Δ (pairs)', 'Order contrast', '95% CI'],
   a.games.map((g) =>
     tr([
       g.name,
       ...['originalFirst', 'modifiedFirst'].map(
         (t) => num(g.order[t][k].value) + ' (' + g.order[t][k].ns[0] + ')'
       ),
       num(g.order.difference[k].value),
       interval(g.order.difference[k])
     ])
   )
 )}</div>
 <div class="panel"><details open><summary>Raw session records · ${s.rows.length} assigned</summary>${tab(
   ['Player / trial', 'Game', 'Version', 'Order', 'Status', 'AI seconds', 'Total', 'Feedback'],
   s.rows.map((r) =>
     tr([
       esc(r.subject),
       s.games[r.game].name,
       ver(r.version),
       r.position ?? '—',
       statusLabel(r.status),
       r.group === 'ai' ? num(r.seconds) : '—',
       total(r.rating),
       r.rating ? btn('View', 'feedback', '', '', `data-id="${r.id}"`) : '—'
     ])
   )
 )}</details></div>`
  );
}
