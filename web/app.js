import {
  app,
  dialog,
  esc,
  icon,
  btn,
  num,
  api,
  toast,
  modal,
  fitStage,
  stage,
  ratingForm,
  readRating,
  intro,
  blank,
  total,
  ver
} from './ui.js';
import { participant, participantAction, clearSession } from './session.js';
import { results, setDimension } from './results.js';
const sections = {
  library: ['Game Library', 'layout-grid'],
  ai: ['AI Playtester', 'bot'],
  human: ['Human Study', 'users'],
  results: ['Results', 'chart-no-axes-combined'],
  settings: ['Settings', 'sliders-horizontal']
};
const people = Array.from({ length: 6 }, (_, i) => 'P0' + (i + 1));
let stream,
  streamID = '',
  resultsRevision = '';
let state,
  screen = 'library',
  filter = 'all',
  editing = '',
  loadedAccount = null,
  renderID = 0,
  watchID = '';
const fields = (g, v) => `data-game="${g}" data-version="${v}"`;
const label = (r) => `${state.games[r.game].name} · ${ver(r.version)} · ${r.subject}`;
const row = (id) => state.rows.find((r) => r.id === id) || state.practiceRows?.find((r) => r.id === id);
const shell = (page) =>
  `<aside class="side"><a class="brand" href="#library"><span class="brandmark">${icon('flask-conical')}</span><span>GameHub<small class="brand-sub">PLAYTESTING LAB</small></span></a><nav class="nav" aria-label="Workspace">${Object.entries(
    sections
  )
    .map(
      ([k, [n, i]]) =>
        `<a href="#${k}" class="${page === k ? 'active' : ''}" ${page === k ? 'aria-current="page"' : ''}>${icon(i)}<span>${n}</span></a>`
    )
    .join(
      ''
    )}</nav><div class="sidefooter">${icon('monitor')}<div>Local workspace<small>UCLA · STAT 161</small></div></div></aside><main class="main"><div class="top"><span class="crumb">${icon('panels-top-left')} Workspace ${icon('chevron-right')} <b>${sections[page][0]}</b></span><span class="pill"><i class="dot"></i>${state.dev ? 'Development sandbox' : 'Local study'}</span></div><section class="content" id="content"></section></main>`;
function metrics() {
  const finished = (t) => state.rows.filter((r) => r.group === t && r.status === 'complete').length;
  return (
    '<div class="metrics">' +
    [
      ['gamepad-2', 'Games', '4'],
      ['git-branch', 'Playable versions', '8'],
      ['users', 'Human sessions', finished('human') + ' / 48'],
      ['bot', 'AI trials', finished('ai') + ' / 40']
    ]
      .map(
        ([i, s, n]) =>
          `<div class="stat"><div class="badgeicon">${icon(i)}</div><div><b>${n}</b><small>${s}</small></div></div>`
      )
      .join('') +
    '</div>'
  );
}
function library() {
  return (
    `<div class="kicker">${icon('flask-conical')} Playtesting laboratory</div>` +
    intro(
      'Game library',
      'Launch a game, compare its two builds, or send an independent AI playtester.'
    ) +
    metrics() +
    `<div class="sectionbar"><h2>Game collection</h2><div class="filters" role="group" aria-label="Filter versions">${[
      ['all', 'All versions'],
      ['original', 'Original'],
      ['modified', 'Modified']
    ]
      .map(
        ([v, t]) =>
          `<button data-act="filter" data-value="${v}" class="${filter === v ? 'on' : ''}">${t}</button>`
      )
      .join('')}</div></div><div class="cards">${state.gameOrder
      .map((g) => {
        const game = state.games[g];
        return `<article class="card"><div class="cover"><img src="/art/${g}.webp" alt=""><span class="genre">${game.genre}</span></div><div class="cardbody"><h2>${game.name}</h2><p>${game.detail}</p>${[
          'original',
          'modified'
        ]
          .filter((v) => filter === 'all' || v === filter)
          .map(
            (v) =>
              `<div class="version"><div class="kind">${icon(v === 'original' ? 'circle' : 'git-branch')}${ver(v)} ${v === 'modified' ? `<em>${game.change}</em>` : ''}</div><div class="actions"><button class="smallbtn" data-act="preview" ${fields(g, v)}>${icon('play')} Play</button><button class="smallbtn primary" data-act="ai-one" ${fields(g, v)}>${icon('bot')} AI Play</button></div></div>`
          )
          .join('')}</div></article>`;
      })
      .join('')}</div>`
  );
}
function human() {
  return (
    intro('Human study', 'Six participants, eight sessions each. Select a profile to begin or resume.') +
    `<div class="people">${people
      .map((p, i) => {
        const rs = state.rows.filter((r) => r.subject === p),
          n = rs.filter((r) => r.status === 'complete').length;
        return `<article class="person"><div class="panelhead"><div class="avatar" style="background:${['#dfeaca', '#e0dfef', '#f1e3d1', '#d7e9e6', '#eadde4', '#e3e5cf'][i]}">${icon('user-round')}</div><span class="tiny">${n}/8 complete</span></div><h3>${p}</h3><p>${n === 8 ? 'Completed' : n || rs.some((r) => r.status !== 'pending') ? 'Study in progress' : 'Ready to begin'}</p><div class="meter"><i style="width:${(n / 8) * 100}%"></i></div>${btn(n === 8 ? 'Review sessions' : 'Open profile', 'profile', 'arrow-right', '', `data-subject="${p}"`)}</article>`;
      })
      .join('')}</div>
 <div class="panel"><details><summary>Recruitment & study protocol</summary><p>Recruit six other players who have never played either version. Check eligibility before the first session. Names are entered privately under Settings.</p><p>${state.protocol.description}</p><p>Each game has three participants assigned to each starting version. Assignments are saved locally. During handoff, give the participant only the session screen.</p></details></div>`
  );
}
function profile(p) {
  const rs = state.rows.filter((r) => r.subject === p),
    next = rs.find((r) => r.status !== 'complete');
  modal(
    'Participant ' + p,
    `<p>${rs.filter((r) => r.status === 'complete').length} of 8 sessions completed. Each session begins on the opening board and ends after 12 attempts, two minutes, or the board ending. Use the mouse or keyboard to play manually.</p>${next ? `<p class="field">Next · ${state.games[next.game].name} · Session ${next.position}</p>${btn(next.status === 'rating' ? 'Resume rating' : 'Enter participant session', 'enter', 'play', 'primary', `data-subject="${p}"`)}` : ''}<div class="panel"><details><summary>Administrator · verified records</summary><p>Enter or correct feedback from a real play session.</p><div class="tblwrap"><table><tbody>${rs.map((r) => `<tr><td>${r.position}</td><td>${state.games[r.game].name}</td><td>${r.status}</td><td>${r.status === 'complete' || r === next ? btn('Edit', 'edit', 'pencil', '', `data-id="${r.id}"`) : ''}</td></tr>`).join('')}</tbody></table></div></details></div>`
  );
}
function edit(id) {
  const r = row(id);
  editing = id;
  modal(
    'Verified record · ' + r.subject,
    `<p>${state.games[r.game].name} · ${ver(r.version)} · Session ${r.position}</p>${ratingForm(r.rating || {}, true)}`
  );
  const form = dialog.querySelector('form');
  form.elements.seconds.value = r.seconds ?? '';
  form.onsubmit = async (e) => {
    e.preventDefault();
    const data = readRating(form);
    try {
      await api('human/edit', {
        id: editing,
        rating: data,
        seconds: data.seconds === '' ? null : Number(data.seconds),
        why: data.why
      });
      dialog.close();
      await render();
      toast('Verified record saved.');
    } catch (err) {
      toast(err.message);
    }
  };
}
function live(jobs) {
  const j = jobs.find((j) => j.id === watchID) || jobs[0];
  if (!j)
    return blank(
      'monitor-play',
      'No active browser',
      'Start a trial from the game library or run the remaining batch.'
    );
  watchID = j.id;
  const r = row(j.id),
    m = r.metrics || {},
    i = j.input;
  return `<div class="panelhead"><select id="watch" aria-label="Watch active trial">${jobs.map((k) => `<option value="${k.id}" ${k.id === j.id ? 'selected' : ''}>${label(row(k.id))}</option>`).join('')}</select><span class="pill"><i class="dot"></i>${j.state}</span></div><div class="monitor"><div class="viewer"><img id="stream" data-job="${j.id}" alt="Live game viewport">${j.point ? `<i class="pointer" style="left:${j.point.x / 10}%;top:${j.point.y / 8.5}%"></i>` : ''}</div><div><h3>Session activity</h3><p>${num(r.seconds)} s · ${j.calls} calls · ${(m.valid || 0) + (m.invalid || 0)} attempts</p><p id="live-input">Last input · ${i ? esc(i.kind === 'key' ? i.key : i.kind === 'click' ? `click (${i.x}, ${i.y})` : 'scroll') : 'waiting'}</p><div class="feed">${j.log
    .filter((e) => ['decision', 'input', 'start', 'observe'].includes(e.event))
    .reverse()
    .map(
      (e) =>
        `<p><time>${new Date(e.time).toLocaleTimeString()}</time>${esc(e.note || (e.action?.kind === 'key' ? e.action.key : e.action?.kind) || e.event)}</p>`
    )
    .join(
      ''
    )}</div></div></div><div class="actions" style="margin-top:12px">${['paused', 'playing', 'starting'].includes(j.state) ? btn(j.state === 'paused' ? 'Resume' : 'Pause', 'ai-ctrl', j.state === 'paused' ? 'play' : 'pause', '', `data-command="${j.state === 'paused' ? 'resume' : 'pause'}" data-id="${j.id}"`) : ''}${btn('Stop', 'ai-ctrl', 'square', '', `data-command="stop" data-id="${j.id}"`)}${btn('Restart', 'ai-ctrl', 'rotate-ccw', '', `data-command="restart" data-id="${j.id}"`)}</div>`;
}
function ai() {
  const demos = (state.practiceRows || []).filter((r) => r.status === 'complete').reverse();
  const rows = state.rows.filter((r) => r.group === 'ai'),
    complete = rows.filter((r) => r.status === 'complete').length;
  return (
    intro(
      'AI playtester',
      'Observe independent screenshot-based trials and their decisions.',
      btn('Run remaining trials', 'batch', 'play', 'primary')
    ) +
    `<div class="metrics">${[
      ['cpu', 'Model', state.settings.model],
      ['brain', 'Reasoning', state.settings.effort],
      ['list-video', 'Queued', state.runner.queue.length],
      ['circle-check', 'Completed', complete + ' / 40']
    ]
      .map(
        ([i, n, v]) =>
          `<div class="stat"><div class="badgeicon">${icon(i)}</div><div><b style="font-size:18px">${esc(v)}</b><small>${n}</small></div></div>`
      )
      .join(
        ''
      )}</div><div class="panel"><div class="panelhead"><h2>Live playtest</h2>${state.runner.active.length + state.runner.queue.length ? btn('Stop batch', 'ai-ctrl', 'square', '', 'data-command="stopBatch"') : ''}</div>${live(state.runner.active)}</div>${demos.length ? `<div class="panel"><details><summary>Practice feedback · excluded from results</summary>${demos.map((r) => btn(esc(label(r)) + ' · ' + total(r.rating) + '/30', 'feedback', '', '', `data-id="${r.id}"`)).join(' ')}</details></div>` : ''}<div class="panel"><h2>Formal trial register</h2><div class="tblwrap"><table><thead><tr><th>Game</th><th>Version</th><th>Trial</th><th>Status</th><th>Calls</th><th>Time</th><th>Total</th><th></th></tr></thead><tbody>${rows.map((r) => `<tr><td>${state.games[r.game].name}</td><td>${ver(r.version)}</td><td>${r.trial}</td><td>${state.runner.queue.includes(r.id) ? 'queued' : r.interruption && r.status === 'pending' ? 'interrupted' : r.status}</td><td>${r.calls ?? '—'}</td><td>${num(r.seconds)}</td><td>${total(r.rating)}</td><td>${r.rating ? btn('Review', 'feedback', 'notebook-text', '', `data-id="${r.id}"`) : r.status === 'playing' ? btn('Watch', 'watch', 'eye', '', `data-id="${r.id}"`) : state.runner.queue.includes(r.id) ? '' : btn('Start', 'ai-id', 'play', '', `data-id="${r.id}"`)}${r.interruption && r.status === 'pending' ? `<span title="${esc(r.interruption)}"> ⓘ</span>` : ''}</td></tr>`).join('')}</tbody></table></div></div>`
  );
}
async function settings() {
  const [a, names] = await Promise.all([api('account'), api('private/names')]);
  loadedAccount = a;
  const locked =
    state.rows.some((r) => r.group === 'ai' && ['playing', 'complete'].includes(r.status)) ||
    state.runner.queue.length;
  const choices = a.models.filter((m) => m.vision && m.efforts.length),
    current = choices.find((m) => m.id === state.settings.model) || choices[0];
  return (
    intro('Settings', 'Manage the model, study protocol and private participant directory.') +
    `<div class="grid2"><div class="panel"><div class="panelhead"><h2>ChatGPT account</h2><span class="pill">${a.authenticated ? 'Connected' : 'Sign-in required'}</span></div><p>GameHub uses its own local OAuth authorization. Only gameplay screenshots and trial feedback are sent for inference.</p><p>${esc(a.error)}</p>${btn(a.authenticated ? 'Authorize account' : 'Sign in with ChatGPT', 'login', 'log-in')}</div><div class="panel"><h2>Formal protocol</h2><p>${state.protocol.description}</p><p class="mono">${state.protocol.id} · ${state.promptHash.slice(0, 10)}</p></div></div>
 <div class="panel"><h2>Playtester configuration</h2><form id="model-form"><div class="grid2"><label class="field">Vision model<select name="model" ${locked ? 'disabled' : ''}>${choices.map((m) => `<option value="${esc(m.id)}" ${m.id === current?.id ? 'selected' : ''}>${esc(m.name)} · ${esc(m.id)}</option>`).join('') || `<option>${esc(state.settings.model)}</option>`}</select></label><label class="field">Reasoning effort<select name="effort" ${locked ? 'disabled' : ''}>${(current?.efforts || [state.settings.effort]).map((e) => `<option ${e === state.settings.effort ? 'selected' : ''}>${esc(e)}</option>`).join('')}</select></label></div>${locked ? '<p>Locked for consistency with collected trials.</p>' : '<button class="btn primary" type="submit">Save configuration</button>'}</form></div>
 <div class="panel"><h2>Practice playtester</h2><p>The library’s AI Play button opens an independent practice session. Its settings and ratings stay outside the formal study.</p><form id="practice-form"><div class="grid2"><label class="field">Vision model<select name="model">${choices.map((m) => `<option value="${esc(m.id)}" ${m.id === state.practiceSettings?.model ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></label><label class="field">Reasoning effort<select name="effort">${(choices.find((m) => m.id === state.practiceSettings?.model)?.efforts || []).map((k) => `<option ${k === state.practiceSettings?.effort ? 'selected' : ''}>${esc(k)}</option>`).join('')}</select></label></div><button class="btn" type="submit">Save practice settings</button></form></div>
 <div class="panel"><details><summary>Private participant names</summary><p>Stored on this Mac outside the submission data. Submit names separately in the professor’s Google Form.</p>${people.map((p) => `<form class="name-form flex" style="margin:6px 0" data-subject="${p}"><label for="name-${p}">${p}</label><input id="name-${p}" name="name" value="${esc(names[p])}" maxlength="150" autocomplete="off"><button class="smallbtn">Save</button></form>`).join('')}</details></div><div class="actions">${btn('Quit GameHub', 'quit', 'power')}</div>`
  );
}
function connectStream() {
  const img = document.querySelector('#stream'),
    id = img?.dataset.job || '';
  if (streamID === id) return;
  stream?.close();
  stream = null;
  streamID = id;
  if (!id) return;
  stream = new EventSource('/api/live/' + id);
  stream.onmessage = (e) => {
    const target = document.querySelector('#stream');
    if (target?.dataset.job !== id) return;
    const { image, point, input } = JSON.parse(e.data);
    target.src = image;
    const view = target.parentElement;
    if (point) {
      let marker = view.querySelector('.pointer');
      if (!marker) {
        marker = document.createElement('i');
        marker.className = 'pointer';
        view.append(marker);
      }
      marker.style.left = point.x / 10 + '%';
      marker.style.top = point.y / 8.5 + '%';
    }
    if (input)
      document.querySelector('#live-input').textContent =
        'Last input · ' +
        (input.kind === 'click' ? 'click (' + input.x + ', ' + input.y + ')' : input.key || input.kind);
  };
  stream.addEventListener('finished', () => {
    stream?.close();
    streamID = '';
  });
}
let replay = null;
async function openReplay(id) {
  const events = await api('trial/' + id),
    observations = events.filter((e) => e.event === 'observe');
  const frames = [...observations.map((e) => e.file), 'final.jpg'];
  replay = { id, frames, index: 0 };
  modal(
    'Session log · ' + label(row(id)),
    `<img id="replay-frame" style="width:100%;max-height:42vh;object-fit:contain;background:#15251c" alt="Recorded gameplay screenshot"><div class="sectionbar">${btn('Previous', 'replay-prev', 'chevron-left')}<span class="mono" id="replay-count"></span>${btn('Next', 'replay-next', 'chevron-right')}</div><div class="feed">${events
      .filter((e) => e.event !== 'observe')
      .map(
        (e) =>
          `<p><time>${esc(new Date(e.time).toLocaleTimeString())} · ${esc(e.event)}</time>${esc(e.note || e.error || e.rating?.reason || (e.action ? (e.action.kind === 'key' ? e.action.key : e.action.kind === 'click' ? 'Click ' + e.action.x + ', ' + e.action.y : 'Scroll ' + e.action.dy) : e.model || ''))}</p>`
      )
      .join('')}</div>`
  );
  showFrame();
}
function showFrame() {
  const { id, frames, index } = replay;
  dialog.querySelector('#replay-frame').src = '/api/trial/' + id + '/frame/' + frames[index];
  dialog.querySelector('#replay-count').textContent = index + 1 + ' / ' + frames.length;
  dialog.querySelector('[data-act=replay-prev]').disabled = index === 0;
  dialog.querySelector('[data-act=replay-next]').disabled = index === frames.length - 1;
}
async function render(background = false) {
  const id = ++renderID;
  const [page = 'library', subject] = location.hash.slice(1).split('/');
  if (page === 'session') {
    stream?.close();
    streamID = '';
    screen = 'session';
    return participant(subject);
  }
  clearSession();
  screen = Object.hasOwn(sections, page) ? page : 'library';
  const next = await api('state');
  if (id !== renderID) return;
  state = next;
  const revision = state.rows.map((r) => r.status + '|' + (r.completed || '')).join(',');
  if (background && screen === 'results' && revision === resultsRevision) return;
  if (screen === 'results') resultsRevision = revision;
  const previous = document.querySelector('#stream');
  const view = await { library, human, ai, results: () => results(state), settings }[screen]();
  if (id !== renderID) return;
  app.innerHTML = shell(screen);
  document.querySelector('#content').innerHTML = view;
  const replacement = document.querySelector('#stream');
  if (previous && replacement && previous.dataset.job === replacement.dataset.job)
    replacement.replaceWith(previous);
  connectStream();
}
async function act(el) {
  const { act, game, version, id, subject, command, value } = el.dataset;
  if (act === 'close') {
    dialog.close();
    return;
  }
  if (act.startsWith('session-')) return participantAction(act);
  if (act === 'filter') {
    filter = value;
    return render();
  }
  if (act === 'preview') {
    const { url } = await api('preview', { game, version });
    modal(state.games[game].name + ' · ' + ver(version), stage(url), true);
    fitStage();
    dialog.querySelector('iframe').focus();
    return;
  }
  if (act === 'profile') return profile(subject);
  if (act === 'enter') {
    dialog.close();
    location.hash = 'session/' + subject;
    return;
  }
  if (act === 'edit') return edit(id);
  if (act === 'replay') return openReplay(id);
  if (act === 'replay-prev' || act === 'replay-next') {
    replay.index = Math.max(
      0,
      Math.min(replay.frames.length - 1, replay.index + (act === 'replay-prev' ? -1 : 1))
    );
    showFrame();
    return;
  }
  if (act === 'feedback') {
    const r = row(id),
      q = r.rating;
    return modal(
      label(r),
      `<h3>${total(q)} / 30</h3><p>Engagement ${q.engagement} · Functionality ${q.functionality} · Continue ${q.continue}</p><div class="field">Rationale</div><p>${esc(q.reason)}</p><div class="field">Pros</div><p>${esc(q.pros)}</p><div class="field">Cons</div><p>${esc(q.cons)}</p>${r.group === 'ai' ? btn('Open gameplay log', 'replay', 'images', '', `data-id="${id}"`) : ''}`
    );
  }
  if (act === 'quit')
    return modal(
      'Quit GameHub?',
      `<p>Running browsers will close. Completed ratings are saved and interrupted AI attempts can be restarted.</p>${btn('Quit local service', 'quit-confirm', 'power', 'danger')}`
    );
  if (act === 'quit-confirm') {
    await api('quit', {});
    dialog.close();
    app.innerHTML =
      '<div class="panel ratebox"><h2>GameHub closed</h2><p>You can now close this tab.</p></div>';
    screen = 'closed';
    return;
  }
  if (act === 'watch') {
    watchID = id;
    return render();
  }
  if (act === 'login') {
    const tab = window.open('about:blank', '_blank');
    try {
      const { url } = await api('login', {});
      if (tab) tab.location.replace(url);
      else location.assign(url);
    } catch (e) {
      tab?.close();
      throw e;
    }
    return;
  }
  if (act === 'ai-one') {
    const out = await api('practice', { game, version });
    watchID = out.id;
    location.hash = 'ai';
    return;
  }
  if (act === 'batch' || act === 'ai-id') {
    await api('ai/start', act === 'batch' ? {} : { id });
    if (screen !== 'ai') location.hash = 'ai';
    else await render();
    return;
  }
  if (act === 'ai-ctrl') {
    await api('ai/control', { id, command });
    return render();
  }
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (b) {
    if (b.dataset.act.startsWith('replay-')) {
      act(b).catch((e) => toast(e.message));
      return;
    }
    b.disabled = true;
    act(b)
      .catch((e) => toast(e.message))
      .finally(() => (b.disabled = false));
  }
});
document.addEventListener('change', (e) => {
  if (e.target.id === 'watch') {
    watchID = e.target.value;
    render().catch((e) => toast(e.message));
  }
  if (e.target.id === 'dimension') {
    setDimension(e.target.value);
    render().catch((e) => toast(e.message));
  }
  if (['model-form', 'practice-form'].includes(e.target.form?.id) && e.target.name === 'model') {
    e.target.form.elements.effort.innerHTML = loadedAccount.models
      .find((m) => m.id === e.target.value)
      .efforts.map((k) => `<option>${esc(k)}</option>`)
      .join('');
  }
});
document.addEventListener('submit', async (e) => {
  const f = e.target;
  if (!['model-form', 'practice-form'].includes(f.id) && !f.classList.contains('name-form')) return;
  e.preventDefault();
  try {
    if (['model-form', 'practice-form'].includes(f.id))
      await api(
        f.id === 'model-form' ? 'settings' : 'practice/settings',
        Object.fromEntries(new FormData(f))
      );
    else await api('private/names', { subject: f.dataset.subject, name: f.elements.name.value });
    toast('Saved locally.');
  } catch (err) {
    toast(err.message);
  }
});
window.addEventListener('hashchange', () => {
  if (dialog.open) dialog.close();
  window.scrollTo(0, 0);
  render().catch((e) => toast(e.message));
});
render().catch((e) => toast(e.message));
let polling = false;
setInterval(async () => {
  if (
    polling ||
    document.hidden ||
    dialog.open ||
    !['results', 'ai'].includes(screen) ||
    document.activeElement?.tagName === 'SELECT'
  )
    return;
  polling = true;
  try {
    await render(true);
  } catch (e) {
    toast(e.message);
  } finally {
    polling = false;
  }
}, 1800);
