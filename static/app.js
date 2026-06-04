/* ── State ── */
const S = {
  page:          'dashboard',
  sessionId:     null,
  sessionActive: false,
  ttsEnabled:    true,
  ttsVoice:      null,
  ttsRate:       0.9,
  recognition:   null,
  isRecording:   false,
  isSpeaking:    false,
  profile:       {},
  weaknesses:    [],
  exam:          null,
  examQ:         0,
  examAnswers:   {},
  scoresChart:   null,
  weakChart:     null,
};

/* ── Init ── */
window.addEventListener('DOMContentLoaded', async () => {
  setupSpeechRecognition();
  populateVoices();
  window.speechSynthesis.onvoiceschanged = populateVoices;
  await refreshProfile();
  navigate('dashboard');
  checkApiKey();
});

/* ── Navigation ── */
function navigate(page) {
  document.querySelectorAll('.section').forEach(s => s.classList.remove('active'));
  document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
  document.getElementById(`${page}-section`).classList.add('active');
  document.querySelector(`[data-page="${page}"]`).classList.add('active');
  S.page = page;
  if (page === 'progress')   loadProgress();
  if (page === 'settings')   loadSettings();
  if (page === 'dashboard')  renderDashboard();
  if (page === 'exam')       renderExamStart();
}
document.querySelectorAll('.nav-item').forEach(el => {
  el.addEventListener('click', () => navigate(el.dataset.page));
});

/* ── Profile ── */
async function refreshProfile() {
  try {
    const data = await api('/api/profile');
    S.profile   = data.profile   || {};
    S.weaknesses = data.weaknesses || [];
    document.getElementById('streak-num').textContent = S.profile.streak || '0';
    document.getElementById('stat-sessions').textContent = data.total_sessions || 0;
    document.getElementById('stat-score').textContent =
      data.avg_score ? Math.round(data.avg_score * 100) + '%' : '—';
    document.getElementById('stat-level').textContent =
      capitalize(S.profile.level || 'beginner');
    document.getElementById('stat-streak').textContent = (S.profile.streak || '0') + '🔥';
    document.getElementById('streak-num').textContent = S.profile.streak || '0';
  } catch(e) { /* silently fail on load */ }
}

function renderDashboard() {
  const level = S.profile.level || 'beginner';
  const pct   = level === 'beginner' ? 15 : level === 'intermediate' ? 50 : 85;
  document.getElementById('level-bar').style.width = pct + '%';
  document.getElementById('level-label').textContent = capitalize(level);

  const h = new Date().getHours();
  const greeting = h < 12 ? 'Buenos días' : h < 18 ? 'Buenas tardes' : 'Buenas noches';
  document.getElementById('dash-greeting').textContent =
    `${greeting}, ${S.profile.name || 'Student'}!`;

  renderWeaknesses();
}

function renderWeaknesses() {
  const el = document.getElementById('weakness-list');
  if (!S.weaknesses.length) {
    el.innerHTML = `<div class="empty-state" style="padding:20px"><p>No weaknesses tracked yet. Start a conversation!</p></div>`;
    return;
  }
  el.innerHTML = S.weaknesses.slice(0, 6).map(w => `
    <div class="weakness-item">
      <span style="font-size:13px">${capitalize(w.category)}</span>
      <span class="w-badge">${w.error_count} errors</span>
    </div>`).join('');
}

function renderExamStart() {
  const el = document.getElementById('exam-weak-preview');
  el.innerHTML = S.weaknesses.slice(0, 5)
    .map(w => `<span class="weak-tag">${capitalize(w.category)}</span>`).join('');
  if (!el.innerHTML) el.innerHTML = `<span class="weak-tag">Balanced exam</span>`;
}

/* ── Conversation ── */
async function startConvSession() {
  try {
    const res = await api('/api/session/start', 'POST', { session_type: 'conversation' });
    S.sessionId     = res.session_id;
    S.sessionActive = true;
    document.getElementById('start-conv-btn').style.display = 'none';
    document.getElementById('end-btn').style.display        = 'flex';
    document.getElementById('chat-input').disabled          = false;
    document.getElementById('send-btn').disabled            = false;
    document.getElementById('mic-btn').disabled             = false;
    document.getElementById('chat-empty').style.display     = 'none';
    appendMessage('ai', '¡Hola! Soy Maestra Sol, tu tutora de español. ¿Cómo estás hoy?',
      'Hello! I\'m Maestra Sol, your Spanish tutor. How are you today?', null, null,
      '¡Vamos a practicar juntos!');
    toast('Session started! Say something in Spanish 🇪🇸', 'success');
  } catch(e) { toast(e.message, 'error'); }
}

async function endConvSession() {
  if (!S.sessionId) return;
  await api('/api/session/end', 'POST', { session_id: S.sessionId });
  S.sessionActive = false;
  S.sessionId     = null;
  document.getElementById('start-conv-btn').style.display = 'flex';
  document.getElementById('end-btn').style.display        = 'none';
  document.getElementById('chat-input').disabled          = true;
  document.getElementById('send-btn').disabled            = true;
  toast('Session ended. Great practice! 🎉', 'success');
  refreshProfile();
}

function clearChat() {
  document.getElementById('chat-messages').innerHTML =
    `<div class="empty-state" id="chat-empty">
      <div class="big">🇪🇸</div>
      <p>Click <strong>Start Session</strong>, then speak or type in Spanish.</p>
    </div>`;
  document.getElementById('corrections-body').innerHTML =
    `<div class="empty-state" style="padding:30px 10px"><p>Corrections and tips will appear here as you practice.</p></div>`;
  document.getElementById('session-score').textContent = '';
}

async function sendChat() {
  const input = document.getElementById('chat-input');
  const text  = input.value.trim();
  if (!text || !S.sessionActive) return;

  input.value = '';
  input.style.height = 'auto';
  appendMessage('user', text, null, null, null, null);
  document.getElementById('send-btn').disabled = true;
  document.getElementById('mic-btn').disabled  = true;
  showTyping();

  try {
    const data = await api('/api/conversation', 'POST', {
      session_id: S.sessionId,
      message:    text
    });
    removeTyping();
    appendMessage('ai', data.response, data.translation, data.corrections, data.score, data.encouragement);
    renderCorrections(data.corrections, data.score, data.encouragement, data.tip);
    if (S.ttsEnabled && data.response) speak(data.response);
  } catch(e) {
    removeTyping();
    toast(e.message, 'error');
  } finally {
    document.getElementById('send-btn').disabled = false;
    document.getElementById('mic-btn').disabled  = false;
  }
}

function handleChatKey(e) {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendChat(); }
}

function autoResize(el) {
  el.style.height = 'auto';
  el.style.height = Math.min(el.scrollHeight, 100) + 'px';
}

function appendMessage(role, text, translation, corrections, score, encouragement) {
  const el  = document.getElementById('chat-messages');
  const div = document.createElement('div');
  div.className = `message ${role === 'user' ? 'user' : 'ai'}`;
  const scoreHtml = (role === 'user' && score != null)
    ? `<div class="message-score">${Math.round(score * 100)}% accuracy</div>` : '';
  const transHtml = translation
    ? `<div class="message-translation">${escHtml(translation)}</div>` : '';
  const corrCount = corrections?.length || 0;
  const corrHtml  = (role === 'user' && corrCount)
    ? `<div style="font-size:11px;color:var(--red);margin-top:2px">⚠ ${corrCount} correction${corrCount>1?'s':''}</div>` : '';

  div.innerHTML = `
    <div class="message-avatar">${role === 'user' ? '🙋' : '👩‍🏫'}</div>
    <div class="message-body">
      <div class="message-text">${escHtml(text)}</div>
      ${transHtml}${scoreHtml}${corrHtml}
    </div>`;
  el.appendChild(div);
  el.scrollTop = el.scrollHeight;
}

function showTyping() {
  const el  = document.getElementById('chat-messages');
  const div = document.createElement('div');
  div.id    = 'typing-indicator';
  div.className = 'message ai';
  div.innerHTML = `
    <div class="message-avatar">👩‍🏫</div>
    <div class="message-body">
      <div class="message-text" style="color:var(--muted)">
        <div class="spinner" style="display:inline-block"></div> Maestra Sol is thinking...
      </div>
    </div>`;
  el.appendChild(div);
  el.scrollTop = el.scrollHeight;
}

function removeTyping() {
  document.getElementById('typing-indicator')?.remove();
}

function renderCorrections(corrections, score, encouragement, tip) {
  const el = document.getElementById('corrections-body');
  let html = '';

  if (score != null) {
    const pct = Math.round(score * 100);
    const col = pct >= 80 ? 'var(--green)' : pct >= 60 ? 'var(--gold)' : 'var(--red)';
    document.getElementById('session-score').textContent = `Last score: ${pct}%`;
    document.getElementById('session-score').style.color = col;
  }

  if (encouragement) {
    html += `<div class="encouragement">💚 ${escHtml(encouragement)}</div>`;
  }

  if (corrections?.length) {
    html += corrections.map(c => `
      <div class="correction-item">
        <span class="correction-cat">${c.category || 'correction'}</span>
        <div class="orig">✗ ${escHtml(c.original)}</div>
        <div class="fixed">✓ ${escHtml(c.corrected)}</div>
        <div class="expl">${escHtml(c.explanation)}</div>
      </div>`).join('');
  } else {
    html += `<div class="encouragement">✅ No corrections needed — perfect!</div>`;
  }

  if (tip) {
    html += `<div class="tip-box">💡 <strong>Tip:</strong> ${escHtml(tip)}</div>`;
  }

  el.innerHTML = html;
}

/* ── Speech Recognition ── */
function setupSpeechRecognition() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) {
    document.getElementById('mic-btn').title = 'Speech not supported in this browser — use Chrome';
    return;
  }
  S.recognition = new SR();
  S.recognition.continuous    = false;
  S.recognition.interimResults = true;
  S.recognition.lang          = 'es-ES';

  S.recognition.onstart = () => {
    S.isRecording = true;
    document.getElementById('mic-btn').classList.add('recording');
    document.getElementById('mic-btn').textContent = '⏹';
  };

  S.recognition.onresult = (e) => {
    let transcript = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      transcript += e.results[i][0].transcript;
    }
    document.getElementById('chat-input').value = transcript;
  };

  S.recognition.onend = () => {
    S.isRecording = false;
    document.getElementById('mic-btn').classList.remove('recording');
    document.getElementById('mic-btn').textContent = '🎤';
    const text = document.getElementById('chat-input').value.trim();
    if (text && S.sessionActive) sendChat();
  };

  S.recognition.onerror = (e) => {
    S.isRecording = false;
    document.getElementById('mic-btn').classList.remove('recording');
    document.getElementById('mic-btn').textContent = '🎤';
    if (e.error !== 'no-speech') toast('Mic error: ' + e.error, 'error');
  };
}

function toggleMic() {
  if (!S.recognition) { toast('Speech recognition not supported. Use Chrome.', 'error'); return; }
  if (!S.sessionActive) { toast('Start a session first', 'error'); return; }
  if (S.isRecording) {
    S.recognition.stop();
  } else {
    stopSpeaking();
    S.recognition.start();
  }
}

/* ── Exam mic (separate instance for exam) ── */
function startExamMic(targetId) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { toast('Speech not supported — use Chrome', 'error'); return; }
  const rec = new SR();
  rec.lang = 'es-ES';
  rec.onresult = (e) => {
    let t = '';
    for (let i = e.resultIndex; i < e.results.length; i++) t += e.results[i][0].transcript;
    const el = document.getElementById(targetId);
    if (el) el.value = t;
    const tr = document.getElementById('exam-transcribed');
    if (tr) tr.textContent = '🎤 ' + t;
  };
  rec.onerror = (e) => { if (e.error !== 'no-speech') toast('Mic error: ' + e.error, 'error'); };
  rec.start();
  toast('🎤 Listening... speak in Spanish', 'success');
}

/* ── TTS ── */
function populateVoices() {
  const voices = window.speechSynthesis.getVoices();
  const sel    = document.getElementById('voice-select');
  if (!sel) return;
  const spanish = voices.filter(v => v.lang.startsWith('es'));
  sel.innerHTML = spanish.length
    ? spanish.map(v => `<option value="${v.name}">${v.name} (${v.lang})</option>`).join('')
    : voices.slice(0, 10).map(v => `<option value="${v.name}">${v.name} (${v.lang})</option>`).join('');

  // Auto-pick best Spanish voice
  const pref = ['Monica', 'Paulina', 'Jorge', 'Diego', 'Mónica'];
  for (const name of pref) {
    const v = voices.find(x => x.name.includes(name));
    if (v) { S.ttsVoice = v; break; }
  }
  if (!S.ttsVoice) S.ttsVoice = spanish[0] || voices[0] || null;
  if (S.ttsVoice && sel.querySelector(`[value="${S.ttsVoice.name}"]`)) {
    sel.value = S.ttsVoice.name;
  }
}

function speak(text, rate) {
  if (!S.ttsEnabled && rate === undefined) return;
  stopSpeaking();
  const utt = new SpeechSynthesisUtterance(text);
  utt.lang  = 'es-ES';
  utt.rate  = rate !== undefined ? rate : S.ttsRate;
  const selName = document.getElementById('voice-select')?.value;
  const voices  = window.speechSynthesis.getVoices();
  utt.voice = (selName && voices.find(v => v.name === selName)) || S.ttsVoice || null;

  const micBtn = document.getElementById('mic-btn');
  utt.onstart = () => { S.isSpeaking = true;  micBtn?.classList.add('speaking'); };
  utt.onend   = () => { S.isSpeaking = false; micBtn?.classList.remove('speaking'); };
  window.speechSynthesis.speak(utt);
}

function stopSpeaking() {
  window.speechSynthesis.cancel();
  S.isSpeaking = false;
  document.getElementById('mic-btn')?.classList.remove('speaking');
}

function toggleTTS() {
  S.ttsEnabled = !S.ttsEnabled;
  document.getElementById('tts-toggle').classList.toggle('on', S.ttsEnabled);
}

function testVoice() {
  speak('Hola, soy Maestra Sol. ¡Vamos a practicar español juntos!', S.ttsRate);
}

/* ── Exam ── */
async function startExam() {
  const btn = document.getElementById('exam-start-btn');
  btn.disabled    = true;
  btn.textContent = '⏳ Generating exam…';
  try {
    const exam = await api('/api/exam/generate', 'POST', {});
    S.exam      = exam;
    S.examQ     = 0;
    S.examAnswers = {};
    document.getElementById('exam-start').style.display     = 'none';
    document.getElementById('exam-questions').classList.add('active');
    document.getElementById('exam-results').classList.remove('active');
    document.getElementById('exam-subtitle').textContent = exam.title || 'Adaptive Exam';
    showExamQuestion(0);
  } catch(e) {
    toast(e.message, 'error');
  } finally {
    btn.disabled    = false;
    btn.textContent = '🚀 Generate My Exam';
  }
}

function showExamQuestion(idx) {
  const questions = S.exam?.questions || [];
  if (idx >= questions.length) { submitExam(); return; }
  const q = questions[idx];
  S.examQ = idx;

  const total = questions.length;
  document.getElementById('exam-prog-fill').style.width = ((idx / total) * 100) + '%';
  document.getElementById('exam-q-num').textContent     = `${idx + 1} / ${total}`;
  document.getElementById('q-category').textContent     = capitalize(q.category || q.type);
  document.getElementById('q-text').textContent         = q.question;

  const area = document.getElementById('q-answer-area');
  area.innerHTML = buildAnswerArea(q, idx);

  // Auto-read question aloud
  if (S.ttsEnabled) speak(q.question);
}

function buildAnswerArea(q, idx) {
  const saved = S.examAnswers[q.id] || '';
  if (q.type === 'multiple_choice') {
    return (q.options || []).map((opt, i) => `
      <button class="option-btn ${saved === opt ? 'selected' : ''}"
        onclick="selectOption(this, '${escAttr(opt)}', ${q.id})">${escHtml(opt)}</button>`
    ).join('');
  }
  if (q.type === 'fill_blank') {
    return `<input class="exam-input" id="exam-ans-${q.id}" type="text"
      placeholder="Type the missing word…" value="${escAttr(saved)}"
      onkeydown="if(event.key==='Enter') nextQuestion()">`;
  }
  if (q.type === 'translation') {
    return `<textarea class="exam-input" id="exam-ans-${q.id}"
      placeholder="Type your Spanish translation…"
      rows="3">${escHtml(saved)}</textarea>`;
  }
  if (q.type === 'conversation_sim') {
    return `
      <div class="exam-mic-area">
        <button class="btn btn-ghost" onclick="startExamMic('exam-ans-${q.id}')">🎤 Speak in Spanish</button>
        <span class="exam-transcribed" id="exam-transcribed"></span>
      </div>
      <textarea class="exam-input" id="exam-ans-${q.id}"
        placeholder="Or type your answer in Spanish…"
        rows="3">${escHtml(saved)}</textarea>`;
  }
  return `<input class="exam-input" id="exam-ans-${q.id}" type="text" placeholder="Your answer…" value="${escAttr(saved)}">`;
}

function selectOption(btn, value, qId) {
  btn.closest('#q-answer-area').querySelectorAll('.option-btn').forEach(b => b.classList.remove('selected'));
  btn.classList.add('selected');
  S.examAnswers[qId] = value;
}

function nextQuestion() {
  const q = S.exam?.questions?.[S.examQ];
  if (q) {
    if (q.type === 'multiple_choice') {
      // answer already saved by selectOption
    } else {
      const input = document.getElementById(`exam-ans-${q.id}`);
      if (input) S.examAnswers[q.id] = input.value.trim();
    }
  }
  const next = S.examQ + 1;
  if (next >= (S.exam?.questions?.length || 0)) {
    submitExam();
  } else {
    showExamQuestion(next);
  }
}

function skipQuestion() {
  const q = S.exam?.questions?.[S.examQ];
  if (q) S.examAnswers[q.id] = '';
  nextQuestion();
}

async function submitExam() {
  document.getElementById('exam-questions').classList.remove('active');
  // Show loading
  const res = document.getElementById('exam-results');
  res.classList.add('active');
  res.innerHTML = `<div style="text-align:center;padding:60px">
    <div class="spinner" style="width:40px;height:40px;border-width:4px"></div>
    <p style="margin-top:16px;color:var(--muted)">Grading your exam…</p>
  </div>`;

  try {
    const result = await api('/api/exam/evaluate', 'POST', {
      questions: S.exam.questions,
      answers:   S.examAnswers
    });
    renderExamResults(result);
    refreshProfile();
  } catch(e) {
    toast(e.message, 'error');
    res.innerHTML = `<div class="empty-state"><p>Error grading exam: ${escHtml(e.message)}</p>
      <button class="btn btn-ghost" onclick="resetExam()" style="margin-top:16px">Try Again</button></div>`;
  }
}

function renderExamResults(result) {
  const pct = Math.round((result.total_score || 0) * 100);
  const col = pct >= 80 ? 'var(--green)' : pct >= 60 ? 'var(--gold)' : 'var(--red)';

  const el = document.getElementById('exam-results');
  el.innerHTML = `
    <div style="text-align:center;margin-bottom:24px">
      <div class="score-circle" style="border-color:${col}">
        <div style="font-size:32px;font-weight:800;color:${col}">${pct}%</div>
        <span>score</span>
      </div>
      <h2 style="margin-bottom:8px">${escHtml(result.summary || 'Exam Complete!')}</h2>
    </div>

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-bottom:20px">
      <div class="card">
        <div class="card-title">✅ Strengths</div>
        ${(result.strengths || []).map(s => `<div class="badge badge-green" style="margin:3px">${escHtml(s)}</div>`).join('') || '<p style="color:var(--muted);font-size:13px">Keep practicing!</p>'}
      </div>
      <div class="card">
        <div class="card-title">🔧 Areas to Improve</div>
        ${(result.areas_to_improve || []).map(s => `<div class="badge badge-red" style="margin:3px">${escHtml(s)}</div>`).join('') || '<p style="color:var(--muted);font-size:13px">Great job!</p>'}
      </div>
    </div>

    ${(result.recommendations?.length) ? `
    <div class="card" style="margin-bottom:20px">
      <div class="card-title">💡 Recommendations</div>
      ${result.recommendations.map(r => `<div style="padding:5px 0;font-size:13px;border-bottom:1px solid var(--border)">→ ${escHtml(r)}</div>`).join('')}
    </div>` : ''}

    <div id="result-items">
      ${(result.results || []).map((r, i) => {
        const q = S.exam?.questions?.[i] || {};
        const ok = r.is_correct || r.score >= 0.7;
        return `<div class="result-item">
          <div class="result-icon">${ok ? '✅' : '❌'}</div>
          <div class="result-content">
            <div class="result-q">${escHtml(q.question || `Question ${i+1}`)}</div>
            <div class="result-ans" style="font-size:12px">
              Your answer: <strong>${escHtml(S.examAnswers[q.id] || '(skipped)')}</strong>
              ${!ok ? ` → Correct: <span style="color:var(--green)">${escHtml(r.correct_answer || '')}</span>` : ''}
            </div>
            <div class="result-feedback ${ok ? 'ok' : 'bad'}">${escHtml(r.feedback || '')}</div>
          </div>
          <div style="font-size:13px;font-weight:700;color:${ok ? 'var(--green)' : 'var(--red)'}">${Math.round((r.score||0)*100)}%</div>
        </div>`;
      }).join('')}
    </div>

    <div style="text-align:center;margin-top:24px;display:flex;gap:12px;justify-content:center">
      <button class="btn btn-ghost" onclick="navigate('progress')">📈 View Progress</button>
      <button class="btn btn-gold" onclick="resetExam()">🔄 New Exam</button>
    </div>`;
}

function resetExam() {
  S.exam        = null;
  S.examQ       = 0;
  S.examAnswers = {};
  document.getElementById('exam-start').style.display = 'block';
  document.getElementById('exam-questions').classList.remove('active');
  document.getElementById('exam-results').classList.remove('active');
  document.getElementById('exam-subtitle').textContent = 'Tests tailored to your weaknesses';
  refreshProfile();
  renderExamStart();
}

/* ── Progress ── */
async function loadProgress() {
  try {
    const data = await api('/api/progress');
    renderSessionsList(data.sessions || []);
    renderScoresChart(data.exams || []);
    renderWeaknessChart(data.weaknesses || []);
  } catch(e) { toast(e.message, 'error'); }
}

function renderSessionsList(sessions) {
  const el = document.getElementById('sessions-list');
  if (!sessions.length) {
    el.innerHTML = `<div class="empty-state" style="padding:24px"><p>No sessions yet.</p></div>`;
    return;
  }
  el.innerHTML = sessions.map(s => `
    <div style="display:flex;align-items:center;gap:12px;padding:10px 0;border-bottom:1px solid var(--border)">
      <span style="font-size:20px">${s.session_type === 'conversation' ? '💬' : '📝'}</span>
      <div style="flex:1">
        <div style="font-size:13px;font-weight:600">${capitalize(s.session_type)} Session</div>
        <div style="font-size:11px;color:var(--muted)">${fmtDate(s.started_at)}</div>
      </div>
      <span class="badge badge-gold">${s.total_messages || 0} msgs</span>
    </div>`).join('');
}

function renderScoresChart(exams) {
  const ctx = document.getElementById('scores-chart')?.getContext('2d');
  if (!ctx) return;
  if (S.scoresChart) { S.scoresChart.destroy(); S.scoresChart = null; }

  if (!exams.length) {
    ctx.canvas.parentElement.innerHTML = `<div class="empty-state" style="height:220px;display:flex;align-items:center;justify-content:center"><p>Take an exam to see your scores here!</p></div>`;
    return;
  }
  const labels = exams.slice().reverse().map((e, i) => `Exam ${i+1}`);
  const scores = exams.slice().reverse().map(e => Math.round((e.score || 0) * 100));
  S.scoresChart = new Chart(ctx, {
    type: 'line',
    data: {
      labels,
      datasets: [{
        label: 'Score %',
        data: scores,
        borderColor: '#f4a261',
        backgroundColor: 'rgba(244,162,97,.1)',
        tension: 0.3,
        fill: true,
        pointBackgroundColor: '#f4a261',
        pointRadius: 5,
      }]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        x: { ticks: { color: '#8888bb' }, grid: { color: '#2a2a45' } },
        y: { min: 0, max: 100, ticks: { color: '#8888bb', callback: v => v + '%' }, grid: { color: '#2a2a45' } }
      }
    }
  });
}

function renderWeaknessChart(weaknesses) {
  const ctx = document.getElementById('weakness-chart')?.getContext('2d');
  if (!ctx) return;
  if (S.weakChart) { S.weakChart.destroy(); S.weakChart = null; }

  if (!weaknesses.length) {
    ctx.canvas.parentElement.innerHTML = `<div class="empty-state" style="height:220px;display:flex;align-items:center;justify-content:center"><p>Practice to see weakness data here!</p></div>`;
    return;
  }
  const labels = weaknesses.map(w => capitalize(w.category));
  const counts = weaknesses.map(w => w.error_count);
  S.weakChart = new Chart(ctx, {
    type: 'bar',
    data: {
      labels,
      datasets: [{
        label: 'Errors',
        data: counts,
        backgroundColor: counts.map((_, i) => `hsl(${340 - i*20}, 70%, 55%)`),
        borderRadius: 6,
      }]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        x: { ticks: { color: '#8888bb' }, grid: { color: '#2a2a45' } },
        y: { ticks: { color: '#8888bb' }, grid: { color: '#2a2a45' } }
      }
    }
  });
}

/* ── Settings ── */
function loadSettings() {
  const p = S.profile;
  const nameEl  = document.getElementById('profile-name');
  const levelEl = document.getElementById('profile-level');
  const rateEl  = document.getElementById('tts-rate');
  if (nameEl)  nameEl.value  = p.name  || '';
  if (levelEl) levelEl.value = p.level || 'beginner';
  if (rateEl)  { rateEl.value = S.ttsRate; document.getElementById('rate-val').textContent = S.ttsRate + 'x'; }

  api('/api/health').then(h => {
    const el = document.getElementById('key-status');
    if (el) el.innerHTML = h.api_key_set
      ? `<span style="color:var(--green)">✅ API key is set</span>`
      : `<span style="color:var(--red)">❌ No API key — enter it below</span>`;
  });
}

async function saveApiKey() {
  const key = document.getElementById('api-key-input').value.trim();
  if (!key) { toast('Please enter your API key', 'error'); return; }
  try {
    await api('/api/config/apikey', 'POST', { api_key: key });
    showSaveStatus('key-save-status');
    document.getElementById('key-status').innerHTML = `<span style="color:var(--green)">✅ API key saved</span>`;
    toast('API key saved!', 'success');
  } catch(e) { toast(e.message, 'error'); }
}

async function saveProfile() {
  const name  = document.getElementById('profile-name').value.trim();
  const level = document.getElementById('profile-level').value;
  S.ttsRate   = parseFloat(document.getElementById('tts-rate').value);
  try {
    await api('/api/profile', 'POST', { name, level });
    await refreshProfile();
    showSaveStatus('profile-save-status');
    toast('Profile saved!', 'success');
  } catch(e) { toast(e.message, 'error'); }
}

function toggleKeyVis() {
  const input = document.getElementById('api-key-input');
  input.type  = input.type === 'password' ? 'text' : 'password';
}

function showSaveStatus(id) {
  const el = document.getElementById(id);
  if (!el) return;
  el.classList.add('show');
  setTimeout(() => el.classList.remove('show'), 2500);
}

function confirmReset() {
  if (confirm('⚠️ This will delete ALL your progress, sessions, and exam history. Are you sure?')) {
    toast('Reset feature coming soon — please delete the data/spanish_tutor.db file manually.', 'error');
  }
}

async function checkApiKey() {
  const h = await api('/api/health').catch(() => ({}));
  if (!h.api_key_set) {
    setTimeout(() => toast('⚙️ Go to Settings to add your Anthropic API key to get started!', 'error'), 800);
  }
}

/* ── API helper ── */
async function api(path, method = 'GET', body = null) {
  const opts = {
    method,
    headers: { 'Content-Type': 'application/json' },
  };
  if (body) opts.body = JSON.stringify(body);
  const res  = await fetch(path, opts);
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || 'Server error');
  return data;
}

/* ── Toast ── */
function toast(msg, type = '') {
  const el = document.getElementById('toast');
  el.textContent  = msg;
  el.className    = 'show ' + type;
  clearTimeout(el._timer);
  el._timer = setTimeout(() => { el.className = ''; }, 4000);
}

/* ── Utilities ── */
function capitalize(s) {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
}
function fmtDate(iso) {
  if (!iso) return '';
  try { return new Date(iso).toLocaleString(); } catch { return iso; }
}
function escHtml(str) {
  if (!str) return '';
  return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
function escAttr(str) {
  if (!str) return '';
  return String(str).replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}
