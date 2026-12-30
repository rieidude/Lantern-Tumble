/* Lantern Tumble - difficulty playtest.
 *
 * Runs the engine's own bot over every level and reports how it plays:
 *   len     - length of the stored solution (moves a good level should take)
 *   greedy  - win rate of a careful player (sends a troupe matching a front
 *             lantern, tries another when the path is blocked)
 *   random  - win rate of a careless player (sends any movable troupe)
 *   taps    - average wasted taps (moves that bumped into something)
 *
 * Usage:
 *   npm i playwright && npx playwright install chromium
 *   python3 -m http.server 8123 &
 *   node playtest.js [fromLevel] [toLevel] [runs]
 */
const { chromium } = require('playwright');

const FROM = Number(process.argv[2] || 1);
const TO = Number(process.argv[3] || 100);
const RUNS = Number(process.argv[4] || 24);

(async () => {
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  page.on('pageerror', e => console.log('PAGEERROR', e.message));
  await page.goto(process.env.GAME_URL || 'http://localhost:8123/index.html', { waitUntil: 'load' });

  const rows = await page.evaluate(({ FROM, TO, RUNS }) => {
    const play = (state, rng, mode) => {
      let s = cloneState(state), guard = 0, blocked = 0;
      while (guard++ < 400) {
        if (s.status === 'win') return { win: true, blocked };
        if (s.status === 'stuck') return { win: false, blocked };
        const m = movableIds(s);
        if (!m.length) return { win: false, blocked };
        const fronts = s.rivers.filter(l => l.length).map(l => l[0].c);
        let pool = m;
        if (mode !== 'any') {
          const pref = m.filter(id => fronts.includes(s.troupes.find(t => t.id === id).colour));
          if (pref.length) pool = pref;
        }
        let moved = false;
        for (const id of shuffle(rng, pool)) {
          const r = applyMove(s, id);
          if (r.result === 'playing' || r.result === 'win') { s = r.state; moved = true; break; }
          blocked++;
        }
        if (!moved) return { win: false, blocked };
      }
      return { win: false, blocked };
    };
    const rate = (st, mode, n) => {
      let w = 0, bl = 0;
      for (let i = 0; i < n; i++) {
        const rng = mulberry32((i * 104729 + 7) >>> 0);
        const r = play(st, rng, mode);
        if (r.win) w++; bl += r.blocked;
      }
      return { win: w / n, blocked: bl / n };
    };
    const out = [];
    for (let lv = FROM; lv <= TO; lv++) {
      const g = findLevel(lv);
      if (!g) { out.push({ lv, err: 'no level' }); continue; }
      const st = g.state;
      const a = rate(st, 'front', RUNS), b = rate(st, 'any', RUNS);
      out.push({
        lv,
        len: g.solution.length,
        troupes: st.troupes.length,
        colours: new Set(st.troupes.map(t => t.colour)).size,
        rivers: st.rivers.length,
        sleepers: st.troupes.filter(t => t.sleepy).length,
        greedy: a.win, random: b.win, taps: a.blocked
      });
    }
    return out;
  }, { FROM, TO, RUNS });

  const pad = (s, n) => String(s).padStart(n);
  const pc = v => (v * 100).toFixed(0) + '%';
  console.log(['lv', 'len', 'trp', 'col', 'riv', 'slp', 'greedy', 'random', 'taps'].map((h, i) => pad(h, i ? 6 : 3)).join(' '));
  for (const r of rows) {
    console.log([pad(r.lv, 3), pad(r.len, 6), pad(r.troupes, 6), pad(r.colours, 6), pad(r.rivers, 6),
      pad(r.sleepers, 6), pad(pc(r.greedy), 6), pad(pc(r.random), 6), pad(r.taps.toFixed(2), 6)].join(' '));
  }

  const bands = [[1, 10], [11, 30], [31, 50], [51, 70], [71, 100]];
  console.log('\nband        len(med)  greedy(avg/min)  random(avg)  taps(avg)');
  for (const [a, b] of bands) {
    const s = rows.filter(r => r.lv >= a && r.lv <= b);
    const med = s.map(r => r.len).sort((x, y) => x - y)[Math.floor(s.length / 2)];
    const avg = k => s.reduce((x, r) => x + r[k], 0) / s.length;
    console.log([String(a + '-' + b).padEnd(12), String(med).padStart(8),
      (pc(avg('greedy')) + ' / ' + pc(Math.min(...s.map(r => r.greedy)))).padStart(17),
      pc(avg('random')).padStart(13), avg('taps').toFixed(2).padStart(10)].join(' '));
  }
  await browser.close();
})();
