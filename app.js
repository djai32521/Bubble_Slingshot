/* 버블 슬링샷 — Google AI Studio(Gemini API)로 만든 새총 버블 슈터
 * 서버 없이 브라우저에서 Gemini REST API를 직접 호출합니다(키가 없어도 게임은 전부 플레이 가능).
 * 손 추적은 선택 기능(MediaPipe Tasks Vision, 버튼을 눌렀을 때만 로드). */
(() => {
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const API = "https://generativelanguage.googleapis.com/v1beta/models/";
const Q = new URLSearchParams(location.search);
const DEMO = Q.has("demo");
const state = {
  lang: Q.get("lang") || localStorage.getItem("bubble.lang") || "ko",
  key: localStorage.getItem("bubble.key") || "",
  model: localStorage.getItem("bubble.model") || "gemini-4-neon",
  sound: localStorage.getItem("bubble.sound") !== "off",
  best: +localStorage.getItem("bubble.best") || 0,
};
if (!I18N[state.lang]) state.lang = "ko";
const t = (k, v = {}) => String(I18N[state.lang][k] ?? k).replace(/\{(\w+)\}/g, (_, x) => v[x] ?? "");
const esc = (s = "") => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rand = (a, b) => a + Math.random() * (b - a);
function toast(msg) { const el = $("#toast"); el.textContent = msg; el.classList.add("on"); clearTimeout(toast.h); toast.h = setTimeout(() => el.classList.remove("on"), 2800); }
function pop(msg) { const el = $("#pop"); el.textContent = msg; el.classList.remove("on"); void el.offsetWidth; el.classList.add("on"); }
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------- Gemini ---------- */
async function gemini(text, schema, temperature = 0.7) {
  if (!state.key) throw new Error(t("needKey"));
  const body = { contents: [{ role: "user", parts: [{ text }] }], generationConfig: { temperature } };
  if (schema) Object.assign(body.generationConfig, { responseMimeType: "application/json", responseSchema: schema });
  const r = await fetch(API + encodeURIComponent(state.model) + ":generateContent", {
    method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": state.key }, body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error?.message || r.statusText);
  const out = j.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "";
  return schema ? JSON.parse(out) : out;
}
const ADVICE_SCHEMA = {
  type: "OBJECT",
  properties: {
    choice: { type: "INTEGER", description: "고른 후보 샷의 id" },
    reason: { type: "STRING", description: "왜 이 샷인지 1~2문장(숫자 인용)" },
    tip: { type: "STRING", description: "다음 몇 수를 위한 전략 팁 한 문장" },
    mood: { type: "STRING", enum: ["calm", "excited", "worried"] },
  },
  required: ["choice", "reason", "tip", "mood"],
};
const STAGE_SCHEMA = {
  type: "OBJECT",
  properties: {
    title: { type: "STRING" },
    intro: { type: "STRING", description: "문어 선장의 스테이지 소개 한 문장" },
    rows: { type: "ARRAY", minItems: 5, maxItems: 9, items: { type: "STRING", description: "짝수 번째 줄 11글자, 홀수 번째 줄 10글자. R O Y G B P 또는 ." } },
  },
  required: ["title", "intro", "rows"],
};

/* ---------- 사운드(WebAudio 합성) ---------- */
let AC = null;
function tone(f, d, type = "sine", vol = 0.15, slide = 0, delay = 0) {
  if (!state.sound) return;
  try {
    AC = AC || new (window.AudioContext || window.webkitAudioContext)();
    const t0 = AC.currentTime + delay, o = AC.createOscillator(), g = AC.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t0); if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, f + slide), t0 + d);
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
    o.connect(g).connect(AC.destination); o.start(t0); o.stop(t0 + d + 0.02);
  } catch { /* 오디오 미지원 */ }
}
const SFX = {
  shoot: () => tone(260, 0.18, "triangle", 0.14, 380),
  stick: () => tone(180, 0.07, "square", 0.06),
  pop: (n) => { for (let i = 0; i < Math.min(n, 8); i++) tone(520 + i * 90, 0.09, "sine", 0.12, 300, i * 0.045); },
  drop: () => tone(700, 0.35, "triangle", 0.1, -500),
  ceiling: () => { tone(110, 0.3, "sawtooth", 0.08); tone(90, 0.35, "sawtooth", 0.08, 0, 0.12); },
  clear: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.18, "square", 0.08, 0, i * 0.1)),
  over: () => [392, 330, 262].forEach((f, i) => tone(f, 0.25, "triangle", 0.12, 0, i * 0.16)),
  swap: () => tone(600, 0.06, "sine", 0.1, 200), advice: () => [880, 1175].forEach((f, i) => tone(f, 0.1, "sine", 0.1, 0, i * 0.08)),
};

/* ---------- 보드 ---------- */
const COLS = 11, R = 20, D = 40, ROWH = R * Math.sqrt(3), W = COLS * D, H = 680, ROWS = 18;
const LX = W / 2, LY = H - 74, DEADLINE = H - 150, MISS_MAX = 6;
const COLORS = [
  { k: "R", c: "#ff5d6c", d: "#c9304a" }, { k: "O", c: "#ff9f43", d: "#d0691a" }, { k: "Y", c: "#ffd93d", d: "#c9a106" },
  { k: "G", c: "#4cd99a", d: "#1f9c66" }, { k: "B", c: "#4db8ff", d: "#1f7fc7" }, { k: "P", c: "#b583ff", d: "#7a4bd1" },
];
const KEYIDX = Object.fromEntries(COLORS.map((c, i) => [c.k, i]));
const cv = $("#cv"), g = cv.getContext("2d");
const colsIn = (r) => (r % 2 ? COLS - 1 : COLS);
let grid = [], top = 0;
const cellXY = (r, c) => [R + c * D + (r % 2 ? R : 0), top + R + r * ROWH];
function nbrs(r, c) {
  const o = r % 2 ? [[-1, 0], [-1, 1], [0, -1], [0, 1], [1, 0], [1, 1]] : [[-1, -1], [-1, 0], [0, -1], [0, 1], [1, -1], [1, 0]];
  return o.map(([a, b]) => [r + a, c + b]).filter(([y, x]) => y >= 0 && y < ROWS && x >= 0 && x < colsIn(y));
}
const occ = (r, c) => grid[r]?.[c] != null;
function emptyGrid() { return Array.from({ length: ROWS }, (_, r) => Array(colsIn(r)).fill(null)); }
function loadRows(rows) {
  grid = emptyGrid(); top = 0;
  rows.forEach((s, r) => { if (r >= ROWS) return; for (let c = 0; c < colsIn(r); c++) { const k = KEYIDX[s[c]]; grid[r][c] = k == null ? null : k; } });
  removeFloaters(true);
}
function genRows(n, ncol, seed) {
  let s = seed;
  const rnd = () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
  const rows = [];
  for (let r = 0; r < n; r++) {
    let line = "";
    for (let c = 0; c < colsIn(r); c++) {
      const prevRow = rows[r - 1], up = prevRow ? prevRow[Math.min(prevRow.length - 1, c)] : null;
      const left = line[c - 1];
      const k = rnd() < 0.45 && left ? left : rnd() < 0.35 && up ? up : COLORS[Math.floor(rnd() * ncol)].k;
      line += k;
    }
    rows.push(line);
  }
  return rows;
}
const STAGES = [
  { id: "s1", title: { ko: "산호초 입구", en: "Reef Gate" }, rows: ["RRBBYYGGRRB", "RBBYYGGRRB", "YYGGRRBBYYG", "YGGRRBBYYG", "BBRRGGYYBBR"] },
  { id: "s2", title: { ko: "해초 숲", en: "Kelp Forest" }, rows: genRows(6, 4, 7) },
  { id: "s3", title: { ko: "하트 바위", en: "Heart Rock" }, rows: ["BBRRBBBRRBB", "BRRRRBRRRR", "BRRRRRRRRRB", "BRRRRRRRRB", "BBRRRRRRRBB", ".BRRRRRRB.", "..BRRRRRB..", "...BRRB...", "....BRB...."] },
  { id: "s4", title: { ko: "진주 동굴", en: "Pearl Cave" }, rows: genRows(7, 5, 42) },
  { id: "s5", title: { ko: "심해 왕국", en: "Deep Kingdom" }, rows: genRows(8, 6, 2026) },
];
const DEMO_STAGES = {
  rainbow: { title: { ko: "바닷속 무지개", en: "Undersea Rainbow" }, intro: { ko: "일곱 빛깔… 아니 여섯 빛깔 무지개다! 한 줄씩 위에서부터 걷어 내 봐!", en: "A six-color rainbow! Peel it off one band at a time from the top!" },
    rows: ["RRRRRRRRRRR", "OOOOOOOOOO", "YYYYYYYYYYY", "GGGGGGGGGG", "BBBBBBBBBBB", "PPPPPPPPPP"] },
  melon: { title: { ko: "시원한 수박", en: "Cool Watermelon" }, intro: { ko: "초록 껍질 속 빨간 속살! 껍질을 맞히면 속살이 우르르 떨어져!", en: "Green rind, red inside! Hit the rind and the fruit comes tumbling down!" },
    rows: ["GGGGGGGGGGG", "GRRRRRRRRG", "GRRPRRRPRRG", "GRRRRRRRRG", ".GRRPRRRRG.", "..GRRRRRG..", "...GGGGGG..", "....GGG...."] },
  smile: { title: { ko: "웃는 해파리", en: "Smiling Jelly" }, intro: { ko: "해파리가 웃고 있어! 눈(파랑)을 먼저 터뜨리면 표정이 바뀔걸?", en: "The jelly is smiling! Pop the blue eyes first and watch its face change!" },
    rows: ["YYYYYYYYYYY", "YYYYYYYYYY", "YYBBYYYBBYY", "YYBBYYBBYY", "YYYYYYYYYYY", "YRYYYYYYRY", "YYRRRRRRYYY", "YYYYYYYYYY"] },
};

/* ---------- 게임 상태 ---------- */
const G = { mode: "menu", stageIdx: 0, stage: null, score: 0, shots: 0, pops: 0, drops: 0, misses: 0, maxCombo: 0, combo: 0, cur: 0, next: 1, angle: Math.PI / 2, pull: 0, shot: null, advice: null, aiStage: null, time: 0 };
const fx = [], falling = [];
function colorsLeft() { const s = new Set(); grid.forEach((row) => row.forEach((v) => v != null && s.add(v))); return [...s]; }
function randColor() { const l = colorsLeft(); return l.length ? l[Math.floor(Math.random() * l.length)] : 0; }
function startStage(idx, custom) {
  G.stageIdx = idx; G.stage = custom || STAGES[idx % STAGES.length];
  loadRows(G.stage.rows); G.misses = 0; G.shot = null; G.advice = null; G.combo = 0;
  G.cur = randColor(); G.next = randColor(); G.mode = "play"; G.angle = Math.PI / 2;
  $("#menuScr").hidden = true; $("#endScr").hidden = true;
  $("#hName").textContent = "🪸 " + stageTitle(G.stage);
  setAdvice(custom?.intro ? (custom.intro[state.lang] || custom.intro) : t("stageIntro", { name: stageTitle(G.stage) }), custom?.src || "");
  hud();
}
const stageTitle = (s) => (typeof s.title === "string" ? s.title : s.title[state.lang] || s.title.ko);
function newGame(handMode) { G.score = 0; G.shots = 0; G.pops = 0; G.drops = 0; G.maxCombo = 0; startStage(0); if (handMode) startHands(); }

/* ---------- 궤적 시뮬레이션(실제 발사·조준선·AI 후보 모두 같은 함수) ---------- */
function hitAny(x, y) {
  const r0 = Math.floor((y - top - R) / ROWH);
  for (let r = Math.max(0, r0 - 1); r <= Math.min(ROWS - 1, r0 + 2); r++)
    for (let c = 0; c < colsIn(r); c++) if (grid[r][c] != null) { const [cx, cy] = cellXY(r, c); if ((cx - x) ** 2 + (cy - y) ** 2 < (D * 0.86) ** 2) return true; }
  return false;
}
function snap(x, y) {
  let r = clamp(Math.round((y - top - R) / ROWH), 0, ROWS - 1);
  let c = clamp(Math.round((x - R - (r % 2 ? R : 0)) / D), 0, colsIn(r) - 1);
  const cands = [[r, c], ...nbrs(r, c)];
  const valid = ([a, b]) => !occ(a, b) && (a === 0 || nbrs(a, b).some(([p, q]) => occ(p, q)));
  let best = null, bd = 1e9;
  for (const rc of cands) if (valid(rc)) { const [cx, cy] = cellXY(...rc); const d = (cx - x) ** 2 + (cy - y) ** 2; if (d < bd) { bd = d; best = rc; } }
  if (!best) for (let a = 0; a < ROWS; a++) for (let b = 0; b < colsIn(a); b++) if (valid([a, b])) { const [cx, cy] = cellXY(a, b); const d = (cx - x) ** 2 + (cy - y) ** 2; if (d < bd) { bd = d; best = [a, b]; } }
  return best;
}
function simulate(angle) {
  let x = LX, y = LY, dx = Math.cos(angle), dy = -Math.sin(angle), bounces = 0;
  const pts = [[x, y]];
  for (let i = 0; i < 1500; i++) {
    x += dx * 4; y += dy * 4;
    if (x < R) { x = 2 * R - x; dx = -dx; bounces++; pts.push([R, y]); }
    else if (x > W - R) { x = 2 * (W - R) - x; dx = -dx; bounces++; pts.push([W - R, y]); }
    if (y - R <= top || hitAny(x, y)) break;
  }
  pts.push([x, y]);
  return { pts, cell: snap(x, y), bounces, angle };
}
function cluster(r, c, color) {
  const seen = new Set([r + "," + c]), out = [[r, c]], q = [[r, c]];
  while (q.length) { const [a, b] = q.pop(); for (const [p, s] of nbrs(a, b)) { const k = p + "," + s; if (!seen.has(k) && grid[p][s] === color) { seen.add(k); out.push([p, s]); q.push([p, s]); } } }
  return out;
}
function floaters() {
  const seen = new Set(), q = [];
  for (let c = 0; c < colsIn(0); c++) if (occ(0, c)) { seen.add("0," + c); q.push([0, c]); }
  while (q.length) { const [a, b] = q.pop(); for (const [p, s] of nbrs(a, b)) { const k = p + "," + s; if (!seen.has(k) && occ(p, s)) { seen.add(k); q.push([p, s]); } } }
  const out = []; for (let r = 0; r < ROWS; r++) for (let c = 0; c < colsIn(r); c++) if (occ(r, c) && !seen.has(r + "," + c)) out.push([r, c]);
  return out;
}
function removeFloaters(silent) { const f = floaters(); for (const [r, c] of f) { if (!silent) { const [x, y] = cellXY(r, c); falling.push({ x, y, vx: rand(-60, 60), vy: rand(-80, 20), color: grid[r][c] }); } grid[r][c] = null; } return f.length; }
function evaluate(cell, color) {
  if (!cell) return { pops: 0, drops: 0, same: 0 };
  const [r, c] = cell; grid[r][c] = color;
  const cl = cluster(r, c, color); let pops = 0, drops = 0; const saved = [];
  if (cl.length >= 3) { pops = cl.length; for (const [a, b] of cl) { saved.push([a, b, grid[a][b]]); grid[a][b] = null; } const f = floaters(); drops = f.length; }
  for (const [a, b, v] of saved) grid[a][b] = v;
  grid[r][c] = null;
  const same = nbrs(r, c).filter(([a, b]) => grid[a][b] === color).length;
  return { pops: pops ? pops - 1 : 0, drops, same };
}

/* ---------- 발사 ---------- */
function fire() {
  if (G.mode !== "play" || G.shot) return;
  const sim = simulate(G.angle);
  if (!sim.cell) return;
  G.shot = { ...sim, color: G.cur, seg: 0, x: LX, y: LY, dist: 0 }; G.cur = G.next; G.next = randColor(); G.shots++; G.advice = null; G.pull = 0;
  SFX.shoot();
}
function land() {
  const { cell, color } = G.shot; G.shot = null;
  const [r, c] = cell; grid[r][c] = color; SFX.stick();
  const cl = cluster(r, c, color);
  if (cl.length >= 3) {
    for (const [a, b] of cl) { const [x, y] = cellXY(a, b); fx.push({ x, y, t: 0, color: grid[a][b] }); grid[a][b] = null; }
    const dropped = removeFloaters(false);
    G.combo++; G.maxCombo = Math.max(G.maxCombo, G.combo);
    const pts = cl.length * 10 + dropped * 20 * (1 + Math.floor(dropped / 5)) + (G.combo > 1 ? (G.combo - 1) * 15 : 0);
    G.score += pts; G.pops += cl.length; G.drops += dropped; G.misses = 0;
    SFX.pop(cl.length); if (dropped) setTimeout(SFX.drop, 150);
    pop(dropped >= 4 ? t("bigDrop", { n: dropped, p: pts }) : G.combo > 1 ? t("comboPop", { n: G.combo, p: pts }) : "+" + pts);
  } else {
    G.combo = 0; G.misses++;
    if (G.misses >= MISS_MAX) { G.misses = 0; top += ROWH; SFX.ceiling(); toast(t("ceilingDown")); }
  }
  if (!colorsLeft().length) return endStage(true);
  for (let a = 0; a < ROWS; a++) for (let b = 0; b < colsIn(a); b++) if (occ(a, b) && cellXY(a, b)[1] + R > DEADLINE) return endStage(false);
  if (!colorsLeft().includes(G.cur)) G.cur = randColor();
  if (!colorsLeft().includes(G.next)) G.next = randColor();
  hud();
}
function endStage(win) {
  G.mode = win ? "clear" : "over";
  if (win) G.score += 500;
  if (G.score > state.best) { state.best = G.score; localStorage.setItem("bubble.best", state.best); }
  (win ? SFX.clear : SFX.over)(); hud();
  setTimeout(() => {
    $("#endKick").textContent = win ? t("clearKick") : t("overKick");
    $("#endTitle").innerHTML = win ? t("clearTitle", { name: esc(stageTitle(G.stage)) }) : t("overTitle");
    $("#endKpis").innerHTML = [[t("score"), G.score.toLocaleString()], [t("kShots"), G.shots], [t("kDrops"), G.drops], [t("kCombo"), "x" + G.maxCombo]].map(([k, v]) => `<div class="kpi"><span>${k}</span><b>${v}</b></div>`).join("");
    $("#nextBtn").textContent = win ? t("nextStage") : t("retry");
    $("#endScr").hidden = false;
  }, win ? 900 : 600);
}
function swap() { if (G.mode !== "play" || G.shot) return; [G.cur, G.next] = [G.next, G.cur]; G.advice = null; SFX.swap(); }

/* ---------- AI 샷 어드바이저 ---------- */
function candidates() {
  const byCell = new Map();
  for (let a = 8; a <= 172; a += 1.5) {
    const sim = simulate((a * Math.PI) / 180); if (!sim.cell) continue;
    const k = sim.cell.join(",");
    const prev = byCell.get(k);
    if (!prev || sim.bounces < prev.bounces || (sim.bounces === prev.bounces && Math.abs(a - 90) < Math.abs(prev.deg - 90))) byCell.set(k, { ...sim, deg: a });
  }
  const list = [...byCell.values()].map((s) => ({ ...s, ...evaluate(s.cell, G.cur) }));
  list.forEach((s) => { const [, y] = cellXY(...s.cell); s.depth = Math.round((DEADLINE - y) / ROWH); s.value = s.pops * 10 + s.drops * 22 + s.same * 4 - s.bounces * 2; });
  list.sort((a, b) => b.value - a.value);
  return list.slice(0, 7).map((s, i) => ({ ...s, id: i + 1 }));
}
function boardText() {
  return grid.map((row, r) => (r % 2 ? " " : "") + row.map((v) => (v == null ? "." : COLORS[v].k)).join(" ")).filter((l) => /[A-Z]/.test(l)).join("\n");
}
function setAdvice(html, src) { $("#advice").innerHTML = html; $("#advSrc").textContent = src || ""; }
async function askAdvice() {
  if (G.mode !== "play" || G.shot) return;
  const list = candidates();
  if (!list.length) return;
  const btn = $("#adviceBtn"); btn.disabled = true; setAdvice(t("thinking"), "");
  try {
    let pick, reason, tip, src;
    if (DEMO || !state.key) {
      await wait(DEMO ? 650 : 150);
      pick = list[0];
      const name = t("c_" + COLORS[G.cur].k);
      reason = pick.drops ? t("demoReasonDrop", { color: name, pops: pick.pops + 1, drops: pick.drops, deg: Math.round(pick.deg) })
        : pick.pops ? t("demoReasonPop", { color: name, pops: pick.pops + 1, deg: Math.round(pick.deg), b: pick.bounces ? t("bankShot") : "" })
          : t("demoReasonSetup", { color: name, deg: Math.round(pick.deg), same: pick.same });
      tip = t(G.misses >= 4 ? "tipCeiling" : pick.bounces ? "tipBank" : "tipDrop");
      src = DEMO ? t("srcDemo") : t("srcLocal");
    } else {
      const r = await gemini(`너는 버블 슈터 게임의 노련한 코치 '문어 선장 옥토'다. 아래 보드와 후보 샷 중 가장 좋은 것을 고르고 이유를 설명하라.
규칙: 같은 색 3개 이상이 붙으면 터짐(pops는 기존 버블 수), 천장과 끊긴 버블은 떨어짐(drops, 점수 2배), 못 터뜨린 샷이 ${MISS_MAX}번 쌓이면 천장이 한 칸 내려옴(현재 ${G.misses}번).
현재 버블: ${COLORS[G.cur].k}, 다음 버블: ${COLORS[G.next].k} (교체 가능). 색 코드 R빨강 O주황 Y노랑 G초록 B파랑 P보라.
보드(위가 천장, 홀수 줄은 반 칸 오른쪽):
${boardText()}
후보(JSON, 각도는 도 단위·90=정면, bounces=벽 튕김 수, same=붙는 같은 색 이웃 수, depth=데드라인까지 남은 줄):
${JSON.stringify(list.map((s) => ({ id: s.id, angle: Math.round(s.deg), cell: s.cell, pops: s.pops, drops: s.drops, same: s.same, bounces: s.bounces, depth: s.depth })))}
단순히 점수만 보지 말고 다음 버블(${COLORS[G.next].k})과 천장 압박까지 고려하라. reason은 숫자를 인용해 1~2문장, tip은 한 문장. 모든 텍스트는 ${t("lang")}로, 친근한 해적 선장 말투.`, ADVICE_SCHEMA, 0.6);
      pick = list.find((s) => s.id === +r.choice) || list[0]; reason = r.reason; tip = r.tip; src = "Gemini · " + state.model;
    }
    G.advice = pick; G.angle = (pick.deg * Math.PI) / 180;
    setAdvice(`<b>${Math.round(pick.deg)}°</b> — ${esc(reason)}`, src); $("#tip").textContent = "💡 " + tip; SFX.advice();
  } catch (e) { setAdvice(`${t("fail")}: ${esc(e.message)}`, ""); }
  btn.disabled = false;
}
async function genStage(theme) {
  theme = theme.trim(); if (!theme) { toast(t("genEmpty")); return; }
  if (!DEMO && !state.key) { toast(t("needKey")); openKey(); return; }
  const btn = $("#genBtn"); btn.disabled = true; btn.textContent = t("generating");
  try {
    let st;
    if (DEMO) {
      await wait(800); const low = theme.toLowerCase();
      const k = /수박|melon/.test(low) ? "melon" : /웃|smile|해파리|jelly|얼굴|face/.test(low) ? "smile" : "rainbow";
      st = { ...DEMO_STAGES[k], src: t("srcDemo") };
    } else {
      const r = await gemini(`버블 슈터 스테이지를 '버블로 그린 그림'으로 디자인하라. 테마: "${theme}".
격자: 육각형 배치, 짝수 번째 줄(0,2,4…)은 정확히 11글자, 홀수 번째 줄은 정확히 10글자(반 칸 오른쪽). 6~9줄.
글자: R빨강 O주황 Y노랑 G초록 B파랑 P보라, 빈칸은 '.'. 첫 줄은 빈칸 없이 채우고, 모든 버블은 위쪽 줄과 이어져야 함(공중에 뜬 버블 금지).
색은 3~6가지, 같은 색 덩어리가 적당히 있어 깰 수 있게. title과 intro(문어 선장의 한마디)는 ${t("lang")}로.`, STAGE_SCHEMA, 0.9);
      const rows = (r.rows || []).slice(0, 9).map((s, i) => String(s).toUpperCase().replace(/[^ROYGBP.]/g, ".").slice(0, colsIn(i)).padEnd(colsIn(i), "."));
      if (rows.length < 3 || !rows[0].replace(/\./g, "").length) throw new Error("bad stage");
      st = { title: r.title || theme, intro: r.intro || "", rows, src: "Gemini · " + state.model };
    }
    G.score = G.mode === "play" ? G.score : 0;
    startStage(G.stageIdx, { ...st, id: "ai" }); toast(t("genDone", { name: stageTitle(st) })); $("#genIn").value = "";
  } catch (e) { toast(`${t("fail")}: ${e.message}`); }
  btn.disabled = false; btn.textContent = t("gen");
}

/* ---------- 입력: 마우스/터치(새총·클릭), 키보드 ---------- */
const keys = new Set();
let drag = null, hover = null;
function toBoard(e) { const r = cv.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H]; }
function aimAt(x, y) { if (y < LY - 10) G.angle = clamp(Math.atan2(LY - y, x - LX), 0.14, Math.PI - 0.14); }
function aimPull(x, y) { G.pull = clamp(Math.hypot(x - LX, y - LY), 0, 70); const ang = Math.atan2(y - LY, LX - x); if (G.pull > 8 && ang > 0.1 && ang < Math.PI - 0.1) G.angle = clamp(ang, 0.14, Math.PI - 0.14); }
cv.addEventListener("pointerdown", (e) => {
  if (G.mode !== "play") return;
  const [x, y] = toBoard(e); cv.setPointerCapture(e.pointerId);
  if (Math.hypot(x - LX, y - LY) < 80) drag = { mode: "sling" }; else { drag = { mode: "aim" }; aimAt(x, y); }
});
cv.addEventListener("pointermove", (e) => {
  const [x, y] = toBoard(e); hover = [x, y];
  if (G.mode !== "play") return;
  if (drag?.mode === "sling") aimPull(x, y); else if (drag?.mode === "aim" || e.pointerType === "mouse") aimAt(x, y);
});
cv.addEventListener("pointerup", (e) => {
  if (!drag) return; const d = drag; drag = null;
  if (d.mode === "sling") { if (G.pull > 22) fire(); G.pull = 0; } else fire();
});
cv.addEventListener("pointerleave", () => { hover = null; });
const KEYMAP = { ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right" };
addEventListener("keydown", (e) => {
  if (e.target.matches("input,textarea,select")) return;
  if (KEYMAP[e.code]) { keys.add(KEYMAP[e.code]); e.preventDefault(); }
  if (e.code === "Space" || e.code === "ArrowUp") { e.preventDefault(); fire(); }
  if (e.code === "KeyX" || e.code === "ShiftLeft") swap();
  if (e.code === "KeyH") askAdvice();
  if (e.code === "Enter" && G.mode === "menu") newGame(false);
});
addEventListener("keyup", (e) => KEYMAP[e.code] && keys.delete(KEYMAP[e.code]));
addEventListener("blur", () => keys.clear());

/* ---------- 손 추적(선택) — 엄지·검지를 오므리면 새총을 잡고, 놓으면 발사 ---------- */
const HAND = { on: false, lm: null, video: $("#cam"), pinch: false, start: null, pt: null, last: -1 };
async function startHands() {
  if (HAND.on) { stopHands(); return; }
  try {
    toast(t("handLoading"));
    const V = "0.10.14";
    const vision = await import(`https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${V}/vision_bundle.mjs`);
    const files = await vision.FilesetResolver.forVisionTasks(`https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${V}/wasm`);
    HAND.lm = await vision.HandLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task", delegate: "GPU" },
      runningMode: "VIDEO", numHands: 1,
    });
    const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: "user" } });
    HAND.video.srcObject = stream; await HAND.video.play(); HAND.video.hidden = false; HAND.on = true;
    $("#handBtn").classList.add("on"); $("#handBtn").textContent = t("handOff"); toast(t("handReady"));
  } catch (e) { toast(t("handFail")); console.warn("hand tracking:", e.message); stopHands(); }
}
function stopHands() {
  HAND.on = false; HAND.video.srcObject?.getTracks().forEach((tr) => tr.stop()); HAND.video.srcObject = null; HAND.video.hidden = true; HAND.pt = null;
  $("#handBtn").classList.remove("on"); $("#handBtn").textContent = t("handOn");
}
function updateHands() {
  if (!HAND.on || !HAND.lm || HAND.video.readyState < 2 || HAND.video.currentTime === HAND.last) return;
  HAND.last = HAND.video.currentTime;
  const res = HAND.lm.detectForVideo(HAND.video, performance.now());
  const lm = res.landmarks?.[0];
  if (!lm) { HAND.pt = null; return; }
  const th = lm[4], ix = lm[8], wr = lm[0], mk = lm[9];
  const size = Math.hypot(wr.x - mk.x, wr.y - mk.y) || 0.1;
  const pinch = Math.hypot(th.x - ix.x, th.y - ix.y) / size < 0.45;
  const x = (1 - (th.x + ix.x) / 2) * W, y = ((th.y + ix.y) / 2) * H;
  HAND.pt = [x, y, pinch];
  if (G.mode !== "play") return;
  if (pinch && !HAND.pinch) HAND.start = [x, y];
  if (pinch && HAND.start) { const dx = x - HAND.start[0], dy = y - HAND.start[1]; aimPull(LX + dx * 1.4, LY + dy * 1.4); }
  else if (!pinch) aimAt(x, Math.min(y, LY - 40));
  if (!pinch && HAND.pinch) { if (G.pull > 22) fire(); G.pull = 0; HAND.start = null; }
  HAND.pinch = pinch;
}

/* ---------- 그리기 ---------- */
function bubble(x, y, ci, r = R - 1, face = true, alpha = 1) {
  const col = COLORS[ci]; g.globalAlpha = alpha;
  const gr = g.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
  gr.addColorStop(0, "#ffffff"); gr.addColorStop(0.25, col.c); gr.addColorStop(1, col.d);
  g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  g.strokeStyle = "rgba(255,255,255,.45)"; g.lineWidth = 1.5; g.stroke();
  g.fillStyle = "rgba(255,255,255,.75)"; g.beginPath(); g.ellipse(x - r * 0.38, y - r * 0.45, r * 0.22, r * 0.13, -0.6, 0, Math.PI * 2); g.fill();
  if (face) { g.fillStyle = "rgba(20,20,40,.55)"; g.beginPath(); g.arc(x - r * 0.25, y + r * 0.05, r * 0.09, 0, 7); g.arc(x + r * 0.25, y + r * 0.05, r * 0.09, 0, 7); g.fill(); }
  g.globalAlpha = 1;
}
const seaBubbles = Array.from({ length: 26 }, () => ({ x: rand(0, W), y: rand(0, H), r: rand(1.5, 4), s: rand(10, 28) }));
function drawSea() {
  const bg = g.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, "#0e6ea3"); bg.addColorStop(0.6, "#0a4a74"); bg.addColorStop(1, "#06304d");
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  g.save(); g.globalAlpha = 0.08; g.fillStyle = "#fff";
  for (let k = 0; k < 5; k++) { const x = ((k * 110 + G.time * 12) % (W + 200)) - 100; g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 50, 0); g.lineTo(x - 60, H); g.lineTo(x - 100, H); g.fill(); }
  g.restore();
  for (const b of seaBubbles) { b.y -= b.s * 0.016; if (b.y < -5) { b.y = H + 5; b.x = rand(0, W); } g.strokeStyle = "rgba(255,255,255,.25)"; g.beginPath(); g.arc(b.x + Math.sin(G.time + b.y * 0.05) * 3, b.y, b.r, 0, 7); g.stroke(); }
  // 모래·산호
  g.fillStyle = "#c9a66b"; g.beginPath(); g.moveTo(0, H); for (let x = 0; x <= W; x += 20) g.lineTo(x, H - 30 - Math.sin(x * 0.03) * 8); g.lineTo(W, H); g.fill();
  g.fillStyle = "#ff7a8a"; for (const [x, h] of [[30, 60], [52, 40], [400, 54], [418, 36]]) { g.fillRect(x, H - 30 - h, 7, h); g.beginPath(); g.arc(x + 3.5, H - 30 - h, 7, 0, 7); g.fill(); }
  g.strokeStyle = "#3fbf7f"; g.lineWidth = 5; g.lineCap = "round";
  for (const bx of [80, 360]) for (let k = 0; k < 3; k++) { g.beginPath(); g.moveTo(bx + k * 9, H - 26); for (let y = 0; y < 70; y += 10) g.lineTo(bx + k * 9 + Math.sin(G.time * 2 + y * 0.1 + k) * 5, H - 26 - y); g.stroke(); }
}
function drawCeiling() {
  g.fillStyle = "#3b2a4d"; g.fillRect(0, 0, W, top + 4);
  g.fillStyle = "#5b3f73"; for (let x = 0; x < W; x += 22) { g.beginPath(); g.moveTo(x, top + 4); g.lineTo(x + 11, top + 14); g.lineTo(x + 22, top + 4); g.fill(); }
}
function drawGuide() {
  if (G.mode !== "play" || G.shot) return;
  const show = (sim, color, dash) => {
    g.save(); g.strokeStyle = color; g.lineWidth = 3; g.setLineDash(dash); g.lineDashOffset = -G.time * 40;
    g.beginPath(); sim.pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); g.restore();
    if (sim.cell) { const [x, y] = cellXY(...sim.cell); g.strokeStyle = color; g.lineWidth = 2.5; g.beginPath(); g.arc(x, y, R - 2, 0, 7); g.stroke(); }
  };
  if (G.advice) {
    show(simulate((G.advice.deg * Math.PI) / 180), "#ffd166", [2, 8]);
    const [x, y] = cellXY(...G.advice.cell); g.fillStyle = "#ffd166"; g.font = "bold 13px system-ui"; g.textAlign = "center"; g.fillText("AI", x, y - R - 6);
  }
  show(simulate(G.angle), "rgba(255,255,255,.75)", [6, 9]);
}
function drawLauncher() {
  const dir = [Math.cos(G.angle), -Math.sin(G.angle)], pull = G.pull;
  const bx = LX - dir[0] * pull * 0.6, by = LY - dir[1] * pull * 0.6;
  // 새총(산호 가지)
  g.strokeStyle = "#8a5a3c"; g.lineWidth = 10; g.lineCap = "round";
  g.beginPath(); g.moveTo(LX, H - 8); g.lineTo(LX, LY + 30); g.moveTo(LX, LY + 32); g.lineTo(LX - 30, LY - 4); g.moveTo(LX, LY + 32); g.lineTo(LX + 30, LY - 4); g.stroke();
  g.strokeStyle = "#ff9fb0"; g.lineWidth = 4;
  g.beginPath(); g.moveTo(LX - 30, LY - 4); g.lineTo(bx, by + 6); g.lineTo(LX + 30, LY - 4); g.stroke();
  if (!G.shot) bubble(bx, by, G.cur);
  // 다음 버블(조개 껍데기)
  g.fillStyle = "#ffe3c2"; g.beginPath(); g.ellipse(LX + 120, LY + 30, 30, 16, 0, 0, Math.PI); g.fill();
  bubble(LX + 120, LY + 16, G.next, R - 5);
  g.fillStyle = "rgba(255,255,255,.8)"; g.font = "bold 12px system-ui"; g.textAlign = "center"; g.fillText(t("nextLbl"), LX + 120, LY + 62);
  // 문어 선장
  const ox = 62, oy = LY + 22, bob = Math.sin(G.time * 2.4) * 3;
  g.fillStyle = "#c86bd6";
  for (let k = 0; k < 5; k++) { g.beginPath(); const tx = ox - 22 + k * 11; g.moveTo(tx - 4, oy + bob); g.quadraticCurveTo(tx + Math.sin(G.time * 3 + k) * 8, oy + 22 + bob, tx + 4, oy + 34 + bob); g.lineTo(tx + 6, oy + bob); g.fill(); }
  g.beginPath(); g.ellipse(ox, oy - 8 + bob, 28, 26, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = "#fff"; g.beginPath(); g.arc(ox - 10, oy - 10 + bob, 7, 0, 7); g.arc(ox + 10, oy - 10 + bob, 7, 0, 7); g.fill();
  const lx = Math.cos(G.angle) * 2.5, ly = -Math.sin(G.angle) * 2.5;
  g.fillStyle = "#222"; g.beginPath(); g.arc(ox - 10 + lx, oy - 10 + bob + ly, 3.4, 0, 7); g.arc(ox + 10 + lx, oy - 10 + bob + ly, 3.4, 0, 7); g.fill();
  g.fillStyle = "#2b2140"; g.fillRect(ox - 22, oy - 38 + bob, 44, 8); g.fillRect(ox - 14, oy - 52 + bob, 28, 15);
  g.fillStyle = "#fff"; g.font = "bold 10px system-ui"; g.fillText("☠", ox, oy - 41 + bob);
}
function render() {
  const dpr = Math.min(2, devicePixelRatio || 1), rw = Math.round(cv.clientWidth * dpr), rh = Math.round(cv.clientHeight * dpr);
  if (cv.width !== rw || cv.height !== rh) { cv.width = rw; cv.height = rh; }
  g.setTransform(cv.width / W, 0, 0, cv.height / H, 0, 0);
  drawSea(); drawCeiling();
  g.strokeStyle = "rgba(255,120,120,.55)"; g.setLineDash([10, 8]); g.lineWidth = 2; g.beginPath(); g.moveTo(0, DEADLINE); g.lineTo(W, DEADLINE); g.stroke(); g.setLineDash([]);
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < colsIn(r); c++) if (grid[r][c] != null) { const [x, y] = cellXY(r, c); bubble(x, y, grid[r][c]); }
  drawGuide();
  for (const f of falling) bubble(f.x, f.y, f.color, R - 1, true, 0.9);
  for (const p of fx) { const k = p.t / 0.35; g.strokeStyle = COLORS[p.color].c; g.globalAlpha = 1 - k; g.lineWidth = 4; g.beginPath(); g.arc(p.x, p.y, R * (0.6 + k * 1.1), 0, 7); g.stroke();
    for (let i = 0; i < 6; i++) { const a = i * 1.047 + p.x; g.fillStyle = "#fff"; g.fillRect(p.x + Math.cos(a) * R * (0.5 + k * 1.6), p.y + Math.sin(a) * R * (0.5 + k * 1.6), 3, 3); } g.globalAlpha = 1; }
  if (G.shot) bubble(G.shot.x, G.shot.y, G.shot.color);
  drawLauncher();
  if (HAND.pt) { const [x, y, p] = HAND.pt; g.strokeStyle = p ? "#ffd166" : "#fff"; g.lineWidth = 3; g.beginPath(); g.arc(x, y, p ? 10 : 16, 0, 7); g.stroke(); }
}
function update(dt) {
  G.time += dt;
  if (G.mode === "play" && !G.shot && !drag) { const k = (keys.has("left") ? 1 : 0) - (keys.has("right") ? 1 : 0); if (k) G.angle = clamp(G.angle + k * 1.25 * dt, 0.14, Math.PI - 0.14); }
  if (G.shot) {
    let move = 1050 * dt; const s = G.shot;
    while (move > 0 && s.seg < s.pts.length - 1) {
      const [ax, ay] = s.pts[s.seg], [bx, by] = s.pts[s.seg + 1], len = Math.hypot(bx - ax, by - ay) || 0.0001;
      const remain = len - s.dist;
      if (move < remain) { s.dist += move; move = 0; } else { move -= remain; s.seg++; s.dist = 0; }
      const [px, py] = s.pts[s.seg], [qx, qy] = s.pts[Math.min(s.seg + 1, s.pts.length - 1)], l2 = Math.hypot(qx - px, qy - py) || 1;
      s.x = px + ((qx - px) * s.dist) / l2; s.y = py + ((qy - py) * s.dist) / l2;
    }
    if (s.seg >= s.pts.length - 1) land();
  }
  for (const f of falling) { f.vy += 900 * dt; f.x += f.vx * dt; f.y += f.vy * dt; }
  for (let i = falling.length - 1; i >= 0; i--) if (falling[i].y > H + 40) falling.splice(i, 1);
  for (const p of fx) p.t += dt;
  for (let i = fx.length - 1; i >= 0; i--) if (fx[i].t > 0.35) fx.splice(i, 1);
  updateHands();
}
function hud() {
  $("#hStage").textContent = G.stageIdx + 1; $("#hScore").textContent = G.score.toLocaleString(); $("#hBest").textContent = state.best.toLocaleString();
  $("#hDrop").innerHTML = Array.from({ length: MISS_MAX }, (_, i) => `<i class="${i < G.misses ? "on" : ""}"></i>`).join("");
}
let last = performance.now();
function loop(now) { const dt = Math.min(0.05, (now - last) / 1000); last = now; update(dt); render(); requestAnimationFrame(loop); }

/* ---------- UI ---------- */
function applyLang() {
  document.documentElement.lang = state.lang;
  $$("[data-i18n]").forEach((el) => { el.innerHTML = t(el.dataset.i18n); });
  $$("[data-i18n-ph]").forEach((el) => { el.placeholder = t(el.dataset.i18nPh); });
  $("#langBtn").textContent = state.lang === "ko" ? "EN" : "한국어";
  $("#soundBtn").textContent = state.sound ? "🔊" : "🔇";
  if (HAND.on) $("#handBtn").textContent = t("handOff");
  if (G.stage) $("#hName").textContent = "🪸 " + stageTitle(G.stage);
  hud();
}
$("#playBtn").onclick = () => newGame(false);
$("#playHandBtn").onclick = () => newGame(true);
$("#handBtn").onclick = startHands;
$("#adviceBtn").onclick = askAdvice;
$("#swapBtn").onclick = swap;
$("#genForm").onsubmit = (e) => { e.preventDefault(); genStage($("#genIn").value); };
$("#nextBtn").onclick = () => { if (G.mode === "clear") startStage(G.stageIdx + 1); else { G.score = 0; G.shots = 0; G.drops = 0; G.maxCombo = 0; startStage(G.stageIdx, G.stage.id === "ai" ? G.stage : undefined); } };
$("#menuBtn").onclick = () => { $("#endScr").hidden = true; $("#menuScr").hidden = false; G.mode = "menu"; };
const MODELS = ["gemini-4-neon", "gemini-4-carbon", "gemini-helium"];
function openKey() {
  $("#keyIn").value = state.key; const known = MODELS.includes(state.model);
  $("#modelSel").value = known ? state.model : "custom"; $("#modelCustom").hidden = known; $("#modelCustom").value = known ? "" : state.model; $("#keyDlg").showModal();
}
$("#modelSel").onchange = () => { $("#modelCustom").hidden = $("#modelSel").value !== "custom"; };
$("#keyBtn").onclick = openKey;
$("#keySave").onclick = () => {
  state.key = $("#keyIn").value.trim();
  state.model = $("#modelSel").value === "custom" ? $("#modelCustom").value.trim() || "gemini-4-neon" : $("#modelSel").value;
  localStorage.setItem("bubble.key", state.key); localStorage.setItem("bubble.model", state.model); toast(t("saved"));
};
$("#langBtn").onclick = () => { state.lang = state.lang === "ko" ? "en" : "ko"; localStorage.setItem("bubble.lang", state.lang); applyLang(); };
$("#soundBtn").onclick = () => { state.sound = !state.sound; localStorage.setItem("bubble.sound", state.sound ? "on" : "off"); applyLang(); };

// 스크린샷·녹화·테스트용 훅
window.__bubble = { G, get grid() { return grid; }, fire, swap, askAdvice, genStage, newGame, startStage, simulate, candidates, cellXY, aim: (deg) => { G.angle = (deg * Math.PI) / 180; }, LX, LY, W, H };

loadRows(STAGES[0].rows); G.cur = 4; G.next = 0;
applyLang();
if (DEMO) { $("#demoBadge").hidden = false; }
requestAnimationFrame(loop);
})();
