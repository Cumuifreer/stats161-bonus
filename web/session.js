import { app, api, btn, icon, stage, fitStage, ratingForm, readRating, toast } from './ui.js';
let current = null;
export function clearSession() {
  current = null;
}
export async function participant(subject) {
  if (!/^P0[1-6]$/.test(subject)) throw Error('Choose a participant.');
  const session = await api('human/start', { subject });
  if (location.hash !== '#session/' + subject) return;
  if (session.done) {
    current = null;
    app.innerHTML = `<div class="session"><div class="panel ratebox"><h1>Study complete</h1><p>Thank you, ${subject}. All eight ratings have been saved.</p><a class="btn primary" href="#human">Return to study</a></div></div>`;
    return;
  }
  current = session;
  show(session);
}
function show(s) {
  const playing = s.phase === 'playing';
  const draftKey = 'gamehub.rating.' + s.id;
  const draft = JSON.parse(localStorage.getItem(draftKey) || '{}');
  const noAttempts = !playing && !((s.metrics?.valid || 0) + (s.metrics?.invalid || 0));
  app.innerHTML = `<div class="session"><header class="sessionhead"><div class="flex">${icon('flask-conical')} <b>${s.name}</b> <small>${s.subject} · Session ${s.position} of 8</small></div><div class="actions">${playing ? `<span class="mono" id="timer">${Math.ceil(120 - s.seconds)}s</span>` : ''}${btn('Save & exit', 'session-pause', 'pause')}</div></header>${playing ? `<div class="boardarea">${stage(s.url)}</div>` : `<div class="panel ratebox"><div class="kicker">Session ${s.position} of 8</div><h2>Rate your experience</h2><p>${s.name}</p>${noAttempts ? '<p>No gameplay attempts were recorded. Repeat the opening board to rate this experience.</p>' + btn('Repeat exposure', 'session-retry') : ratingForm(draft)}</div>`}</div>`;
  if (playing) {
    fitStage();
    const frame = app.querySelector('iframe');
    frame.onload = () => frame.focus();
  } else if (!noAttempts) {
    const form = app.querySelector('form');
    form.oninput = () =>
      localStorage.setItem(draftKey, JSON.stringify(Object.fromEntries(new FormData(form))));
    form.onsubmit = async (e) => {
      e.preventDefault();
      const submit = e.submitter;
      submit.disabled = true;
      try {
        await api('human/rate', { token: s.token, rating: readRating(e.target) });
        localStorage.removeItem(draftKey);
        await participant(s.subject);
      } catch (err) {
        toast(err.message);
        submit.disabled = false;
      }
    };
  }
}
export async function participantAction(action) {
  if (action === 'session-pause') {
    const packet = await app.querySelector('iframe')?.contentWindow.lab?.pausePacket();
    await api('human/pause', { token: current.token, packet });
    current = null;
    location.hash = 'human';
  }
  if (action === 'session-retry') {
    await api('human/retry', { token: current.token });
    await participant(current.subject);
  }
}
window.addEventListener('message', (e) => {
  if (
    !current ||
    e.origin !== location.origin ||
    e.source !== app.querySelector('iframe')?.contentWindow ||
    e.data.kind !== 'board-progress'
  )
    return;
  const timer = app.querySelector('#timer');
  if (timer)
    timer.textContent =
      Math.max(0, Math.ceil(120 - e.data.seconds)) +
      's · ' +
      ((e.data.metrics?.valid || 0) + (e.data.metrics?.invalid || 0)) +
      '/12';
  if (e.data.ended) {
    current.phase = 'rating';
    current.metrics = e.data.metrics;
    current.seconds = e.data.seconds;
    show(current);
  }
});
