import { randomUUID } from 'node:crypto';
import { Authorization, resource } from './oauth.mjs';

const namespace = 'gamehub';
const requestTimeout = 180_000;

function safeCode(code) {
  return typeof code === 'string' && /^[a-zA-Z0-9_.-]{1,100}$/.test(code) ? ' (' + code + ')' : '';
}

async function check(response, operation) {
  if (response.ok) return;
  const payload = await response.json().catch(() => ({}));
  throw new Error(`${operation} failed: HTTP ${response.status}${safeCode(payload.error?.code)}.`);
}

async function completedResponse(response) {
  const decoder = new TextDecoder();
  let pending = '';
  for await (const bytes of response.body) {
    pending += decoder.decode(bytes, { stream: true });
    let newline;
    while ((newline = pending.indexOf('\n')) >= 0) {
      const line = pending.slice(0, newline).trimEnd();
      pending = pending.slice(newline + 1);
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (!data || data === '[DONE]') continue;
      const event = JSON.parse(data);
      if (event.type === 'response.completed' && event.response?.status === 'completed')
        return event.response;
      if (['error', 'response.failed', 'response.incomplete'].includes(event.type)) {
        const code =
          event.response?.error?.code || event.code || event.response?.incomplete_details?.reason;
        throw new Error('ChatGPT inference did not complete' + safeCode(code) + '.');
      }
    }
  }
  throw new Error('ChatGPT disconnected before completing inference.');
}

export class Provider {
  #auth;
  #catalog;
  #pendingCatalog;
  #sessions = new Set();

  constructor(options = {}) {
    this.#auth = new Authorization(options.authDirectory);
  }

  async login() {
    this.#catalog = null;
    return this.#auth.login();
  }

  async #models() {
    if (this.#catalog?.expires > Date.now()) return this.#catalog.models;
    if (!this.#pendingCatalog) {
      this.#pendingCatalog = this.#loadCatalog().finally(() => {
        this.#pendingCatalog = null;
      });
    }
    return this.#pendingCatalog;
  }

  async #loadCatalog() {
    const token = await this.#auth.token();
    const response = await fetch(resource + '/models', {
      headers: { Authorization: 'Bearer ' + token },
      redirect: 'error',
      signal: AbortSignal.timeout(20_000)
    });
    await check(response, 'ChatGPT model catalog');
    const payload = await response.json();
    if (!Array.isArray(payload.models))
      throw new Error('ChatGPT returned an unrecognized model catalog.');
    const models = payload.models
      .filter((m) => m.visibility === 'list')
      .map((m) => ({
        id: m.slug,
        name: m.display_name,
        vision: m.input_modalities?.includes('image') === true,
        efforts: (m.supported_reasoning_levels ?? []).map((level) => level.effort)
      }));
    this.#catalog = { expires: Date.now() + 300_000, models };
    return models;
  }

  async status() {
    if (!this.#auth.connected) return { authenticated: false, models: [], error: this.#auth.error };
    try {
      return { authenticated: true, models: await this.#models(), error: '' };
    } catch (error) {
      return { authenticated: true, models: [], error: error.message };
    }
  }

  async session({ model, effort, instructions }) {
    const candidate = (await this.#models()).find((m) => m.id === model);
    if (!candidate?.vision || !candidate.efforts.includes(effort)) {
      throw new Error('This model and effort are unavailable for image input on the connected account.');
    }
    const controller = new AbortController();
    this.#sessions.add(controller);
    const history = [];
    const trial = {
      id: randomUUID(),
      calls: 0,
      actualModel: null,
      decide: async ({ image, text, tool, signal }) => {
        controller.signal.throwIfAborted();
        const content = [{ type: 'input_text', text }];
        if (image) {
          const mime = image[0] === 0xff && image[1] === 0xd8 ? 'image/jpeg' : 'image/png';
          content.push({
            type: 'input_image',
            image_url: `data:${mime};base64,${image.toString('base64')}`,
            detail: 'high'
          });
        }
        const userMessage = { role: 'user', content };
        const body = {
          model,
          reasoning: { effort },
          instructions,
          stream: true,
          store: false,
          input: [...history, userMessage],
          tool_choice: 'required',
          parallel_tool_calls: false,
          tools: [
            {
              type: 'namespace',
              name: namespace,
              description: 'Controls supplied for this interaction.',
              tools: [
                {
                  type: 'function',
                  name: tool.name,
                  description: tool.description,
                  parameters: tool.parameters,
                  strict: true
                }
              ]
            }
          ]
        };
        const token = await this.#auth.token();
        const signals = [controller.signal, AbortSignal.timeout(requestTimeout)];
        if (signal) signals.push(signal);
        trial.calls++;
        const response = await fetch(resource + '/responses', {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          redirect: 'error',
          signal: AbortSignal.any(signals)
        });
        await check(response, 'ChatGPT inference');
        const final = await completedResponse(response);
        const calls = final.output.filter((item) => item.type === 'function_call');
        if (
          calls.length !== 1 ||
          calls[0].name !== tool.name ||
          (calls[0].namespace && calls[0].namespace !== namespace)
        ) {
          throw new Error('ChatGPT did not return the requested action.');
        }
        const args = JSON.parse(calls[0].arguments);
        trial.actualModel = final.model;
        // Keep a plain transcript of proposed controls. The next screenshot documents their effect.
        history.push(userMessage, {
          role: 'assistant',
          content: `Selected ${tool.name}: ${JSON.stringify(args)}`
        });
        return args;
      },
      close: async () => {
        controller.abort();
        this.#sessions.delete(controller);
        history.length = 0;
      }
    };
    return trial;
  }

  async close() {
    for (const controller of this.#sessions) controller.abort();
    this.#sessions.clear();
    await this.#auth.close();
  }
}
