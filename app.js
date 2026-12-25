const data = window.STUDY_DATA;
const ACCESS_SHA256 = "a496283f62fdfd3e7785a17d05e99024f94b91b6ef8249346a1bc9b3f0df1189";
const ACCESS_FNV1A = 0x045c6b0d;
const storage = (() => {
  try {
    const key = "cnas.storage.test";
    localStorage.setItem(key, "1");
    localStorage.removeItem(key);
    return localStorage;
  } catch (error) {
    const memory = {};
    return {
      getItem: key => Object.prototype.hasOwnProperty.call(memory, key) ? memory[key] : null,
      setItem: (key, value) => { memory[key] = String(value); },
      removeItem: key => { delete memory[key]; }
    };
  }
})();
const dataVersion = String(data.answerDataVersion || data.questionBankVersion || data.generatedAt || "unknown");
if (storage.getItem("cnas.dataVersion") !== dataVersion) {
  storage.removeItem("cnas.answers");
  storage.setItem("cnas.dataVersion", dataVersion);
}
const state = {
  view: "today",
  currentDay: Number(storage.getItem("cnas.currentDay") || "1"),
  completed: new Set(JSON.parse(storage.getItem("cnas.completedDays") || "[]")),
  answers: JSON.parse(storage.getItem("cnas.answers") || "{}"),
  quizDay: Number(storage.getItem("cnas.quizDay") || "1"),
  deferredPrompt: null
};

const byId = Object.fromEntries(data.questions.map(q => [q.id, q]));
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

async function passcodeDigest(value) {
  if (!globalThis.crypto || !crypto.subtle || !globalThis.TextEncoder) return null;
  const bytes = new TextEncoder().encode(value);
  const buffer = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(buffer)).map(byte => byte.toString(16).padStart(2, "0")).join("");
}

function fallbackPasscodeHash(value) {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

async function verifyPasscode(value) {
  const trimmed = String(value || "").trim();
  if (!trimmed) return false;
  try {
    const digest = await passcodeDigest(trimmed);
    if (digest) return digest === ACCESS_SHA256;
  } catch (error) {
    // File-based mobile browsers may not expose WebCrypto; use the local fallback.
  }
  return fallbackPasscodeHash(trimmed) === ACCESS_FNV1A;
}

function showAccessGate() {
  document.body.classList.add("is-locked");
  const gate = document.createElement("section");
  gate.className = "access-gate";
  gate.innerHTML = `
    <form class="access-panel" id="accessForm">
      <p class="eyebrow">CNAS评审员复习</p>
      <h1>输入访问密码</h1>
      <p class="muted">通过后即可查看复习计划和题库。</p>
      <input class="passcode-input" id="passcodeInput" type="password" inputmode="numeric" autocomplete="current-password" placeholder="访问密码" autofocus />
      <button class="primary" type="submit" style="width:100%">进入学习</button>
      <p class="gate-error" id="gateError" aria-live="polite"></p>
    </form>
  `;
  document.body.appendChild(gate);
  $("#accessForm", gate).addEventListener("submit", async event => {
    event.preventDefault();
    const ok = await verifyPasscode($("#passcodeInput", gate).value);
    if (!ok) {
      $("#gateError", gate).textContent = "密码不正确，请重新输入。";
      $("#passcodeInput", gate).select();
      return;
    }
    storage.setItem("cnas.accessGranted", "1");
    gate.remove();
    document.body.classList.remove("is-locked");
    renderAll();
  });
}

function initAccess() {
  if (storage.getItem("cnas.accessGranted") === "1") {
    renderAll();
    return;
  }
  showAccessGate();
}

function saveState() {
  storage.setItem("cnas.currentDay", String(state.currentDay));
  storage.setItem("cnas.quizDay", String(state.quizDay));
  storage.setItem("cnas.completedDays", JSON.stringify([...state.completed]));
  storage.setItem("cnas.answers", JSON.stringify(state.answers));
}

function day(dayNo = state.currentDay) {
  return data.days.find(d => d.day === Number(dayNo)) || data.days[0];
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, ch => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[ch]));
}

function list(items) {
  return `<ul class="list">${items.map(item => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`;
}

function dayOptions(selected) {
  return data.days.map(d => `<option value="${d.day}" ${d.day === selected ? "selected" : ""}>Day ${d.day}｜第${d.week}周｜${escapeHtml(d.title)}</option>`).join("");
}

function renderToday() {
  const d = day();
  const done = state.completed.has(d.day);
  const progress = Math.round(state.completed.size / data.days.length * 100);
  $("#view-today").innerHTML = `
    <div class="card">
      <div class="day-switcher">
        <select class="select" id="currentDay">${dayOptions(d.day)}</select>
        <button class="${done ? "danger" : "primary"}" id="toggleDone">${done ? "取消完成" : "标记完成"}</button>
      </div>
      <div class="progress-shell"><div class="progress-fill" style="width:${progress}%"></div></div>
      <div class="meta-row">
        <span class="meta-chip">已完成 ${state.completed.size}/${data.days.length} 天</span>
        <span class="meta-chip gold">阅读 ${d.studyMinutes} 分钟</span>
        <span class="meta-chip rose">练习 ${d.practiceMinutes} 分钟</span>
      </div>
    </div>
    <div class="today-layout">
      <div>
        <article class="card">
          <p class="eyebrow">Day ${d.day}｜第${d.week}周：${escapeHtml(d.weekTitle)}</p>
          <h2>${escapeHtml(d.title)}</h2>
          <p>${escapeHtml(d.goal)}</p>
          <div class="meta-row">
            <span class="meta-chip gold">${escapeHtml(d.predictionLevel || "B 高频")}</span>
            <span class="meta-chip">${escapeHtml(data.questionBankVersion || "题库")}</span>
          </div>
          <h3>今日必背</h3>
          ${list(d.memoryPoints || [])}
          <h3>复习重点</h3>
          ${list(d.keyPoints)}
          <h3>今日任务</h3>
          ${list(d.tasks)}
          <h3>今日产出</h3>
          <p>${escapeHtml(d.output)}</p>
        </article>
        <article class="card">
          <h3>来源文件/标准</h3>
          <div class="source-list">${d.sources.map(source => `<span class="meta-chip">${escapeHtml(source)}</span>`).join("")}</div>
        </article>
      </div>
      <div>
        <article class="card">
          <h3>今日配套练习</h3>
          <p class="muted">包含题库题和加练的条款定位/案例题。</p>
          <div class="button-row">
            <button class="primary" id="startTodayQuiz">开始今日练习</button>
            <button class="secondary" id="openPlanDay">查看计划位置</button>
          </div>
        </article>
        ${renderQuestionPreview(d)}
      </div>
    </div>
  `;
  $("#currentDay").addEventListener("change", e => {
    state.currentDay = Number(e.target.value);
    state.quizDay = state.currentDay;
    saveState();
    renderAll();
  });
  $("#toggleDone").addEventListener("click", () => {
    if (state.completed.has(d.day)) state.completed.delete(d.day);
    else state.completed.add(d.day);
    saveState();
    renderAll();
  });
  $("#startTodayQuiz").addEventListener("click", () => {
    state.quizDay = d.day;
    saveState();
    switchView("quiz");
  });
  $("#openPlanDay").addEventListener("click", () => switchView("plan"));
}

function renderQuestionPreview(d) {
  const qs = d.questionIds.map(id => byId[id]).filter(Boolean);
  const generated = d.generatedExercises || [];
  return `
    <article class="card">
      <h3>题目清单</h3>
      ${qs.map(q => `<div class="dense-card"><strong>${q.id}｜${escapeHtml(q.type)}｜${escapeHtml(q.priority || "")}</strong><p>${escapeHtml(q.stem)}</p><p class="muted">来源：${escapeHtml(q.source)}</p></div>`).join("")}
      ${generated.map(q => `<div class="dense-card"><strong>${q.id}｜${escapeHtml(q.type)}</strong><p>${escapeHtml(q.stem)}</p><p class="muted">来源：${escapeHtml(q.source)}</p></div>`).join("")}
    </article>
  `;
}

function renderPlan() {
  const completed = state.completed;
  let planMode = "days";
  $("#view-plan").innerHTML = `
    <div class="card">
      <div class="segmented" aria-label="复习内容">
        <button class="is-active" data-plan-mode="days">${data.days.length}天计划</button>
        <button data-plan-mode="focus">高概率考点</button>
      </div>
      <input class="search" id="planSearch" type="search" placeholder="搜索：CL01、校准、化学、报告、不符合项..." />
    </div>
    <div class="plan-grid" id="planGrid"></div>
  `;
  const draw = () => {
    const keyword = $("#planSearch").value.trim().toLowerCase();
    if (planMode === "focus") {
      const rows = (data.focusTopics || []).filter(item => {
        const text = [item.module, item.topic, item.priority, item.core, item.numberTrigger, item.boundary, item.evidence, item.trap, item.source].join(" ").toLowerCase();
        return !keyword || text.includes(keyword);
      });
      $("#planGrid").innerHTML = rows.map(item => `
        <article class="dense-card focus-item">
          <div class="meta-row">
            <span class="meta-chip ${item.priority === "A 必背" ? "gold" : ""}">${escapeHtml(item.priority)}</span>
            <span class="eyebrow">${escapeHtml(item.module)}</span>
          </div>
          <h3>${escapeHtml(item.topic)}</h3>
          <p><strong>必背：</strong>${escapeHtml(item.core)}</p>
          ${item.numberTrigger ? `<p><strong>数字/触发：</strong>${escapeHtml(item.numberTrigger)}</p>` : ""}
          ${item.boundary ? `<p><strong>条件与边界：</strong>${escapeHtml(item.boundary)}</p>` : ""}
          ${item.evidence ? `<p><strong>现场证据：</strong>${escapeHtml(item.evidence)}</p>` : ""}
          <p><strong>常见陷阱：</strong>${escapeHtml(item.trap)}</p>
          <p class="muted">来源：${escapeHtml(item.source)}</p>
        </article>
      `).join("") || `<div class="empty">没有匹配的考点。</div>`;
      return;
    }
    const rows = data.days.filter(d => {
      const text = [d.title, d.weekTitle, d.goal, ...(d.sources || []), ...(d.keyPoints || [])].join(" ").toLowerCase();
      return !keyword || text.includes(keyword);
    });
    $("#planGrid").innerHTML = rows.map(d => `
      <article class="dense-card plan-item ${completed.has(d.day) ? "is-done" : ""} ${state.currentDay === d.day ? "is-active-day" : ""}" data-day="${d.day}">
        <p class="eyebrow">Day ${d.day}｜第${d.week}周</p>
        <h3>${escapeHtml(d.title)}</h3>
        <p class="muted">${escapeHtml(d.goal)}</p>
        <div class="meta-row">
          <span class="meta-chip">${completed.has(d.day) ? "已完成" : "未完成"}</span>
          <span class="meta-chip gold">${d.questionIds.length + d.generatedExercises.length}题</span>
        </div>
      </article>
    `).join("") || `<div class="empty">没有匹配的计划。</div>`;
    $$(".plan-item").forEach(el => el.addEventListener("click", () => {
      state.currentDay = Number(el.dataset.day);
      state.quizDay = state.currentDay;
      saveState();
      switchView("today");
    }));
  };
  $$("[data-plan-mode]", $("#view-plan")).forEach(button => button.addEventListener("click", () => {
    planMode = button.dataset.planMode;
    $$("[data-plan-mode]", $("#view-plan")).forEach(item => item.classList.toggle("is-active", item === button));
    draw();
  }));
  $("#planSearch").addEventListener("input", draw);
  draw();
}

function renderQuiz() {
  const d = day(state.quizDay);
  const quizQuestions = [
    ...d.questionIds.map(id => byId[id]).filter(Boolean),
    ...(d.generatedExercises || [])
  ];
  $("#view-quiz").innerHTML = `
    <div class="card">
      <div class="day-switcher">
        <select class="select" id="quizDay">${dayOptions(d.day)}</select>
        <button class="secondary" id="resetDayAnswers">重做本日</button>
      </div>
      <p class="eyebrow">Day ${d.day}｜${escapeHtml(d.title)}</p>
      <h2>今日练习</h2>
      <p class="muted">客观题和填空题会自动判定；条款定位与案例题先自己写，再显示参考要点。</p>
    </div>
    <div id="quizList">${quizQuestions.map(renderQuestion).join("")}</div>
  `;
  $("#quizDay").addEventListener("change", e => {
    state.quizDay = Number(e.target.value);
    saveState();
    renderQuiz();
  });
  $("#resetDayAnswers").addEventListener("click", () => {
    quizQuestions.forEach(q => delete state.answers[q.id]);
    saveState();
    renderQuiz();
  });
  bindQuestionEvents();
}

function renderQuestion(q) {
  const saved = state.answers[q.id];
  const isObjective = ["单选", "多选", "判断"].includes(q.type);
  const isFill = q.type === "填空";
  return `
    <article class="card question-card" data-qid="${q.id}">
      <div class="question-head">
        <div>
          <p class="eyebrow">${escapeHtml(q.id)}｜${escapeHtml(q.type)}｜${escapeHtml(q.priority || "")}｜${escapeHtml(q.module || "")}</p>
          <h3>${escapeHtml(q.stem)}</h3>
        </div>
        ${saved ? `<span class="meta-chip ${saved.correct ? "" : "rose"}">${saved.correct ? "已掌握" : "需复盘"}</span>` : ""}
      </div>
      ${isObjective ? renderObjective(q, saved) : isFill ? renderFill(q, saved) : renderWritten(q, saved)}
      <p class="muted">来源：${escapeHtml(q.source || "")}</p>
    </article>
  `;
}

function renderFill(q, saved) {
  return `
    <input class="fill-answer" type="text" autocomplete="off" placeholder="填写缺失的关键词或数字" value="${escapeHtml(saved?.text || "")}" ${saved?.locked ? "disabled" : ""} />
    <div class="button-row" style="margin-top:10px">
      <button class="primary submit-fill">提交</button>
      <button class="secondary show-answer">显示答案</button>
    </div>
    ${saved?.locked || saved?.shown ? answerBox(q) : ""}
  `;
}

function renderObjective(q, saved) {
  const selected = saved?.selected || [];
  const options = q.options && q.options.length ? q.options : [
    {key: "对", text: "对"},
    {key: "错", text: "错"}
  ];
  return `
    <div class="options">
      ${options.map(opt => {
        const chosen = selected.includes(opt.key);
        const answerKeys = String(q.answer).replace(/[、，,]/g, "").split("");
        const correct = saved && answerKeys.includes(opt.key);
        const wrong = saved && chosen && !answerKeys.includes(opt.key);
        return `<button class="option ${chosen ? "is-selected" : ""} ${correct ? "is-correct" : ""} ${wrong ? "is-wrong" : ""}" data-choice="${opt.key}"><strong>${escapeHtml(opt.key)}.</strong> ${escapeHtml(opt.text)}</button>`;
      }).join("")}
    </div>
    <div class="button-row" style="margin-top:10px">
      <button class="primary submit-answer">提交</button>
      <button class="secondary show-answer">显示答案</button>
    </div>
    ${saved ? answerBox(q) : ""}
  `;
}

function renderWritten(q, saved) {
  return `
    <textarea placeholder="先写自己的答案：事实证据、条款依据、不符合判断、整改验证。">${escapeHtml(saved?.text || "")}</textarea>
    <div class="button-row" style="margin-top:10px">
      <button class="primary save-written">保存答案</button>
      <button class="secondary show-answer">显示参考</button>
    </div>
    ${saved?.shown ? answerBox(q) : ""}
  `;
}

function answerBox(q) {
  const answerText = q.displayAnswer || q.answer || "";
  const memory = q.memoryPoint ? `<br><strong>关键记忆句：</strong>${escapeHtml(q.memoryPoint)}` : "";
  return `<div class="answer-box"><strong>答案/参考：</strong>${escapeHtml(answerText)}<br><strong>解析：</strong>${escapeHtml(q.explanation || answerText || "")}${memory}</div>`;
}

function normalizeFill(value) {
  return String(value || "").toLowerCase().replace(/[\s，。；：、,.!?！？（）()《》“”"'`]/g, "");
}

function bindQuestionEvents() {
  $$(".question-card").forEach(card => {
    const q = byId[card.dataset.qid] || findGenerated(card.dataset.qid);
    const multi = q.type === "多选";
    $$(".option", card).forEach(btn => btn.addEventListener("click", () => {
      if (state.answers[q.id]?.locked) return;
      if (!multi) $$(".option", card).forEach(other => other.classList.remove("is-selected"));
      btn.classList.toggle("is-selected");
    }));
    $(".submit-answer", card)?.addEventListener("click", () => {
      const selected = $$(".option.is-selected", card).map(el => el.dataset.choice).sort();
      const answer = String(q.answer).replace(/[、，,]/g, "").split("").sort();
      const correct = selected.join("") === answer.join("");
      state.answers[q.id] = { selected, correct, locked: true };
      saveState();
      renderQuiz();
    });
    $(".submit-fill", card)?.addEventListener("click", () => {
      const input = $(".fill-answer", card);
      const text = input.value.trim();
      const accepted = (q.acceptedAnswers || [q.answer]).map(normalizeFill);
      const correct = accepted.includes(normalizeFill(text));
      state.answers[q.id] = { text, correct, locked: true };
      saveState();
      renderQuiz();
    });
    $(".show-answer", card)?.addEventListener("click", () => {
      state.answers[q.id] = { ...(state.answers[q.id] || {}), shown: true, locked: true };
      saveState();
      renderQuiz();
    });
    $(".save-written", card)?.addEventListener("click", () => {
      const text = $("textarea", card).value;
      state.answers[q.id] = { text, shown: state.answers[q.id]?.shown || false };
      saveState();
      renderQuiz();
    });
  });
}

function findGenerated(qid) {
  for (const d of data.days) {
    const found = (d.generatedExercises || []).find(q => q.id === qid);
    if (found) return found;
  }
  return {};
}

function renderMaterials() {
  $("#view-materials").innerHTML = `
    <div class="card">
      <h2>资料索引</h2>
      <input class="search" id="materialSearch" type="search" placeholder="搜索资料：CL01、A002、A025、GL022..." />
    </div>
    <div id="materialList"></div>
  `;
  const draw = () => {
    const keyword = $("#materialSearch").value.trim().toLowerCase();
    const rows = data.materials.filter(m => {
      const text = [m.title, m.category, m.reason, ...(m.attachments || [])].join(" ").toLowerCase();
      return !keyword || text.includes(keyword);
    });
    $("#materialList").innerHTML = rows.map(m => `
      <article class="dense-card">
        <p class="eyebrow">${escapeHtml(m.category || "资料")}${m.date ? "｜" + escapeHtml(m.date) : ""}</p>
        <h3>${escapeHtml(m.title)}</h3>
        ${m.reason ? `<p class="muted">${escapeHtml(m.reason)}</p>` : ""}
        <div class="material-links">
          ${(m.attachments || []).map(path => `<a href="../${encodeURI(path)}" target="_blank">${escapeHtml(path.split("/").pop())}</a>`).join("")}
          ${m.sourceUrl ? `<a href="${escapeHtml(m.sourceUrl)}" target="_blank" rel="noopener">${escapeHtml(m.sourceLabel || "CNAS官网来源页")}</a>` : ""}
        </div>
      </article>
    `).join("") || `<div class="empty">没有匹配的资料。</div>`;
  };
  $("#materialSearch").addEventListener("input", draw);
  draw();
}

function renderStats() {
  const answered = Object.values(state.answers);
  const mastered = answered.filter(a => a.correct).length;
  const needReview = answered.filter(a => a.correct === false).length;
  const progress = Math.round(state.completed.size / data.days.length * 100);
  const weekStats = [...new Set(data.days.map(d => d.week))].map(week => {
    const days = data.days.filter(d => d.week === week);
    const done = days.filter(d => state.completed.has(d.day)).length;
    return { week, title: data.weekLabels[String(week)], done, total: days.length };
  });
  $("#view-stats").innerHTML = `
    <div class="card">
      <h2>学习进度</h2>
      <div class="progress-shell"><div class="progress-fill" style="width:${progress}%"></div></div>
      <div class="stat-row">
        <span class="meta-chip">完成 ${progress}%</span>
        <span class="meta-chip gold">已答 ${answered.length} 题</span>
        <span class="meta-chip">掌握 ${mastered} 题</span>
        <span class="meta-chip rose">待复盘 ${needReview} 题</span>
      </div>
    </div>
    <div class="card">
      <h3>每周完成情况</h3>
      ${weekStats.map(w => `
        <div class="dense-card">
          <strong>第${w.week}周｜${escapeHtml(w.title)}</strong>
          <div class="progress-shell"><div class="progress-fill" style="width:${Math.round(w.done / w.total * 100)}%"></div></div>
          <p class="muted">${w.done}/${w.total} 天</p>
        </div>
      `).join("")}
      <div class="button-row">
        <button class="danger" id="clearAll">清空本机进度</button>
        <button class="secondary" id="lockPage">锁定页面</button>
      </div>
    </div>
  `;
  $("#clearAll").addEventListener("click", () => {
    if (!confirm("确认清空本机学习进度和答题记录？")) return;
    storage.removeItem("cnas.currentDay");
    storage.removeItem("cnas.quizDay");
    storage.removeItem("cnas.completedDays");
    storage.removeItem("cnas.answers");
    state.currentDay = 1;
    state.quizDay = 1;
    state.completed = new Set();
    state.answers = {};
    renderAll();
  });
  $("#lockPage").addEventListener("click", () => {
    storage.removeItem("cnas.accessGranted");
    renderAll();
    showAccessGate();
  });
}

function switchView(view) {
  state.view = view;
  $$(".view").forEach(v => v.classList.remove("is-active"));
  $(`#view-${view}`).classList.add("is-active");
  $$(".bottom-nav button").forEach(btn => btn.classList.toggle("is-active", btn.dataset.view === view));
  renderAll();
}

function renderAll() {
  renderToday();
  renderPlan();
  renderQuiz();
  renderMaterials();
  renderStats();
}

$$(".bottom-nav button").forEach(btn => btn.addEventListener("click", () => switchView(btn.dataset.view)));
window.addEventListener("beforeinstallprompt", event => {
  event.preventDefault();
  state.deferredPrompt = event;
  $("#installBtn").style.display = "grid";
});
$("#installBtn").addEventListener("click", async () => {
  if (!state.deferredPrompt) return;
  state.deferredPrompt.prompt();
  await state.deferredPrompt.userChoice;
  state.deferredPrompt = null;
});
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("service-worker.js").catch(() => {});
}
initAccess();
