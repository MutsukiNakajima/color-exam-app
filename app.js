// ===== STATE =====
const state = {
  currentPage: 'home',
  quiz: {
    questions: [],
    current: 0,
    answers: [],
    answered: false,
    selectedCategories: [],
    count: 10
  }
};

// ===== STORAGE =====
const STORAGE_KEY = 'colorExam3Q';

function loadStorage() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) || { history: [], catStats: {} };
  } catch { return { history: [], catStats: {} }; }
}

function saveStorage(data) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
}

// ===== NAVIGATION =====
function showPage(id) {
  document.querySelectorAll('.page').forEach(p => {
    p.classList.remove('active');
    p.style.display = '';
  });
  document.querySelectorAll('nav button').forEach(b => b.classList.remove('active'));
  document.getElementById('page-' + id).classList.add('active');
  const navBtn = document.getElementById('nav-' + id);
  if (navBtn) navBtn.classList.add('active');
  state.currentPage = id;
  if (id === 'progress') renderProgress();
  if (id === 'learn') renderLearn();
  if (id === 'list') renderList();
}

// ===== QUESTION LIST =====
const listFilter = { cat: 'all', type: 'all', showAnswers: false };

function hasSwatch(q) {
  return !!q.stimulus || q.choices.some(c => typeof c !== 'string');
}

function renderList() {
  // カテゴリのタグ
  const catBox = document.getElementById('list-cat-tags');
  catBox.innerHTML = '';
  ['all', ...CATEGORIES].forEach(cat => {
    const btn = document.createElement('button');
    btn.className = 'tag' + (listFilter.cat === cat ? ' selected' : '');
    btn.textContent = cat === 'all' ? 'すべて' : cat;
    btn.onclick = () => { listFilter.cat = cat; renderList(); };
    catBox.appendChild(btn);
  });

  // 種類のタグ
  const typeBox = document.getElementById('list-type-tags');
  typeBox.innerHTML = '';
  [['all', '全種類'], ['text', '色見本なし'], ['swatch', '色見本あり']].forEach(([key, label]) => {
    const btn = document.createElement('button');
    btn.className = 'tag' + (listFilter.type === key ? ' selected' : '');
    btn.textContent = label;
    btn.onclick = () => { listFilter.type = key; renderList(); };
    typeBox.appendChild(btn);
  });

  const items = QUESTIONS.filter(q =>
    (listFilter.cat === 'all' || q.category === listFilter.cat) &&
    (listFilter.type === 'all' || (listFilter.type === 'swatch') === hasSwatch(q))
  );
  document.getElementById('list-count').textContent = `${items.length} 問 表示中（全 ${QUESTIONS.length} 問）`;

  document.getElementById('list-show-answers').checked = listFilter.showAnswers;
  document.getElementById('list-container').innerHTML = items.map(listCardHtml).join('');
}

// 一覧でのこのセッション中の回答（問題ID → 選んだ選択肢の番号）
const listAnswers = {};

// 1問ぶんのカードのHTML。回答済み、または「正解をすべて表示」がオンなら正解と解説を出す
function listCardHtml(q) {
  const labels = ['A', 'B', 'C', 'D'];
  const picked = listAnswers[q.id];
  const answered = picked !== undefined;
  const reveal = answered || listFilter.showAnswers;

  const stim = q.stimulus
    ? `<div class="stimulus" style="display:block;margin:0 0 12px">` +
      (q.stimulus.caption ? `<div class="stimulus-caption">${q.stimulus.caption}</div>` : '') +
      `<div class="swatch-row">${swatchesHtml(q.stimulus.colors)}` +
      (q.stimulus.mystery ? '<span class="swatch swatch-mystery">？</span>' : '') +
      `</div></div>`
    : '';

  const choices = q.choices.map((c, i) => {
    const body = typeof c === 'string'
      ? `<span>${c}</span>`
      : `<span class="swatch-row">${swatchesHtml(c.colors)}</span>` + (c.text ? `<span>${c.text}</span>` : '');
    let mark = '';
    if (reveal && i === q.answer) mark = ' correct';
    else if (answered && i === picked) mark = ' wrong';
    return `<button class="choice-btn${mark}" ${answered ? 'disabled' : ''} onclick="answerListQuestion(${q.id}, ${i})">` +
      `<span class="choice-label">${labels[i]}</span>${body}</button>`;
  }).join('');

  let result = '';
  if (answered) {
    result = picked === q.answer
      ? '<span class="list-result ok">⭕ 正解</span>'
      : '<span class="list-result ng">❌ 不正解</span>';
  }
  const retry = answered
    ? `<div class="list-retry"><button class="btn btn-secondary btn-sm" onclick="resetListQuestion(${q.id})">もう一度解く</button></div>`
    : '';
  const exp = reveal
    ? `<div class="explanation show"><strong>💡 解説：</strong> 正解は ${labels[q.answer]}。${q.explanation}</div>`
    : '';

  return `
    <div class="card list-card" id="list-q-${q.id}">
      <div class="list-head">
        <span class="list-id">Q${q.id}</span>
        <span class="quiz-category">${q.category}</span>
        ${result}
      </div>
      <p class="question-text" style="margin-bottom:12px">${q.question}</p>
      ${stim}
      <div class="choices">${choices}</div>
      ${exp}
      ${retry}
    </div>`;
}

function refreshListCard(id) {
  const q = QUESTIONS.find(x => x.id === id);
  const el = document.getElementById('list-q-' + id);
  if (q && el) el.outerHTML = listCardHtml(q);
}

function answerListQuestion(id, choiceIdx) {
  if (listAnswers[id] !== undefined) return;
  listAnswers[id] = choiceIdx;
  refreshListCard(id);
}

function resetListQuestion(id) {
  delete listAnswers[id];
  refreshListCard(id);
}

function toggleListAnswers(checked) {
  listFilter.showAnswers = checked;
  renderList();
}

function resetListAnswers() {
  Object.keys(listAnswers).forEach(k => delete listAnswers[k]);
  renderList();
}

// ===== HOME =====
function renderHome() {
  const data = loadStorage();
  const total = data.history.length;
  const avgScore = total > 0
    ? Math.round(data.history.reduce((s, h) => s + h.pct, 0) / total)
    : 0;
  const totalQ = data.history.reduce((s, h) => s + h.total, 0);
  const totalC = data.history.reduce((s, h) => s + h.correct, 0);

  document.getElementById('stat-sessions').textContent = total;
  document.getElementById('stat-avg').textContent = total > 0 ? avgScore + '%' : '-';
  document.getElementById('stat-total-q').textContent = totalQ;
  document.getElementById('stat-correct').textContent = totalC;

  // カテゴリタグ
  const container = document.getElementById('cat-tags');
  container.innerHTML = '';
  CATEGORIES.forEach(cat => {
    const btn = document.createElement('button');
    btn.className = 'tag' + (state.quiz.selectedCategories.includes(cat) ? ' selected' : '');
    btn.textContent = cat;
    btn.onclick = () => toggleCategory(cat, btn);
    container.appendChild(btn);
  });

  // 問題数
  document.getElementById('quiz-count').value = state.quiz.count;
}

function toggleCategory(cat, btn) {
  const idx = state.quiz.selectedCategories.indexOf(cat);
  if (idx >= 0) {
    state.quiz.selectedCategories.splice(idx, 1);
    btn.classList.remove('selected');
  } else {
    state.quiz.selectedCategories.push(cat);
    btn.classList.add('selected');
  }
}

function startQuiz() {
  const count = parseInt(document.getElementById('quiz-count').value) || 10;
  state.quiz.count = Math.min(Math.max(count, 1), QUESTIONS.length);

  let pool = [...QUESTIONS];
  if (state.quiz.selectedCategories.length > 0) {
    pool = pool.filter(q => state.quiz.selectedCategories.includes(q.category));
  }
  if (pool.length === 0) pool = [...QUESTIONS];

  // シャッフル
  pool.sort(() => Math.random() - 0.5);
  state.quiz.questions = pool.slice(0, state.quiz.count);
  state.quiz.current = 0;
  state.quiz.answers = [];
  state.quiz.answered = false;

  showPage('quiz');
  renderQuestion();
}

// ===== QUIZ =====
function renderQuestion() {
  const q = state.quiz.questions[state.quiz.current];
  const total = state.quiz.questions.length;
  const idx = state.quiz.current;

  document.getElementById('quiz-counter').textContent = `${idx + 1} / ${total}`;
  document.getElementById('quiz-cat').textContent = q.category;
  document.getElementById('quiz-question').textContent = q.question;

  const pct = (idx / total) * 100;
  document.getElementById('progress-fill').style.width = pct + '%';

  renderStimulus(q.stimulus);

  const labels = ['A', 'B', 'C', 'D'];
  const container = document.getElementById('choices-container');
  container.innerHTML = '';
  q.choices.forEach((choice, i) => {
    const btn = document.createElement('button');
    btn.className = 'choice-btn';
    // 選択肢は文字列、または { colors: [...], text?: '...' } の色見本
    const body = typeof choice === 'string'
      ? `<span>${choice}</span>`
      : `<span class="swatch-row">${swatchesHtml(choice.colors)}</span>` +
        (choice.text ? `<span>${choice.text}</span>` : '');
    btn.innerHTML = `<span class="choice-label">${labels[i]}</span>${body}`;
    btn.onclick = () => selectAnswer(i);
    container.appendChild(btn);
  });

  document.getElementById('explanation').classList.remove('show');
  document.getElementById('explanation').textContent = '';
  document.getElementById('btn-next').style.display = 'none';
  state.quiz.answered = false;
}

// 色見本のHTMLを作る（colors は CSS で使える色指定の配列）
// 要素は色の文字列、または { bg, inner }（背景色の中に別の色の四角を置く：対比の問題用）
function swatchesHtml(colors) {
  return colors
    .map(c => typeof c === 'string'
      ? `<span class="swatch" style="background:${c}"></span>`
      : `<span class="swatch swatch-nest" style="background:${c.bg}"><span style="background:${c.inner}"></span></span>`)
    .join('');
}

// 問題文の下に色見本を表示する
// stimulus: { caption?: string, colors: string[], mystery?: boolean }
function renderStimulus(stimulus) {
  const el = document.getElementById('quiz-stimulus');
  if (!stimulus) {
    el.innerHTML = '';
    el.style.display = 'none';
    return;
  }
  const caption = stimulus.caption ? `<div class="stimulus-caption">${stimulus.caption}</div>` : '';
  const mystery = stimulus.mystery ? '<span class="swatch swatch-mystery">？</span>' : '';
  el.innerHTML = `${caption}<div class="swatch-row">${swatchesHtml(stimulus.colors)}${mystery}</div>`;
  el.style.display = 'block';
}

function selectAnswer(idx) {
  if (state.quiz.answered) return;
  state.quiz.answered = true;

  const q = state.quiz.questions[state.quiz.current];
  const correct = q.answer;
  const isCorrect = idx === correct;

  state.quiz.answers.push({ qId: q.id, selected: idx, correct, isCorrect, category: q.category });

  const btns = document.querySelectorAll('.choice-btn');
  btns.forEach((btn, i) => {
    btn.disabled = true;
    if (i === correct) btn.classList.add('correct');
    if (i === idx && !isCorrect) btn.classList.add('wrong');
  });

  const expEl = document.getElementById('explanation');
  expEl.innerHTML = `<strong>💡 解説：</strong> ${q.explanation}`;
  expEl.classList.add('show');

  document.getElementById('btn-next').style.display = 'inline-block';
}

function nextQuestion() {
  state.quiz.current++;
  if (state.quiz.current >= state.quiz.questions.length) {
    showResult();
  } else {
    renderQuestion();
  }
}

// ===== RESULT =====
function showResult() {
  document.querySelectorAll('.page').forEach(p => {
    p.classList.remove('active');
    p.style.display = '';
  });
  document.querySelectorAll('nav button').forEach(b => b.classList.remove('active'));
  document.getElementById('page-result').classList.add('active');

  const answers = state.quiz.answers;
  const total = answers.length;
  const correct = answers.filter(a => a.isCorrect).length;
  const pct = Math.round((correct / total) * 100);

  document.getElementById('result-score').textContent = pct + '%';
  document.getElementById('result-detail').textContent = `${correct} / ${total} 問正解`;

  let comment = '';
  if (pct >= 90) comment = '🎉 素晴らしい！合格ラインを大きく超えています！';
  else if (pct >= 70) comment = '👍 良い結果です！もう少しで合格ラインです。';
  else if (pct >= 50) comment = '📚 復習が必要です。解説をもう一度確認しましょう。';
  else comment = '💪 基礎から見直しましょう。学習ページを活用してください。';
  document.getElementById('result-comment').textContent = comment;

  // カテゴリ別内訳
  const catMap = {};
  answers.forEach(a => {
    if (!catMap[a.category]) catMap[a.category] = { correct: 0, total: 0 };
    catMap[a.category].total++;
    if (a.isCorrect) catMap[a.category].correct++;
  });

  const breakdown = document.getElementById('result-breakdown');
  breakdown.innerHTML = '';
  Object.entries(catMap).forEach(([cat, stats]) => {
    const catPct = Math.round((stats.correct / stats.total) * 100);
    const row = document.createElement('div');
    row.className = 'result-row';
    row.innerHTML = `<span>${cat}</span><span>${stats.correct}/${stats.total}問（${catPct}%）</span>`;
    breakdown.appendChild(row);
  });

  // 保存
  const data = loadStorage();
  data.history.unshift({ date: new Date().toLocaleDateString('ja-JP'), correct, total, pct });
  if (data.history.length > 30) data.history.pop();

  // カテゴリ統計を更新
  Object.entries(catMap).forEach(([cat, stats]) => {
    if (!data.catStats[cat]) data.catStats[cat] = { correct: 0, total: 0 };
    data.catStats[cat].correct += stats.correct;
    data.catStats[cat].total += stats.total;
  });
  saveStorage(data);
}

function retryQuiz() {
  showPage('quiz');
  startQuizWithSameSettings();
}

function startQuizWithSameSettings() {
  let pool = [...QUESTIONS];
  if (state.quiz.selectedCategories.length > 0) {
    pool = pool.filter(q => state.quiz.selectedCategories.includes(q.category));
  }
  if (pool.length === 0) pool = [...QUESTIONS];
  pool.sort(() => Math.random() - 0.5);
  state.quiz.questions = pool.slice(0, state.quiz.count);
  state.quiz.current = 0;
  state.quiz.answers = [];
  state.quiz.answered = false;
  renderQuestion();
}

function goHome() {
  showPage('home');
  renderHome();
}

// ===== LEARN PAGE =====
function renderLearn() {
  drawColorWheel();
}

function drawColorWheel() {
  const canvas = document.getElementById('color-wheel');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const size = Math.min(canvas.width, canvas.height);
  const cx = size / 2, cy = size / 2;
  const r = size / 2 - 10;

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // 色相環
  for (let angle = 0; angle < 360; angle += 1) {
    const startAngle = (angle - 1) * Math.PI / 180;
    const endAngle = (angle + 1) * Math.PI / 180;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, r, startAngle, endAngle);
    ctx.closePath();
    ctx.fillStyle = `hsl(${angle}, 100%, 50%)`;
    ctx.fill();
  }

  // 中心白円
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.38, 0, Math.PI * 2);
  ctx.fillStyle = 'white';
  ctx.fill();

  // 色相ラベル
  const hueLabels = [
    { angle: -90, label: 'Y（黄）' },
    { angle: -30, label: 'GY（黄緑）' },
    { angle: 30, label: 'G（緑）' },
    { angle: 90, label: 'BG（青緑）' },
    { angle: 150, label: 'B（青）' },
    { angle: 210, label: 'PB（青紫）' },
    { angle: -150, label: 'P（紫）' },
    { angle: -120, label: 'RP（赤紫）' },
    { angle: -60, label: 'R（赤）' },
    { angle: -0, label: 'YR（橙）' },
  ];

  ctx.font = 'bold 11px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  hueLabels.forEach(({ angle, label }) => {
    const rad = (angle - 90) * Math.PI / 180;
    const lx = cx + (r + 18) * Math.cos(rad);
    const ly = cy + (r + 18) * Math.sin(rad);
    ctx.fillStyle = '#2d2d44';
    ctx.fillText(label, lx, ly);
  });
}

// ===== PROGRESS PAGE =====
function renderProgress() {
  const data = loadStorage();

  // カテゴリ別正解率
  const catContainer = document.getElementById('cat-progress');
  catContainer.innerHTML = '';
  CATEGORIES.forEach(cat => {
    const stats = data.catStats[cat] || { correct: 0, total: 0 };
    const pct = stats.total > 0 ? Math.round((stats.correct / stats.total) * 100) : 0;
    const row = document.createElement('div');
    row.className = 'cat-row';
    row.innerHTML = `
      <span class="cat-name">${cat}</span>
      <div class="cat-bar-bg"><div class="cat-bar-fill" style="width:${pct}%"></div></div>
      <span class="cat-pct">${stats.total > 0 ? pct + '%' : '-'}</span>
    `;
    catContainer.appendChild(row);
  });

  // 履歴
  const histList = document.getElementById('history-list');
  histList.innerHTML = '';
  if (data.history.length === 0) {
    histList.innerHTML = '<p style="text-align:center;color:#aaa;padding:20px">まだ履歴がありません</p>';
    return;
  }
  data.history.forEach(h => {
    const item = document.createElement('div');
    item.className = 'history-item';
    const scoreClass = h.pct >= 70 ? 'good' : 'bad';
    item.innerHTML = `
      <span>${h.date}</span>
      <span>${h.correct}/${h.total}問</span>
      <span class="history-score ${scoreClass}">${h.pct}%</span>
    `;
    histList.appendChild(item);
  });
}

function resetProgress() {
  if (confirm('学習履歴をすべてリセットしますか？')) {
    localStorage.removeItem(STORAGE_KEY);
    renderProgress();
    renderHome();
  }
}

// ===== INIT =====
document.addEventListener('DOMContentLoaded', () => {
  renderHome();
  showPage('home');
});
