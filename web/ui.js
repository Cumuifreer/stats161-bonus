export const app = document.querySelector('#app'),
  dialog = document.querySelector('#modal');
export const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
export const icon = (name) =>
  `<i aria-hidden="true" class="icon" style="--icon:url('/icons/${name}.svg')"></i>`;
export const btn = (text, action, ico = '', cls = '', fields = '') =>
  `<button type="button" class="btn ${cls}" data-act="${action}" ${fields}>${ico ? icon(ico) : ''}${text}</button>`;
export const num = (v) => (Number.isFinite(v) ? Number(v.toFixed(2)) : '—');
export async function api(route, data) {
  const res = await fetch(
    '/api/' + route,
    data === undefined
      ? {}
      : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }
  );
  const out = await res.json();
  if (!res.ok) throw Error(out.error || 'Request failed.');
  return out;
}
let toastTimer;
export function toast(text) {
  const el = document.querySelector('#toast');
  el.textContent = text;
  el.className = 'show';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.className = ''), 5500);
}
export function modal(title, body, wide = false) {
  dialog.className = wide ? 'preview-dialog' : '';
  document.querySelector('#modal-body').innerHTML =
    `<div class="panelhead"><h2>${esc(title)}</h2>${btn('Close', 'close', 'x')}</div>${body}`;
  if (!dialog.open) dialog.showModal();
}
dialog.addEventListener('close', () => {
  document.querySelector('#modal-body').replaceChildren();
});
export function fitStage() {
  document.querySelectorAll('.stage').forEach((stage) => {
    const maxW = stage.closest('dialog') ? window.innerWidth - 95 : window.innerWidth - 32;
    const maxH = window.innerHeight - (stage.closest('dialog') ? 135 : 96);
    const scale = Math.min(1, maxW / 1000, maxH / 850);
    stage.style.width = 1000 * scale + 'px';
    stage.style.height = 850 * scale + 'px';
    stage.querySelector('iframe').style.transform = 'scale(' + scale + ')';
  });
}
window.addEventListener('resize', fitStage);
export const stage = (url) =>
  `<div class="stage"><iframe title="Game board" src="${esc(url)}"></iframe></div>`;
export function ratingForm(r = {}, admin = false) {
  const labels = {
    engagement: 'Engagement',
    functionality: 'Functionality',
    continue: 'Willingness to continue'
  };
  return `<form id="rating-form"><p class="notes">Use 1 for the lowest rating and 10 for the highest. Rate the experience you just had.</p><div class="ratinggrid">${Object.entries(
    labels
  )
    .map(
      ([k, v]) =>
        `<label class="field">${v}<input type="number" name="${k}" min="1" max="10" step="1" required value="${r[k] ?? ''}"></label>`
    )
    .join('')}</div><div class="notes" id="total">Total · — / 30</div>${[
    ['pros', 'Functionality · pros'],
    ['cons', 'Functionality · cons'],
    ['reason', 'What led to these ratings?']
  ]
    .map(
      ([key, label]) =>
        `<label class="field">${label}<textarea required name="${key}" maxlength="6000">${esc(r[key])}</textarea></label>`
    )
    .join(
      ''
    )}${admin ? '<label class="field">Recorded play time in seconds (leave blank if unknown)<input name="seconds" type="number" min="0" step="any"></label><label class="field">Source or reason for correction<input name="why" required maxlength="2000"></label>' : ''}<button class="btn primary" type="submit">${admin ? 'Save verified record' : 'Submit rating & continue'} ${icon('arrow-right')}</button></form>`;
}
document.addEventListener('input', (e) => {
  if (e.target.form?.id === 'rating-form') {
    const f = e.target.form;
    const v = ['engagement', 'functionality', 'continue'].map((k) => Number(f.elements[k].value));
    f.querySelector('#total').textContent =
      'Total · ' + (v.every((x) => x >= 1 && x <= 10) ? v.reduce((a, b) => a + b) : '—') + ' / 30';
  }
});
export function readRating(form) {
  const r = Object.fromEntries(new FormData(form));
  for (const k of ['engagement', 'functionality', 'continue']) r[k] = Number(r[k]);
  return r;
}
export const intro = (title, sub, right = '') =>
  `<div class="intro"><div><h1>${title}</h1><p>${sub}</p></div>${right}</div>`;
export const blank = (ico, title, txt) =>
  `<div class="blank">${icon(ico)}<h3>${title}</h3><p>${txt}</p></div>`;
export const total = (r) => (r ? r.engagement + r.functionality + r.continue : '—');
export const ver = (v) => (v === 'original' ? 'Original' : 'Modified');
