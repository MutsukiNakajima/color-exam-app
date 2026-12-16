// ===== 級（レベル）の選択 =====
// '3' = 3級、'2' = 2級、'all' = 2級＋3級
const LEVEL_KEY = 'colorExamLevel';
const LEVEL_LABELS = { '3': '3級', '2': '2級', 'all': '2級＋3級' };

function loadLevel() {
  const v = localStorage.getItem(LEVEL_KEY);
  return v in LEVEL_LABELS ? v : '3';
}

// 配列をその場で均等にシャッフルする（フィッシャー・イェーツ）
// ※ sort(() => Math.random() - 0.5) は偏りが出るので使わない
function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// 出題用に選択肢の並びをシャッフルした問題を返す（元の問題は変更しない）
// 色見本つき問題の解説にある「Aは…」「Cが…」などの記号は、新しい並びに合わせて書き換える
const CHOICE_LETTERS = ['A', 'B', 'C', 'D'];
function prepareQuestion(q) {
  const order = shuffle(q.choices.map((_, i) => i));        // 新しい位置 → 元の位置
  const newPos = {};                                          // 元の位置 → 新しい位置
  order.forEach((oldIdx, newIdx) => { newPos[oldIdx] = newIdx; });

  let explanation = q.explanation;
  if (hasSwatch(q)) {
    // 直前が英字や「（」でない A〜D で、直後が「は・が・の…」のものだけを書き換える
    explanation = explanation.replace(/(^|[^A-Za-z（])([A-D])(?=[はがのをにとも])/g,
      (m, pre, letter) => pre + CHOICE_LETTERS[newPos[CHOICE_LETTERS.indexOf(letter)]]);
  }
  return {
    ...q,
    choices: order.map(i => q.choices[i]),
    answer: newPos[q.answer],
    explanation
  };
}

// 「色見本あり・なしを半々にする」設定（初期値はオン）
const BALANCE_KEY = 'colorExamBalance';
function loadBalance() { return localStorage.getItem(BALANCE_KEY) !== '0'; }
function setBalance(on) {
  state.balance = on;
  localStorage.setItem(BALANCE_KEY, on ? '1' : '0');
  syncPrefsToFirestore();
}

// pool から n 問を選ぶ。balance がオンなら、色見本あり・なしをほぼ半々にする
//  - n が奇数のときは、どちらが1問多くなるかをランダムに決める
//  - 片方が足りないときは、もう一方で補う
function pickQuestions(pool, n) {
  if (!state.balance) return shuffle([...pool]).slice(0, n);

  const withSwatch = shuffle(pool.filter(hasSwatch));
  const withoutSwatch = shuffle(pool.filter(q => !hasSwatch(q)));

  let nS = Math.floor(n / 2), nT = n - nS;
  if (n % 2 === 1 && Math.random() < 0.5) [nS, nT] = [nT, nS];
  nS = Math.min(nS, withSwatch.length);
  nT = Math.min(nT, withoutSwatch.length);

  let short = n - nS - nT;
  const moreS = Math.min(short, withSwatch.length - nS); nS += moreS; short -= moreS;
  const moreT = Math.min(short, withoutSwatch.length - nT); nT += moreT;

  return shuffle([...withSwatch.slice(0, nS), ...withoutSwatch.slice(0, nT)]);
}

// 選択中の級の問題だけを返す
function levelPool() {
  return state.level === 'all'
    ? QUESTIONS
    : QUESTIONS.filter(q => String(q.level) === state.level);
}

function setLevel(lv) {
  state.level = lv;
  localStorage.setItem(LEVEL_KEY, lv);
  state.quiz.selectedCategories = [];  // 級が変わるとカテゴリの顔ぶれも変わるため
  syncPrefsToFirestore();
  renderHome();
}

// ===== STATE =====
const state = {
  level: loadLevel(),
  balance: loadBalance(),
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
  let data;
  try {
    data = JSON.parse(localStorage.getItem(STORAGE_KEY)) || { history: [], catStats: {} };
  } catch { data = { history: [], catStats: {} }; }

  // 日別の集計（グラフ用）。なければ、既存の履歴から作る
  if (!data.daily) {
    data.daily = {};
    (data.history || []).forEach(h => {
      const key = dateKeyFromLabel(h.date);
      if (!key) return;
      if (!data.daily[key]) data.daily[key] = { correct: 0, total: 0 };
      data.daily[key].correct += h.correct;
      data.daily[key].total += h.total;
    });
  }
  return data;
}

// 'YYYY-MM-DD'（ローカル日付）
function todayKey() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// 履歴の表示用日付（例: 2026/12/14）を 'YYYY-MM-DD' に直す
function dateKeyFromLabel(label) {
  const m = /(\d{4})\D+(\d{1,2})\D+(\d{1,2})/.exec(label || '');
  if (!m) return null;
  return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
}

function saveStorage(data) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  saveToFirestore(data);
}

// ===== USER / FIREBASE =====
const USER_ID_KEY = 'colorExamUserId';
let currentUserId = null;

function getDb() {
  try {
    return typeof firebase !== 'undefined' ? firebase.firestore() : null;
  } catch (e) {
    return null;
  }
}

async function loadFromFirestore(userId) {
  const db = getDb();
  if (!db) return;
  try {
    const snap = await db.collection('users').doc(userId).get();
    if (snap.exists) {
      const d = snap.data();
      if (d.examData) localStorage.setItem(STORAGE_KEY, JSON.stringify(d.examData));
      if (d.level && d.level in LEVEL_LABELS) localStorage.setItem(LEVEL_KEY, d.level);
      if (d.balance !== undefined) localStorage.setItem(BALANCE_KEY, d.balance);
    }
  } catch (e) {
    console.warn('Firestore load failed:', e);
  }
}

function saveToFirestore(data) {
  const db = getDb();
  if (!db || !currentUserId) return;
  db.collection('users').doc(currentUserId).set({
    examData: data,
    level: state.level,
    balance: state.balance ? '1' : '0'
  }).catch(e => console.warn('Firestore save failed:', e));
}

function syncPrefsToFirestore() {
  const db = getDb();
  if (!db || !currentUserId) return;
  db.collection('users').doc(currentUserId).set(
    { level: state.level, balance: state.balance ? '1' : '0' },
    { merge: true }
  ).catch(e => console.warn('Firestore sync failed:', e));
}

function updateUserBadge(userId) {
  const el = document.getElementById('user-id-display');
  const badge = document.getElementById('user-badge');
  if (el) el.textContent = userId;
  if (badge) badge.style.display = 'flex';
}

async function doLogin() {
  const input = document.getElementById('login-input');
  const errorEl = document.getElementById('login-error');
  const btn = document.querySelector('#login-modal .btn');
  const userId = input.value.trim();

  if (!userId) {
    errorEl.textContent = 'ユーザーIDを入力してください';
    input.focus();
    return;
  }
  if (userId.length > 50) {
    errorEl.textContent = 'IDは50文字以内で入力してください';
    return;
  }

  errorEl.textContent = '';
  btn.disabled = true;
  btn.textContent = '読み込み中...';

  localStorage.setItem(USER_ID_KEY, userId);
  currentUserId = userId;
  await loadFromFirestore(userId);
  state.level = loadLevel();
  state.balance = loadBalance();

  document.getElementById('login-modal').style.display = 'none';
  updateUserBadge(userId);
  renderHome();
  showPage('home');

  btn.disabled = false;
  btn.textContent = 'ログイン';
}

function doLogout() {
  if (!confirm('ログアウトしますか？\n（記録はクラウドに保存されています）')) return;
  localStorage.removeItem(USER_ID_KEY);
  currentUserId = null;
  const badge = document.getElementById('user-badge');
  if (badge) badge.style.display = 'none';
  const inp = document.getElementById('login-input');
  if (inp) inp.value = '';
  document.getElementById('login-modal').style.display = 'flex';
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
const listFilter = { level: 'all', cat: 'all', type: 'all', showAnswers: false };

function hasSwatch(q) {
  return !!q.stimulus || q.choices.some(c => typeof c !== 'string');
}

function renderList() {
  // 級のタグ
  const levelBox = document.getElementById('list-level-tags');
  levelBox.innerHTML = '';
  [['all', 'すべての級'], ['3', '3級'], ['2', '2級']].forEach(([key, label]) => {
    const btn = document.createElement('button');
    btn.className = 'tag' + (listFilter.level === key ? ' selected' : '');
    btn.textContent = label;
    btn.onclick = () => { listFilter.level = key; listFilter.cat = 'all'; renderList(); };
    levelBox.appendChild(btn);
  });

  // カテゴリのタグ（選択中の級にある分だけ）
  const inLevel = QUESTIONS.filter(q => listFilter.level === 'all' || String(q.level) === listFilter.level);
  const catBox = document.getElementById('list-cat-tags');
  catBox.innerHTML = '';
  ['all', ...new Set(inLevel.map(q => q.category))].forEach(cat => {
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
    (listFilter.level === 'all' || String(q.level) === listFilter.level) &&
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
        <span class="level-chip level-${q.level}">${q.level}級</span>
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

// ===== 連続学習（ストリーク） =====
function addDays(key, n) {
  const [y, m, d] = key.split('-').map(Number);
  const dt = new Date(y, m - 1, d + n);
  const p = v => String(v).padStart(2, '0');
  return `${dt.getFullYear()}-${p(dt.getMonth() + 1)}-${p(dt.getDate())}`;
}

// 日別の集計から、連続日数などを求める
function computeStreak(daily) {
  const days = new Set(Object.entries(daily || {}).filter(([, v]) => v.total > 0).map(([k]) => k));
  const today = todayKey();
  const studiedToday = days.has(today);

  // 現在の連続：今日まだ学習していなければ、昨日までの連続を数える（今日学習すれば続く）
  let k = studiedToday ? today : addDays(today, -1);
  let current = 0;
  while (days.has(k)) { current++; k = addDays(k, -1); }

  // 最長の連続
  const sorted = [...days].sort();
  let longest = 0, run = 0, prev = null;
  sorted.forEach(key => {
    run = prev && addDays(prev, 1) === key ? run + 1 : 1;
    if (run > longest) longest = run;
    prev = key;
  });

  return { current, longest, total: days.size, studiedToday, days };
}

function streakMessage(n, studiedToday) {
  if (n === 0) return '今日から学習をはじめよう！';
  if (!studiedToday) return `今日学習すると ${n + 1} 日連続になります！`;
  if (n >= 100) return '100日超え！もはや色彩のプロです 🏆';
  if (n >= 30) return '30日以上継続！すばらしい習慣です 👑';
  if (n >= 14) return '2週間突破！この調子です 🌟';
  if (n >= 7) return '1週間連続達成！すごい！ 🎉';
  if (n >= 3) return `${n}日連続！いい流れです 👍`;
  if (n === 2) return '2日連続！明日も続けよう 💪';
  return '最初の一歩、いいスタート！';
}

function renderStreak(data) {
  const el = document.getElementById('streak-card');
  if (!el) return;
  const s = computeStreak(data.daily);
  const today = todayKey();

  // 今週（月曜はじまり）の月〜日のチェック。今日の位置は枠で強調し、まだ来ていない日は薄くする
  const weekLabels = ['月', '火', '水', '木', '金', '土', '日'];
  const todayPos = (new Date().getDay() + 6) % 7;   // 月=0 … 日=6
  const monday = addDays(today, -todayPos);
  let week = '';
  for (let i = 0; i < 7; i++) {
    const key = addDays(monday, i);
    const done = s.days.has(key);
    const cls = 'week-day' + (done ? ' done' : '') + (i === todayPos ? ' today' : '') + (i > todayPos ? ' future' : '');
    week += `<div class="${cls}"><span class="week-mark">${done ? '✓' : ''}</span><span class="week-label">${weekLabels[i]}</span></div>`;
  }

  el.innerHTML = `
    <div class="streak-main">
      <div class="streak-fire">${s.current > 0 ? '🔥' : '🌱'}</div>
      <div>
        <div class="streak-count"><span class="streak-num">${s.current}</span> 日連続</div>
        <div class="streak-msg">${streakMessage(s.current, s.studiedToday)}</div>
      </div>
    </div>
    <div class="week-row">${week}</div>
    <div class="streak-sub">
      <span>最長記録 <strong>${s.longest}</strong> 日</span>
      <span>学習した日 <strong>${s.total}</strong> 日</span>
    </div>`;
}

function renderResultStreak(data, firstToday) {
  const el = document.getElementById('result-streak');
  if (!el) return;
  const s = computeStreak(data.daily);
  const note = firstToday && s.current > 1 ? '（今日で連続記録を更新！）' : '';
  el.innerHTML = `🔥 <strong>${s.current}</strong> 日連続で学習中${note}`;
}

// ===== HOME =====
function renderHome() {
  const data = loadStorage();
  renderStreak(data);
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

  // 級の選択
  const levelBox = document.getElementById('level-tabs');
  levelBox.innerHTML = '';
  Object.entries(LEVEL_LABELS).forEach(([key, label]) => {
    const count = key === 'all' ? QUESTIONS.length : QUESTIONS.filter(q => String(q.level) === key).length;
    const btn = document.createElement('button');
    btn.className = 'level-btn' + (state.level === key ? ' selected' : '');
    btn.innerHTML = `<span class="level-name">${label}</span><span class="level-count">${count}問</span>`;
    btn.onclick = () => setLevel(key);
    levelBox.appendChild(btn);
  });

  // カテゴリタグ（選択中の級にある分だけ）
  const container = document.getElementById('cat-tags');
  container.innerHTML = '';
  const levelCats = [...new Set(levelPool().map(q => q.category))];
  levelCats.forEach(cat => {
    const btn = document.createElement('button');
    btn.className = 'tag' + (state.quiz.selectedCategories.includes(cat) ? ' selected' : '');
    btn.textContent = cat;
    btn.onclick = () => toggleCategory(cat, btn);
    container.appendChild(btn);
  });

  // 問題数
  document.getElementById('quiz-count').value = state.quiz.count;
  document.getElementById('quiz-balance').checked = state.balance;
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
  state.quiz.count = Math.min(Math.max(count, 1), levelPool().length);

  let pool = [...levelPool()];
  if (state.quiz.selectedCategories.length > 0) {
    pool = pool.filter(q => state.quiz.selectedCategories.includes(q.category));
  }
  if (pool.length === 0) pool = [...levelPool()];

  // シャッフル
  shuffle(pool);
  state.quiz.questions = pickQuestions(pool, state.quiz.count).map(prepareQuestion);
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
  document.getElementById('quiz-cat').textContent = `${q.level}級・${q.category}`;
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

  // 日別の集計に加える
  const key = todayKey();
  const firstToday = !(data.daily[key] && data.daily[key].total > 0);
  if (!data.daily[key]) data.daily[key] = { correct: 0, total: 0 };
  data.daily[key].correct += correct;
  data.daily[key].total += total;

  // カテゴリ統計を更新
  Object.entries(catMap).forEach(([cat, stats]) => {
    if (!data.catStats[cat]) data.catStats[cat] = { correct: 0, total: 0 };
    data.catStats[cat].correct += stats.correct;
    data.catStats[cat].total += stats.total;
  });
  saveStorage(data);
  renderResultStreak(data, firstToday);
}

function retryQuiz() {
  showPage('quiz');
  startQuizWithSameSettings();
}

function startQuizWithSameSettings() {
  let pool = [...levelPool()];
  if (state.quiz.selectedCategories.length > 0) {
    pool = pool.filter(q => state.quiz.selectedCategories.includes(q.category));
  }
  if (pool.length === 0) pool = [...levelPool()];
  shuffle(pool);
  state.quiz.questions = pickQuestions(pool, state.quiz.count).map(prepareQuestion);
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
  const r = size / 2 - 62;          // ラベルがはみ出さないよう、外側に余白を取る

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // マンセルの10色相。上（12時の位置）から時計回りに、36度ずつ並べる
  // hue は、その色相の「中心の色」を表す HSL の色相角（おおよその目安）
  const HUES = [
    { code: 'R',  name: '赤',   hue: 355, base: true },
    { code: 'YR', name: '橙',   hue: 25 },
    { code: 'Y',  name: '黄',   hue: 55,  base: true },
    { code: 'GY', name: '黄緑', hue: 85 },
    { code: 'G',  name: '緑',   hue: 140, base: true },
    { code: 'BG', name: '青緑', hue: 175 },
    { code: 'B',  name: '青',   hue: 210, base: true },
    { code: 'PB', name: '青紫', hue: 245 },
    { code: 'P',  name: '紫',   hue: 285, base: true },
    { code: 'RP', name: '赤紫', hue: 325 }
  ];
  const N = HUES.length;
  const STEP = 360 / N;

  // 画面上の角度 → その位置の色（隣り合う色相の中心どうしをなめらかにつなぐ）
  function hueAt(deg) {
    const p = (((deg + 90) / STEP) % N + N) % N;   // 0〜10（各色相の中心が整数）
    const i = Math.floor(p), f = p - i;
    const h0 = HUES[i].hue;
    let h1 = HUES[(i + 1) % N].hue;
    if (h1 < h0) h1 += 360;
    return (h0 + (h1 - h0) * f) % 360;
  }

  // 色相環（0.5度ずつ細かく塗る）
  for (let deg = 0; deg < 360; deg += 0.5) {
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, r, (deg - 0.3) * Math.PI / 180, (deg + 0.8) * Math.PI / 180);
    ctx.closePath();
    ctx.fillStyle = `hsl(${hueAt(deg)}, 78%, 58%)`;
    ctx.fill();
  }

  // 中心の白い円
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.42, 0, Math.PI * 2);
  ctx.fillStyle = '#fff';
  ctx.fill();

  // 中心の文字
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#3d3b55';
  ctx.font = 'bold 14px Meiryo, "Hiragino Kaku Gothic ProN", sans-serif';
  ctx.fillText('マンセル', cx, cy - 9);
  ctx.font = '12px Meiryo, "Hiragino Kaku Gothic ProN", sans-serif';
  ctx.fillText('10色相', cx, cy + 10);

  // 色相のラベル（各色相の中心の位置に、リングのすぐ外側へ）
  HUES.forEach((h, i) => {
    const rad = (-90 + STEP * i) * Math.PI / 180;
    const lx = cx + (r + 30) * Math.cos(rad);
    const ly = cy + (r + 30) * Math.sin(rad);
    ctx.fillStyle = '#3d3b55';
    ctx.font = (h.base ? 'bold 15px' : '600 13px') + ' Meiryo, "Hiragino Kaku Gothic ProN", sans-serif';
    ctx.fillText(h.code, lx, ly - 7);
    ctx.fillStyle = '#8e8ca8';
    ctx.font = '11px Meiryo, "Hiragino Kaku Gothic ProN", sans-serif';
    ctx.fillText(h.name, lx, ly + 8);
  });
}

// ===== PROGRESS PAGE =====
// ===== 日別グラフ（SVG） =====
const CHART_DAYS = 14; // 直近、記録のある日を何日分表示するか

function dailySeries(data) {
  return Object.entries(data.daily || {})
    .filter(([, v]) => v.total > 0)
    .sort((a, b) => a[0].localeCompare(b[0]))
    .slice(-CHART_DAYS)
    .map(([key, v]) => ({
      label: key.slice(5).replace('-', '/'),
      total: v.total,
      correct: v.correct,
      pct: Math.round((v.correct / v.total) * 100)
    }));
}

function chartFrame(w, h, m, yTicks, yMax, fmt) {
  let s = '';
  yTicks.forEach(t => {
    const y = m.top + (1 - t / yMax) * (h - m.top - m.bottom);
    s += `<line x1="${m.left}" y1="${y}" x2="${w - m.right}" y2="${y}" stroke="#eceaf6"/>`;
    s += `<text x="${m.left - 6}" y="${y + 4}" font-size="11" text-anchor="end" fill="#8e8ca8">${fmt(t)}</text>`;
  });
  return s;
}

function xPos(i, n, w, m) {
  const inner = w - m.left - m.right;
  return m.left + (inner / n) * (i + 0.5);
}

function renderCharts(data) {
  const series = dailySeries(data);
  const countBox = document.getElementById('chart-count');
  const pctBox = document.getElementById('chart-pct');
  if (series.length === 0) {
    const empty = '<p style="text-align:center;color:#aaa;padding:20px">まだデータがありません</p>';
    countBox.innerHTML = empty;
    pctBox.innerHTML = empty;
    return;
  }

  const w = 600, h = 220, m = { top: 16, right: 16, bottom: 30, left: 40 };
  const n = series.length;
  const innerH = h - m.top - m.bottom;

  // --- 問題数（棒グラフ） ---
  const maxTotal = Math.max(...series.map(d => d.total));
  const step = maxTotal <= 10 ? 5 : maxTotal <= 30 ? 10 : maxTotal <= 100 ? 20 : 50;
  const yMaxC = Math.ceil(maxTotal / step) * step;
  const ticksC = [];
  for (let t = 0; t <= yMaxC; t += step) ticksC.push(t);

  let c = `<svg viewBox="0 0 ${w} ${h}" class="chart-svg" role="img" aria-label="日別の問題数">`;
  c += chartFrame(w, h, m, ticksC, yMaxC, t => t);
  const barW = Math.min(36, ((w - m.left - m.right) / n) * 0.6);
  series.forEach((d, i) => {
    const x = xPos(i, n, w, m);
    const bh = (d.total / yMaxC) * innerH;
    const y = m.top + innerH - bh;
    c += `<rect x="${x - barW / 2}" y="${y}" width="${barW}" height="${bh}" rx="3" fill="#8478d2"/>`;
    c += `<text x="${x}" y="${y - 4}" font-size="11" text-anchor="middle" fill="#3d3b55" font-weight="700">${d.total}</text>`;
    c += `<text x="${x}" y="${h - 10}" font-size="11" text-anchor="middle" fill="#8e8ca8">${d.label}</text>`;
  });
  c += '</svg>';
  countBox.innerHTML = c;

  // --- 正答率（折れ線グラフ） ---
  let p = `<svg viewBox="0 0 ${w} ${h}" class="chart-svg" role="img" aria-label="日別の正答率">`;
  p += chartFrame(w, h, m, [0, 25, 50, 75, 100], 100, t => t + '%');
  const yOf = pct => m.top + (1 - pct / 100) * innerH;
  // 合格ライン(70%)
  p += `<line x1="${m.left}" y1="${yOf(70)}" x2="${w - m.right}" y2="${yOf(70)}" stroke="#5fb893" stroke-dasharray="5 4"/>`;
  p += `<text x="${w - m.right}" y="${yOf(70) - 4}" font-size="10" text-anchor="end" fill="#5fb893">合格目安 70%</text>`;
  const pts = series.map((d, i) => `${xPos(i, n, w, m)},${yOf(d.pct)}`).join(' ');
  if (n > 1) p += `<polyline points="${pts}" fill="none" stroke="#f08fa8" stroke-width="2.5" stroke-linejoin="round"/>`;
  series.forEach((d, i) => {
    const x = xPos(i, n, w, m);
    p += `<circle cx="${x}" cy="${yOf(d.pct)}" r="4.5" fill="#f08fa8" stroke="#fff" stroke-width="2"/>`;
    p += `<text x="${x}" y="${yOf(d.pct) - 10}" font-size="11" text-anchor="middle" fill="#3d3b55" font-weight="700">${d.pct}%</text>`;
    p += `<text x="${x}" y="${h - 10}" font-size="11" text-anchor="middle" fill="#8e8ca8">${d.label}</text>`;
  });
  p += '</svg>';
  pctBox.innerHTML = p;
}

function renderProgress() {
  const data = loadStorage();
  renderCharts(data);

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
    const db = getDb();
    if (db && currentUserId) {
      db.collection('users').doc(currentUserId).set(
        { examData: { history: [], catStats: {}, daily: {} } },
        { merge: true }
      ).catch(e => console.warn('Firestore reset failed:', e));
    }
    renderProgress();
    renderHome();
  }
}

// ===== INIT =====
document.addEventListener('DOMContentLoaded', async () => {
  const savedUserId = localStorage.getItem(USER_ID_KEY);
  if (savedUserId) {
    currentUserId = savedUserId;
    await loadFromFirestore(savedUserId);
    state.level = loadLevel();
    state.balance = loadBalance();
    updateUserBadge(savedUserId);
  } else {
    document.getElementById('login-modal').style.display = 'flex';
  }
  renderHome();
  showPage('home');
});
