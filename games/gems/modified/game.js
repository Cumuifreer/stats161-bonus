(() => {
  'use strict';

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const scoreEl = document.getElementById('score');
  const movesEl = document.getElementById('moves');
  const bestEl = document.getElementById('best');
  const messageEl = document.getElementById('message');
  const restartEl = document.getElementById('restart');

  const W = canvas.width, H = canvas.height, N = 8;
  const TILE = W / N;
  const COLORS = ['#ff5e7e', '#ffd166', '#80ed99', '#4cc9f0', '#c98bff', '#ff9d5e'];
  const BEST_KEY = 'match3-best';

  let grid, score, moves, best, sel, busy;

  function rand() { return Math.floor(Math.random() * COLORS.length); }

  function newBoard() {
    grid = [];
    for (let r = 0; r < N; r++) {
      grid.push([]);
      for (let c = 0; c < N; c++) {
        let v;
        do { v = rand(); } while ((c >= 2 && grid[r][c - 1] === v && grid[r][c - 2] === v) ||
                                 (r >= 2 && grid[r - 1][c] === v && grid[r - 2][c] === v));
        grid[r][c] = v;
      }
    }
  }

  function bestKey() { try { return parseInt(localStorage.getItem(BEST_KEY) || '0', 10) || 0; } catch (e) { return 0; } }

  function newGame() {
    newBoard();
    score = 0; moves = 20; sel = null; busy = false;
    best = bestKey();
    scoreEl.textContent = '0'; movesEl.textContent = '20'; bestEl.textContent = String(best);
    messageEl.textContent = 'Match four to make a bomb. Match it again to blast nearby gems.';
    draw();
  }

  // A bomb is its original color plus COLORS.length. It travels with the gem.
  function findMatches() {
    const cells = new Set(), rewards = [];
    for (const [dr, dc] of [[0, 1], [1, 0]]) {
      for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
        const color = grid[r][c] % COLORS.length;
        if (grid[r - dr]?.[c - dc] % COLORS.length === color) continue;
        const run = [];
        for (let y = r, x = c; grid[y]?.[x] % COLORS.length === color; y += dr, x += dc)
          run.push(y * N + x);
        if (run.length >= 3) run.forEach(i => cells.add(i));
        if (run.length === 4) rewards.push(run);
      }
    }
    return {cells, rewards};
  }

  async function burst(centers) {
    const start = performance.now();
    await new Promise(done => {
      function frame(now) {
        const t = Math.min(1, (now - start) / 420);
        draw();
        ctx.save();
        for (const i of centers) {
          const x = (i % N + .5) * TILE, y = (Math.floor(i / N) + .5) * TILE;
          const radius = TILE * (0.15 + 1.5 * Math.sin(t * Math.PI / 2));
          const glow = ctx.createRadialGradient(x, y, 0, x, y, radius);
          glow.addColorStop(0, 'rgba(255,255,245,' + (1-t) + ')');
          glow.addColorStop(.65, 'rgba(255,180,67,' + .7*(1-t) + ')');
          glow.addColorStop(1, 'rgba(255,102,79,0)');
          ctx.fillStyle = glow;
          ctx.fillRect(x-radius, y-radius, 2*radius, 2*radius);
          for (let j = 0; j < 12; j++) {
            const angle = j * Math.PI / 6;
            ctx.beginPath();
            ctx.arc(x + Math.cos(angle)*radius, y + Math.sin(angle)*radius, 1 + 4*(1-t), 0, 2*Math.PI);
            ctx.fillStyle = 'rgba(255,240,180,' + (1-t) + ')'; ctx.fill();
          }
        }
        ctx.restore();
        if (t < 1) requestAnimationFrame(frame); else done();
      }
      requestAnimationFrame(frame);
    });
  }

  async function resolve(preferred) {
    let combo = 0;
    while (true) {
      const {cells, rewards} = findMatches();
      if (!cells.size) break;
      combo++;
      const centers = [...cells].filter(i => grid[Math.floor(i/N)][i%N] >= COLORS.length);
      const blast = new Set();
      for (const i of centers) {
        const row = Math.floor(i/N), col = i%N;
        for (let r = Math.max(0,row-1); r <= Math.min(N-1,row+1); r++)
          for (let c = Math.max(0,col-1); c <= Math.min(N-1,col+1); c++) blast.add(r*N+c);
      }
      if (centers.length) await burst(centers);
      blast.forEach(i => cells.add(i));
      for (const run of rewards) {
        const choices = run.filter(i => !blast.has(i) && cells.has(i));
        if (!choices.length) continue;
        const i = choices.includes(preferred) ? preferred : choices[Math.floor((choices.length-1)/2)];
        grid[Math.floor(i/N)][i%N] += COLORS.length;
        cells.delete(i);
      }
      preferred = null;
      cells.forEach(i => { grid[Math.floor(i/N)][i%N] = -1; });
      score += cells.size * 10 * combo;
      for (let c = 0; c < N; c++) {
        const col = [];
        for (let r = N - 1; r >= 0; r--) if (grid[r][c] !== -1) col.push(grid[r][c]);
        while (col.length < N) col.push(rand());
        for (let r = N - 1, i = 0; r >= 0; r--, i++) grid[r][c] = col[i];
      }
    }
    scoreEl.textContent = String(score);
    if (score > best) { best = score; bestEl.textContent = String(best); try { localStorage.setItem(BEST_KEY, String(best)); } catch (e) {} }
  }

  function cellFromEvent(e) {
    const rect = canvas.getBoundingClientRect();
    const x = (e.clientX - rect.left) * (W / rect.width);
    const y = (e.clientY - rect.top) * (H / rect.height);
    return { c: Math.floor(x / TILE), r: Math.floor(y / TILE) };
  }

  async function onClick(e) {
    if (busy || moves <= 0) return;
    const { r, c } = cellFromEvent(e);
    if (r < 0 || c < 0 || r >= N || c >= N) return;
    if (!sel) { sel = { r, c }; draw(); return; }
    const adj = Math.abs(sel.r - r) + Math.abs(sel.c - c) === 1;
    if (!adj) { sel = { r, c }; draw(); return; }
    busy = true;
    const a = sel, b = { r, c };
    [grid[a.r][a.c], grid[b.r][b.c]] = [grid[b.r][b.c], grid[a.r][a.c]];
    if (findMatches().cells.size === 0) {
      [grid[a.r][a.c], grid[b.r][b.c]] = [grid[b.r][b.c], grid[a.r][a.c]];
      sel = null; busy = false; draw();
      messageEl.textContent = 'No match — try another swap.';
      return;
    }
    moves--; movesEl.textContent = String(moves);
    sel = null;
    restartEl.disabled = true;
    await resolve(r * N + c);
    restartEl.disabled = false;
    busy = false;
    if (moves <= 0 && findMatches().cells.size === 0) messageEl.textContent = 'Out of moves! Press New Board.';
    else messageEl.textContent = 'Nice! Cascades scored points.';
    draw();
  }

  function draw() {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#141a3a'); g.addColorStop(1, '#0a0c1d');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    for (let r = 0; r < N; r++)
      for (let c = 0; c < N; c++) {
        const x = c * TILE, y = r * TILE;
        if (sel && sel.r === r && sel.c === c) {
          ctx.strokeStyle = '#fff'; ctx.lineWidth = 3;
          roundRect(ctx, x + 3, y + 3, TILE - 6, TILE - 6, 8); ctx.stroke();
        }
        const v = grid[r][c];
        if (v < 0) continue;
        ctx.save(); ctx.shadowBlur = 12; ctx.shadowColor = COLORS[v % COLORS.length];
        ctx.fillStyle = COLORS[v % COLORS.length];
        roundRect(ctx, x + 6, y + 6, TILE - 12, TILE - 12, 10); ctx.fill();
        ctx.restore();
        ctx.fillStyle = 'rgba(255,255,255,0.35)';
        roundRect(ctx, x + 11, y + 11, TILE - 22, (TILE - 22) / 2, 6); ctx.fill();
        if (v >= COLORS.length) {
          ctx.save(); ctx.translate(x + TILE/2, y + TILE/2);
          ctx.fillStyle = '#242034'; ctx.strokeStyle = '#fff8cd'; ctx.lineWidth = 2.5;
          ctx.beginPath(); ctx.arc(0, 2, 10, 0, Math.PI*2); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(4, -7); ctx.quadraticCurveTo(4,-16,12,-13); ctx.stroke();
          ctx.restore();
        }
      }
  }

  function roundRect(c, x, y, w, h, r) {
    c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
  }

  canvas.addEventListener('click', onClick);
  restartEl.addEventListener('click', newGame);

  newGame();
})();
