import { createHash, createPublicKey, randomBytes, randomUUID, verify } from 'node:crypto';
import { closeSync, mkdirSync, openSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const issuer = 'https://auth.openai.com';
export const resource = 'https://api.openai.com/v1';
const permission = 'chatgpt.tokens.use.direct';
const secret = () => randomBytes(40).toString('base64url');

async function exchange(fields) {
  const response = await fetch(issuer + '/api/accounts/oauth/token', {
    method: 'POST',
    body: new URLSearchParams({ ...fields, resource }),
    redirect: 'error',
    signal: AbortSignal.timeout(20_000)
  });
  if (!response.ok)
    throw new Error(`ChatGPT authorization failed (HTTP ${response.status}). Reconnect in Settings.`);
  return response.json();
}

function credentials(tokens, previous) {
  const scopes = (tokens.scope ?? previous.scopes?.join(' ') ?? '').split(' ');
  if (
    !scopes.includes(permission) ||
    !tokens.access_token ||
    !tokens.refresh_token ||
    !(tokens.expires_in > 0)
  ) {
    throw new Error('ChatGPT plan permission is required. Reconnect in Settings.');
  }
  return {
    ...previous,
    scopes,
    access: tokens.access_token,
    refresh: tokens.refresh_token,
    expires: Date.now() + 1000 * tokens.expires_in
  };
}

async function identity(idToken, client, nonce) {
  const parts = String(idToken).split('.');
  if (parts.length !== 3) throw new Error('Invalid ChatGPT identity token.');
  const [head, payload, signature] = parts;
  const header = JSON.parse(Buffer.from(head, 'base64url'));
  const claims = JSON.parse(Buffer.from(payload, 'base64url'));
  const options = { signal: AbortSignal.timeout(15_000), redirect: 'error' };
  const discovery = await (await fetch(issuer + '/.well-known/openid-configuration', options)).json();
  if (discovery.issuer !== issuer || new URL(discovery.jwks_uri).origin !== issuer)
    throw new Error('Invalid issuer.');
  const { keys } = await (await fetch(discovery.jwks_uri, options)).json();
  const key = keys.find((k) => k.kid === header.kid && k.kty === 'RSA' && (!k.use || k.use === 'sig'));
  const now = Date.now() / 1000;
  if (
    !key ||
    header.alg !== 'RS256' ||
    !verify(
      'RSA-SHA256',
      Buffer.from(head + '.' + payload),
      createPublicKey({ key, format: 'jwk' }),
      Buffer.from(signature, 'base64url')
    ) ||
    claims.iss !== issuer ||
    ![claims.aud].flat().includes(client) ||
    (Array.isArray(claims.aud) && claims.aud.length > 1 && claims.azp !== client) ||
    !(claims.exp > now) ||
    !(claims.iat <= now + 60) ||
    (claims.nbf && claims.nbf > now + 60) ||
    claims.nonce !== nonce ||
    !claims.sub
  )
    throw new Error('ChatGPT identity validation failed.');
  return claims.sub;
}

export class Authorization {
  #db;
  #refresh;
  #pending;
  #starting;
  error = '';

  constructor(directory = join(homedir(), '.config', 'gamehub-lab')) {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    const path = join(directory, 'authorization.sqlite');
    closeSync(openSync(path, 'a', 0o600));
    this.#db = new DatabaseSync(path);
    this.#db.exec(
      'PRAGMA busy_timeout=1500; CREATE TABLE IF NOT EXISTS entries (key TEXT PRIMARY KEY, value TEXT NOT NULL)'
    );
    this.#db
      .prepare('INSERT OR IGNORE INTO entries VALUES (?,?)')
      .run('host', JSON.stringify('urn:uuid:' + randomUUID()));
  }

  #get(key) {
    return JSON.parse(
      this.#db.prepare('SELECT value FROM entries WHERE key=?').get(key)?.value ?? 'null'
    );
  }

  #save(value) {
    this.#db
      .prepare('INSERT OR REPLACE INTO entries VALUES (?,?)')
      .run('account', JSON.stringify(value));
  }

  get connected() {
    return !!this.#get('account')?.refresh;
  }

  async token() {
    if (this.#refresh) return this.#refresh;
    const account = this.#get('account');
    if (!account) throw new Error('Continue with ChatGPT in Settings to enable AI play.');
    if (account.expires > Date.now() + 30_000) return account.access;
    this.#refresh = this.#renew().finally(() => {
      this.#refresh = null;
    });
    return this.#refresh;
  }

  async #renew() {
    // Each refresh token rotates. SQLite's write lock also serializes other local instances.
    this.#db.exec('BEGIN IMMEDIATE');
    try {
      let account = this.#get('account');
      if (account.expires <= Date.now() + 30_000) {
        const result = await exchange({
          grant_type: 'refresh_token',
          client_id: account.client,
          refresh_token: account.refresh
        });
        account = credentials(result, account);
        this.#save(account);
      }
      this.#db.exec('COMMIT');
      return account.access;
    } catch (error) {
      this.#db.exec('ROLLBACK');
      throw error;
    }
  }

  async login() {
    if (this.#pending) return { url: this.#pending.url };
    if (!this.#starting)
      this.#starting = this.#start().finally(() => {
        this.#starting = null;
      });
    return this.#starting;
  }

  async #start() {
    this.error = '';
    const previous = this.#get('account');
    const state = secret(),
      nonce = secret(),
      verifier = secret();
    let redirect,
      consuming = false;
    const server = createServer(async (req, res) => {
      const params = new URL(req.url, 'http://127.0.0.1');
      if (
        req.method !== 'GET' ||
        params.pathname !== '/auth/callback' ||
        params.searchParams.get('state') !== state ||
        consuming
      ) {
        res.writeHead(400).end('Invalid sign-in callback.');
        return;
      }
      consuming = true;
      let success = false;
      try {
        const code = params.searchParams.get('code');
        const client = params.searchParams.get('client_id') || previous?.client;
        if (
          !code ||
          !client ||
          client === 'dynamic_agent_client' ||
          (previous && previous.client !== client)
        ) {
          throw new Error('Sign-in was declined or the registration did not match.');
        }
        const tokens = await exchange({
          grant_type: 'authorization_code',
          code,
          client_id: client,
          code_verifier: verifier,
          redirect_uri: redirect
        });
        const subject = await identity(tokens.id_token, client, nonce);
        if (previous && previous.subject !== subject) throw new Error('Account identity did not match.');
        this.#save(credentials(tokens, { client, subject }));
        success = true;
      } catch (error) {
        this.error = error.message.startsWith('ChatGPT')
          ? error.message
          : 'Sign-in did not complete. Try again in Settings.';
      } finally {
        res
          .writeHead(success ? 200 : 400, {
            'Cache-Control': 'no-store',
            'Content-Type': 'text/plain; charset=utf-8',
            'Referrer-Policy': 'no-referrer'
          })
          .end(success ? 'GameHub is connected. Return to the laboratory.' : this.error);
        this.#endLogin();
      }
    });
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    redirect = `http://127.0.0.1:${server.address().port}/auth/callback`;
    const query = new URLSearchParams({
      client_id: previous?.client || 'dynamic_agent_client',
      ...(!previous && { agent_name_hint: 'GameHub' }),
      ext_agent_host_id: this.#get('host'),
      response_type: 'code',
      redirect_uri: redirect,
      state,
      nonce,
      scope: 'openid profile email offline_access resource.invoke ' + permission,
      resource,
      code_challenge_method: 'S256',
      code_challenge: createHash('sha256').update(verifier).digest('base64url')
    });
    const url = issuer + '/api/accounts/authorize?' + query;
    const timeout = setTimeout(() => {
      this.error = 'Sign-in timed out. Continue with ChatGPT again.';
      this.#endLogin();
    }, 15 * 60_000);
    this.#pending = { url, server, timeout };
    return { url };
  }

  #endLogin() {
    if (!this.#pending) return;
    clearTimeout(this.#pending.timeout);
    this.#pending.server.close();
    this.#pending = null;
  }

  async close() {
    this.#endLogin();
    await this.#refresh?.catch(() => {});
    this.#db.close();
  }
}
