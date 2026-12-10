// Study-only adapters. The library serves the upstream game files directly.
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID, randomBytes } from 'node:crypto';
import { protocol, atomic } from './study.mjs';

const roots = path.resolve('games');
const bridge = fs.readFileSync(new URL('../web/bridge.js', import.meta.url), 'utf8');
const waterEnd = '  newLevel(level);\n})();';
const gemsEnd = '  newGame();\n})();';
function hook(s, needle, replacement) {
  if (!s.includes(needle)) throw Error('The pinned game code has changed: ' + needle);
  return s.replace(needle, replacement);
}
function observe(s, g, file, modified) {
  if (g === 'water' && file.endsWith('index.html')) {
    s = hook(s, '      moves++;', '      lab.move(true);\n      moves++;');
    s = hook(
      s,
      '    if (!tubes[i].length || topRun',
      '    lab.move(false);\n    if (!tubes[i].length || topRun'
    );
    const extra = modified ? ', layerIds, layerHistory, known:[...known]' : '';
    const restore = modified
      ? 'layerIds=q.layerIds;layerHistory=q.layerHistory;known=new Set(q.known);'
      : '';
    s = hook(
      s,
      waterEnd,
      `  newLevel(level);
  const q=lab.saved.game;
  if(q){ ({tubes,history,sel,level,moves,started,won,best,lastFinal}=q); ${restore}
    buildDom(); startOverlay.classList.toggle('hidden',started); overOverlay.classList.toggle('hidden',!won); refreshAll(); refreshHud(); }
  lab.capture=()=>({tubes,history,sel,level,moves,started,won,best,lastFinal${extra}});
  lab.read=()=>({moves,levels:won?1:0,terminal:won});\n})();`
    );
  }
  if (g === 'gems' && file === 'game.js') {
    s = hook(
      s,
      '      sel = null; busy = false; draw();',
      '      lab.move(false);\n      sel = null; busy = false; draw();'
    );
    s = hook(s, '    moves--;', '    lab.move(true);\n    moves--;');
    s = hook(
      s,
      gemsEnd,
      `  newGame();
  if(lab.saved.game){({grid,score,moves,best,sel}=lab.saved.game);scoreEl.textContent=score;movesEl.textContent=moves;bestEl.textContent=best;draw();}
  lab.capture=()=>busy?null:({grid,score,moves,best,sel});
  lab.read=()=>({score,moves:20-moves,levels:0,terminal:moves===0&&!busy});\n})();`
    );
  }
  if (g === '2048' && file === 'js/game_manager.js') {
    s = hook(
      s,
      '  this.setup();',
      '  this.setup();\n  this.undoState=lab.saved.game?.undoState||this.undoState;\n  lab.capture=()=>({undoState:this.undoState});'
    );
    s = hook(s, '  if (moved) {', '  lab.move(moved);\n  if (moved) {');
    s += `\nlab.read=()=>{const g=window.gameManager;return g?{score:g.score,moves:g.moveCount,levels:g.won?1:0,terminal:g.over||g.won}:{};};`;
  }
  if (g === 'retro' && file === 'js/game.js') {
    const i = s.indexOf('        _move(direction)');
    let tail = s.slice(i);
    tail = hook(
      tail,
      'if (dstTile === Tile.Wall)\n                return;',
      'if (dstTile === Tile.Wall) {lab.move(false);return;}'
    );
    tail = hook(
      tail,
      'if ((dstTile2 & Tile.Wall) || (dstTile2 & Tile.Crate))\n                return;',
      'if ((dstTile2 & Tile.Wall) || (dstTile2 & Tile.Crate)) {lab.move(false);return;}'
    );
    tail = tail.replaceAll(
      'this._moves.push(direction);',
      'lab.move(true); this._moves.push(direction);'
    );
    s = s.slice(0, i) + tail;
    s = hook(
      s,
      '                this._level = this._levels[this._levelNum].clone();',
      `                this._level = this._levels[this._levelNum].clone();
                const q=lab.saved.game;
                if(q && !this._labRestored){
                  this._level._data=q.data; this._moves=q.moves; this._undoStack=q.undo;
                  if(this._warning)this._warning.hidden=!q.warning;
                  this._labRestored=true;
                }
                lab.capture=()=>({data:this._level.data,moves:this._moves,undo:this._undoStack,warning:this._warning&&!this._warning.hidden});
                lab.read=()=>({moves:this._moves.length,levels:Number(this._level.missionAccomplished()),terminal:this._level.missionAccomplished()});`
    );
  }
  return s;
}
export class Boards {
  constructor(study, privateDir) {
    this.study = study;
    this.privateDir = privateDir;
    this.tickets = new Map();
  }
  create(game, version, row) {
    const token = randomBytes(16).toString('hex'),
      key = row?.id || randomUUID();
    const file = path.join(this.privateDir, 'checkpoints', key + '.json');
    const saved = row?.group === 'human' && fs.existsSync(file) ? JSON.parse(fs.readFileSync(file)) : {};
    const b = {
      token,
      game,
      version,
      row,
      file,
      saved,
      seconds: row?.group === 'human' ? protocol.seconds - (saved.remaining ?? protocol.seconds) : row?.seconds || 0,
      last: null,
      ended: false
    };
    this.tickets.set(token, b);
    b.url = '/board/' + token + '/' + (game === 'water' ? 'water-sort/' : '');
    return b;
  }
  drop(b) {
    if (!b) return;
    this.tickets.delete(b.token);
    b.last = null;
  }
  progress(b, p) {
    if (!b?.row || b.ended || b.row.status !== 'playing') return;
    const now = Date.now();
    if (b.last && !b.paused)
      b.seconds = Math.min(protocol.seconds, b.seconds + Math.min(3, (now - b.last) / 1000));
    b.last = now;
    if (b.row.group === 'ai') b.row.seconds = Math.round(b.seconds * 10) / 10;
    if (p?.metrics) b.row.metrics = p.metrics;
    const m = b.row.metrics;
    const reason = m?.terminal
      ? 'Board ended'
      : (m?.valid || 0) + (m?.invalid || 0) >= protocol.attempts
        ? 'Move limit'
        : b.seconds >= protocol.seconds
          ? 'Time limit'
          : null;
    if (reason) {
      b.ended = true;
      b.row.endReason = reason;
      if (b.row.group === 'human') {
        b.row.status = 'rating';
        fs.rmSync(b.file, { force: true });
      }
    } else if (b.row.group === 'human') {
      // Only unfinished sessions need a countdown checkpoint for resuming play.
      b.saved = { ...(p?.checkpoint ?? b.saved), remaining: protocol.seconds - b.seconds };
      atomic(b.file, b.saved);
    }
    this.study.save();
  }
  serve(req, res) {
    const b = this.tickets.get(req.params.token);
    if (!b) return res.status(410).send('Session closed. Return to GameHub to resume.');
    let f = req.params.file?.join('/') || 'index.html';
    if (f.endsWith('/')) f += 'index.html';
    if (f === 'water-sort') f = 'water-sort/index.html';
    if (!/^[\w!(),. &'@+\/-]+$/u.test(f) || f.split('/').some((p) => p.startsWith('.')))
      return res.sendStatus(404);
    let target = path.join(roots, b.game, 'modified', f);
    if (b.version !== 'modified' || !fs.existsSync(target))
      target = path.join(roots, b.game, 'original', f);
    if (!fs.existsSync(target) || !fs.statSync(target).isFile()) return res.sendStatus(404);
    res.set({
      'Cache-Control': 'no-store',
      'Content-Security-Policy':
        "default-src 'self' data: blob:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self'; worker-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'"
    });
    if (!/\.(html|js)$/.test(f)) return res.sendFile(target);
    let s = fs.readFileSync(target, 'utf8');
    if (b.row) s = observe(s, b.game, f, b.version === 'modified');
    if (f.endsWith('.html')) {
      const config = {
        game: b.game,
        study: !!b.row,
        saved: b.saved,
        token: b.token,
        group: b.row?.group,
        width: protocol.width
      };
      s = s.replace(
        '<head>',
        () =>
          '<head><script>window.boardConfig=' +
          JSON.stringify(config).replaceAll('<', '\\u003c') +
          ';<\/script><script>' +
          bridge +
          '<\/script>'
      );
    }
    res.type(path.extname(f)).send(s);
  }
}
