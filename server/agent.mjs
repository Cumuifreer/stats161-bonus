import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { protocol, validateRating, atomic } from './study.mjs';

export const instructions =
  'You are an independent participant in a short gameplay study. Experience the game yourself. Your only observations are screenshots of the game and your own actions in this session. Read the visible instructions, explore the opening board, and use manual play. Avoid autoplay, solutions, leaving the board, and restarting it. The opening-board session ends at completion or loss, 12 attempted moves, or 120 seconds including decision time. Judge only your own experience. A win or high game score is not required. Give short descriptions of observable intentions or outcomes. Never infer other participants’ experiences.';
const actionText =
  'Look at the screenshot. Choose one to four immediate manual inputs with the screen tool. Coordinates are pixels measured from its upper-left corner (1000 by 850). Use a short sequence only when you can plan it from the current image. Scroll to read instructions if needed. Describe the immediate purpose in one short sentence.';
export const ratingText =
  'Based only on the experience you just had, rate engagement, functionality, and willingness to continue playing. For each, use an integer from 1 (lowest) to 10 (highest). Give functionality pros and cons and a brief reason for your scores. If you observed none for pros or cons, say so. Use the full scale as appropriate.';
const object = (properties) => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false
});
const keyNames = [
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Enter',
  'Space',
  'Escape',
  'z',
  'u',
  'h',
  '1',
  '2',
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
  '0'
];
const actionTool = {
  name: 'screen',
  description: 'Perform manual inputs in the current browser viewport.',
  parameters: object({
    note: { type: 'string' },
    actions: {
      type: 'array',
      minItems: 1,
      maxItems: 4,
      items: object({
        kind: { type: 'string', enum: ['click', 'key', 'scroll'] },
        x: { type: 'integer' },
        y: { type: 'integer' },
        key: { type: 'string', description: 'Key for key actions. Use empty string otherwise.' },
        dy: { type: 'integer', description: 'Vertical wheel pixels for scroll, otherwise zero.' }
      })
    }
  })
};
const score = { type: 'integer', minimum: 1, maximum: 10 };
const ratingTool = {
  name: 'submit_rating',
  description: 'Record your independent gameplay evaluation.',
  parameters: object({
    engagement: score,
    functionality: score,
    continue: score,
    pros: { type: 'string' },
    cons: { type: 'string' },
    reason: { type: 'string' }
  })
};
export const promptHash = createHash('sha256')
  .update(JSON.stringify([instructions, actionText, ratingText, actionTool, ratingTool, protocol]))
  .digest('hex');
export const launchChrome = () =>
  chromium.launch({
    channel: 'chrome',
    headless: true,
    args: [
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows'
    ]
  });
export class Runner {
  constructor(study, boards, provider, origin) {
    Object.assign(this, { study, boards, provider, origin });
    this.active = new Map();
    this.queue = [];
    this.history = [];
    this.limit = 4;
    this.closing = false;
  }
  async browser() {
    if (!this.chrome)
      this.chrome = launchChrome().catch((e) => {
        this.chrome = null;
        throw e;
      });
    return this.chrome;
  }
  async schedule(rows) {
    const { model, effort } = this.study.data.settings;
    if (
      rows.some((r) => !r.practice) &&
      this.study.data.rows.some(
        (r) =>
          r.group === 'ai' &&
          r.status === 'complete' &&
          (r.model !== model || r.effort !== effort || r.promptHash !== promptHash)
      )
    )
      throw Error(
        'The stored study uses a different protocol. Continue with the matching source and settings.'
      );
    const account = await this.provider.status();
    if (!account.models.some((m) => m.id === model && m.vision && m.efforts.includes(effort)))
      throw Error(account.error || 'Choose an available vision model in Settings and sign in.');
    const waiting = rows.filter(
      (r) =>
        r.group === 'ai' &&
        r.status === 'pending' &&
        !this.active.has(r.id) &&
        !this.queue.includes(r.id)
    );
    this.queue.push(...waiting.map((r) => r.id));
    this.drain();
  }
  drain() {
    while (!this.closing && this.queue.length && this.active.size < this.limit) {
      const row = this.study.row(this.queue.shift());
      const job = {
        id: row.id,
        attempt: randomUUID(),
        state: 'starting',
        controller: new AbortController(),
        log: [],
        calls: 0,
        started: new Date().toISOString(),
        point: null
      };
      this.active.set(row.id, job);
      this.run(row, job);
    }
  }
  async run(row, j) {
    const settings = { ...this.study.data.settings };
    const dir = path.join(this.study.directory, 'trials', j.attempt);
    fs.mkdirSync(dir, { recursive: true });
    const log = (event, details = {}) => {
      const entry = { time: new Date().toISOString(), event, ...details };
      j.log.push(entry);
      fs.appendFileSync(path.join(dir, 'events.jsonl'), JSON.stringify(entry) + '\n');
    };
    const snapshot = async () => {
      const img = await j.page.screenshot({ type: 'jpeg', quality: 70, timeout: 5000 });
      j.frame = img;
      return img;
    };
    const ready = async () => {
      while (j.state === 'paused') {
        j.controller.signal.throwIfAborted();
        await delay(150);
      }
      j.controller.signal.throwIfAborted();
    };
    const decide = async (request) => {
      for (let retry = 0; ; retry++) {
        await ready();
        if (request.tool === actionTool && j.board.ended) return null;
        j.calls++;
        row.calls = j.calls;
        try {
          return await j.session.decide({ ...request, signal: j.controller.signal });
        } catch (e) {
          if (
            j.controller.signal.aborted ||
            retry >= 2 ||
            !/fetch failed|disconnect|HTTP (429|5\d\d)|terminated|timeout/i.test(e.message)
          )
            throw e;
          log('transport_retry', { number: retry + 1, error: e.message });
          await delay(1000 * 2 ** retry, undefined, { signal: j.controller.signal });
        }
      }
    };
    let viewTimer,
      frameBusy = false;
    try {
      Object.assign(row, {
        ...settings,
        status: 'playing',
        seconds: 0,
        metrics: null,
        calls: 0,
        attempt: j.attempt,
        promptHash,
        rating: null,
        endReason: null
      });
      this.study.save();
      j.board = this.boards.create(row.game, row.version, row);
      j.board.paused = j.state === 'paused';
      j.session = await this.provider.session({ ...settings, instructions });
      log('start', { ...settings, context: j.session.id, promptHash, protocol: protocol.id });
      j.controller.signal.throwIfAborted();
      const browser = await this.browser();
      j.context = await browser.newContext({
        viewport: { width: protocol.width, height: protocol.height },
        locale: 'en-US',
        deviceScaleFactor: 1,
        serviceWorkers: 'block'
      });
      j.page = await j.context.newPage();
      await j.page.goto(this.origin + j.board.url, { waitUntil: 'load' });
      await j.page.waitForTimeout(450);
      if (j.state !== 'paused') j.state = 'playing';
      viewTimer = setInterval(async () => {
        if (!frameBusy && j.state === 'playing') {
          frameBusy = true;
          try {
            await snapshot();
          } catch {
          } finally {
            frameBusy = false;
          }
        }
      }, 950);
      let turn = 0;
      while (!j.board.ended) {
        await ready();
        if (j.board.ended) break;
        const img = await snapshot(),
          file = 'view-' + String(++turn).padStart(3, '0') + '.jpg';
        fs.writeFileSync(path.join(dir, file), img);
        log('observe', { file });
        const decision = await decide({ image: img, text: actionText, tool: actionTool });
        await ready();
        if (!decision || j.board.ended) {
          log('decision_after_end');
          break;
        }
        log('decision', { note: decision.note, actions: decision.actions });
        for (const a of decision.actions.slice(0, 4)) {
          await ready();
          if (j.board.ended) break;
          if (a.kind === 'key' && keyNames.includes(a.key)) await j.page.keyboard.press(a.key);
          else if (
            a.kind === 'click' &&
            a.x >= 0 &&
            a.x < protocol.width &&
            a.y >= 0 &&
            a.y < protocol.height
          ) {
            await j.page.mouse.click(a.x, a.y);
            j.point = { x: a.x, y: a.y };
          } else if (a.kind === 'scroll')
            await j.page.mouse.wheel(0, Math.min(800, Math.max(-800, a.dy)));
          else {
            log('unsupported_input');
            continue;
          }
          j.lastInput = a;
          log('input', { action: a });
          await delay(250);
        }
      }
      await ready();
      if (!(row.metrics?.valid + row.metrics?.invalid > 0))
        throw Error('No gameplay attempts were observed during the exposure window.');
      j.state = 'rating';
      const img = await snapshot();
      fs.writeFileSync(path.join(dir, 'final.jpg'), img);
      const rating = validateRating(
        await decide({
          image: img,
          text: row.endReason + '. Only inputs executed before that endpoint count. ' + ratingText,
          tool: ratingTool
        })
      );
      await ready();
      row.actualModel = j.session.actualModel;
      if (row.actualModel !== row.model)
        throw Error('The response model differed from the locked protocol model.');
      log('rating', {
        rating,
        actualModel: row.actualModel,
        seconds: row.seconds,
        metrics: row.metrics
      });
      this.study.complete(row, rating);
      j.state = 'complete';
    } catch (e) {
      j.state = j.controller.signal.aborted ? 'stopped' : 'failed';
      j.error = j.controller.signal.aborted ? 'Operator stopped this attempt.' : e.message;
      log(j.state, { error: j.error });
      row.status = 'pending';
      row.rating = null;
      row.interruption = j.error;
      // Keep failed attempts. Halt the pending batch on errors so it can be resumed deliberately.
      if (j.state === 'failed') this.queue = [];
      this.study.save();
    } finally {
      clearInterval(viewTimer);
      await j.session?.close();
      await j.context?.close().catch(() => {});
      this.boards.drop(j.board);
      atomic(path.join(dir, 'trial.json'), {
        id: j.id,
        attempt: j.attempt,
        state: j.state,
        started: j.started,
        finished: new Date().toISOString(),
        calls: j.calls,
        game: row.game,
        version: row.version,
        trial: row.trial,
        ...settings,
        promptHash,
        error: j.error
      });
      this.history.unshift(this.describe(j));
      this.history.length = Math.min(this.history.length, 40);
      this.active.delete(row.id);
      this.drain();
    }
  }
  describe(j) {
    return {
      id: j.id,
      attempt: j.attempt,
      state: j.state,
      calls: j.calls,
      started: j.started,
      point: j.point,
      input: j.lastInput,
      log: j.log.slice(-12),
      error: j.error
    };
  }
  state() {
    return {
      active: [...this.active.values()].map((j) => this.describe(j)),
      queue: this.queue,
      history: this.history
    };
  }
  control(id, cmd) {
    if (cmd === 'stopBatch') {
      this.queue = [];
      for (const j of this.active.values()) j.controller.abort();
      return;
    }
    const j = this.active.get(id);
    if (!j) throw Error('This trial is no longer active.');
    if (cmd === 'pause' && ['playing', 'starting'].includes(j.state)) {
      j.state = 'paused';
      if (j.board) j.board.paused = true;
    } else if (cmd === 'resume' && j.state === 'paused') {
      j.state = 'playing';
      j.board.paused = false;
      j.board.last = Date.now();
    } else if (cmd === 'stop') j.controller.abort();
    else throw Error('This action is unavailable in the current state.');
  }
  async close() {
    this.closing = true;
    this.queue = [];
    for (const j of this.active.values()) j.controller.abort();
    if (this.chrome) await (await this.chrome).close();
  }
}
