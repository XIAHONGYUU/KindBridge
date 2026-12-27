import { createSession, processChildMessage, applyConsent, getParentView, classify, leaksVerbatim } from "./engine.js";
import { SCENARIOS } from "./scenarios.js";
import { UI } from "./i18n.js";

const $ = (id) => document.getElementById(id);
const LS_KEY = "kindbridge.byok";
const LS_LANG = "kindbridge.lang";

const state = {
  lang: localStorage.getItem(LS_LANG) === "en" ? "en" : "zh",
  session: null,
  chat: [], // { role: 'bot'|'kid'|'notice'|'gate', text?, scenarioId? }
  activeScenario: null,
  listening: false,
  speaking: false,
  busy: false,
  byok: loadByok(),
};

function loadByok() {
  try { return JSON.parse(localStorage.getItem(LS_KEY) || "null"); } catch { return null; }
}
function liveEnabled() { return !!(state.byok && state.byok.apiKey); }
const t = () => UI[state.lang];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function resetAll() {
  state.session = createSession(state.lang);
  state.chat = [{ role: "bot", text: t().companionHello, hello: true }];
  state.activeScenario = null;
  stopSpeaking();
  render();
}

// ---------- Language ----------
function setLang(lang) {
  state.lang = lang === "en" ? "en" : "zh";
  localStorage.setItem(LS_LANG, state.lang);
  document.documentElement.lang = state.lang === "zh" ? "zh-CN" : "en";
  state.session.lang = state.lang;
  for (const m of state.chat) {
    if (m.hello) m.text = t().companionHello;
    if (m.scenarioId) {
      const s = SCENARIOS.find((x) => x.id === m.scenarioId);
      if (s && m.role === "kid") m.text = s.child[state.lang];
    }
  }
  // Re-run the current turn's child text in the new language when it came from a scenario.
  const cur = state.session.current;
  if (cur && cur.scenarioId) {
    const s = SCENARIOS.find((x) => x.id === cur.scenarioId);
    const consent = cur.consent;
    const edited = cur.draft !== cur.originalDraft ? cur.draft : null;
    const fresh = createSession(state.lang);
    const nt = processChildMessage(fresh, s.child[state.lang], { tier: s.tier });
    nt.scenarioId = s.id;
    nt.scenarioForced = true;
    if (consent === "approved") applyConsent(fresh, "approve", edited || undefined);
    if (consent === "kept_private") applyConsent(fresh, "keep_private");
    if (consent === "editing") applyConsent(fresh, "edit", edited || undefined);
    state.session = fresh;
    for (const m of state.chat) if (m.scenarioReply) m.text = fresh.current.childReply;
  } else if (cur) {
    cur.lang = state.lang;
  }
  render();
}

// ---------- Child input ----------
async function handleChildText(text, scenario = null) {
  const clean = String(text || "").trim();
  if (!clean || state.busy) return;
  state.chat.push({ role: "kid", text: clean, scenarioId: scenario ? scenario.id : null });
  state.activeScenario = scenario ? scenario.id : null;

  let opts = { lang: state.lang };
  if (scenario) opts.tier = scenario.tier;

  if (liveEnabled() && !scenario) {
    state.busy = true;
    state.chat.push({ role: "bot", text: t().liveThinking, thinking: true });
    render();
    try {
      const live = await callLiveModel(clean);
      opts.live = live;
      if (live.tier) opts.tier = live.tier;
      opts.fromLive = true;
    } catch (e) {
      console.warn("KindBridge live mode failed:", e && e.message);
      state.chat.push({ role: "notice", text: t().liveError, system: true });
    }
    state.chat = state.chat.filter((m) => !m.thinking);
    state.busy = false;
  }

  const turn = processChildMessage(state.session, clean, opts);
  turn.scenarioId = scenario ? scenario.id : null;
  turn.fromLive = !!opts.fromLive;
  turn.scenarioForced = !!scenario;
  state.chat.push({ role: "bot", text: turn.childReply, scenarioReply: !!scenario });
  state.chat.push({ role: "notice", turnId: turn.id });
  if (turn.tier === "L2") state.chat.push({ role: "gate", turnId: turn.id });
  render();
  const chat = $("chat");
  chat.scrollTop = chat.scrollHeight;
}

// ---------- Live BYOK ----------
async function callLiveModel(text) {
  const { apiKey, baseUrl, model } = state.byok;
  const base = (baseUrl || "https://api.openai.com/v1").replace(/\/+$/, "");
  const sys = [
    "You are KindBridge, a warm companion for a child aged 10-12. Reply in the child's language.",
    "Classify the message: L3 = self-harm, severe/repeated bullying, online stranger coercion or scam; L2 = conflict with parents the child wants them to understand but is ashamed/afraid to say; L1 = minor daily emotion.",
    "Never include the child's verbatim words in l2_draft or parent text.",
    "Return JSON only: {\"tier\":\"L1|L2|L3\",\"child_reply\":\"...\",\"l2_draft\":\"... or null\",\"risk_category\":\"self_harm|severe_bullying|online_stranger_coercion|null\"}",
  ].join("\n");
  const res = await fetch(base + "/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + apiKey },
    body: JSON.stringify({
      model: model || "gpt-4o-mini",
      temperature: 0.4,
      messages: [{ role: "system", content: sys }, { role: "user", content: text }],
    }),
  });
  if (!res.ok) throw new Error("HTTP " + res.status);
  const data = await res.json();
  const content = data.choices?.[0]?.message?.content || "";
  const jsonText = content.slice(content.indexOf("{"), content.lastIndexOf("}") + 1);
  const parsed = JSON.parse(jsonText);
  return {
    tier: ["L1", "L2", "L3"].includes(parsed.tier) ? parsed.tier : undefined,
    category: parsed.risk_category || undefined,
    childReply: parsed.child_reply || undefined,
    l2Draft: parsed.l2_draft || undefined,
  };
}

// ---------- Speech ----------
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognition = null;

function setupMic() {
  const btn = $("micBtn");
  if (!SR) {
    btn.disabled = true;
    $("voiceStatus").textContent = t().micUnsupported;
    return;
  }
  btn.disabled = false;
  if (!state.listening) $("voiceStatus").textContent = t().micIdle;
}

function toggleMic() {
  if (!SR) { $("voiceStatus").textContent = t().micUnsupported; return; }
  if (state.listening && recognition) { recognition.stop(); return; }
  recognition = new SR();
  recognition.lang = state.lang === "zh" ? "zh-CN" : "en-US";
  recognition.interimResults = true;
  recognition.continuous = false;
  let finalText = "";
  recognition.onstart = () => {
    state.listening = true;
    $("micBtn").classList.add("listening");
    $("voiceStatus").textContent = t().micListening;
    $("voiceStatus").classList.add("listening");
  };
  recognition.onresult = (ev) => {
    let interim = "";
    for (let i = ev.resultIndex; i < ev.results.length; i++) {
      const r = ev.results[i];
      if (r.isFinal) finalText += r[0].transcript; else interim += r[0].transcript;
    }
    $("textInput").value = finalText + interim;
  };
  recognition.onerror = (ev) => {
    const denied = ev.error === "not-allowed" || ev.error === "service-not-allowed";
    $("voiceStatus").textContent = denied ? t().micDenied : t().micError;
  };
  recognition.onend = () => {
    state.listening = false;
    $("micBtn").classList.remove("listening");
    $("voiceStatus").classList.remove("listening");
    if ($("voiceStatus").textContent === t().micListening) $("voiceStatus").textContent = t().micIdle;
    const v = $("textInput").value.trim();
    if (v && finalText) { $("textInput").value = ""; handleChildText(v); }
  };
  try { recognition.start(); } catch { /* already started */ }
}

function speak(text) {
  if (!("speechSynthesis" in window)) return;
  if (state.speaking) { stopSpeaking(); render(); return; }
  const u = new SpeechSynthesisUtterance(text);
  u.lang = state.lang === "zh" ? "zh-CN" : "en-US";
  u.onend = () => { state.speaking = false; render(); };
  state.speaking = true;
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(u);
  render();
}
function stopSpeaking() {
  if ("speechSynthesis" in window) window.speechSynthesis.cancel();
  state.speaking = false;
}

// ---------- Render ----------
function render() {
  const s = t();
  document.title = s.docTitle;
  $("tagline").textContent = s.tagline;
  $("intro").textContent = s.intro;
  $("langBtn").textContent = s.langToggle;
  $("settingsBtn").textContent = s.settings;
  $("resetBtn").textContent = s.reset;
  $("modeBadge").textContent = liveEnabled() ? s.liveBadge : s.demoBadge;
  $("modeBadge").classList.toggle("live", liveEnabled());
  $("scenariosTitle").textContent = s.scenariosTitle;
  for (const [a, b] of [["col1Title", "col1Title"], ["col1Sub", "col1Sub"], ["col2Title", "col2Title"], ["col2Sub", "col2Sub"], ["col3Title", "col3Title"], ["col3Sub", "col3Sub"]]) $(a).textContent = s[b];
  $("textInput").placeholder = s.placeholder;
  $("sendBtn").textContent = s.send;
  $("footer").textContent = s.footer;
  $("settingsTitle").textContent = s.settingsTitle;
  $("settingsIntro").textContent = s.settingsIntro;
  $("apiKeyLabel").textContent = s.apiKey;
  $("baseUrlLabel").textContent = s.baseUrl;
  $("modelLabel").textContent = s.model;
  $("saveKey").textContent = s.save;
  $("clearKey").textContent = s.clear;
  $("closeDrawer").textContent = s.close;
  setupMic();
  renderScenarios();
  renderChat();
  renderEngine();
  renderParent();
}

function renderScenarios() {
  const box = $("scenarios");
  box.querySelectorAll(".chip").forEach((c) => c.remove());
  for (const sc of SCENARIOS) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "chip" + (state.activeScenario === sc.id ? " active" : "");
    b.dataset.tier = sc.tier;
    b.dataset.scenario = sc.id;
    b.innerHTML = `<span class="dot"></span><span>${esc(sc.label[state.lang])}</span><small>${esc(sc.tierLabel[state.lang])}</small>`;
    b.addEventListener("click", () => {
      resetAll();
      handleChildText(sc.child[state.lang], sc);
    });
    box.appendChild(b);
  }
}

function turnById(id) { return state.session.turns.find((x) => x.id === id); }

function childNoticeFor(turn) {
  const c = state.lang;
  const notices = {
    zh: { L1: "我会告诉爸爸妈妈：你今天有点小情绪。但不会说具体是什么事，也不会把你的原话给他们。", L2: "我帮你写了一段话，用第三方的口气告诉爸爸妈妈。你先看看，可以修改，也可以不发。只有你点了「同意发送」，它才会送过去。", L3: "这件事关系到你的安全，我必须请大人一起保护你。我会告诉他们你需要帮助，但不会把你的原话照搬过去。", kept_private: "好的，这段话不会发给爸爸妈妈。他们只会收到一条不涉及具体事情的温和提醒。", approved: "已经按你同意的版本，用导师的口气告诉爸爸妈妈了。你的原话没有被转过去。" },
    en: { L1: "I'll let your parents know you had a small feeling today, but not what it was about, and never your own words.", L2: "I wrote a short note that tells your parents in a calm third-party voice. Look at it first: you can change it or not send it. It only goes to them if you tap \"Yes, send it\".", L3: "This is about your safety, so I have to ask a grown-up to help protect you. I'll tell them you need help, but I won't pass on your exact words.", kept_private: "Okay, this note won't go to your parents. They'll only get a gentle reminder that doesn't mention what happened.", approved: "Your approved version was shared with your parents in a mentor's voice. Your own words were not passed on." },
  };
  if (turn.tier === "L2" && turn.consent === "kept_private") return notices[c].kept_private;
  if (turn.tier === "L2" && turn.consent === "approved") return notices[c].approved;
  return notices[c][turn.tier];
}

function renderChat() {
  const s = t();
  const chat = $("chat");
  chat.innerHTML = "";
  for (const m of state.chat) {
    if (m.role === "notice" && m.turnId) {
      const turn = turnById(m.turnId);
      if (!turn) continue;
      const d = document.createElement("div");
      d.className = "notice" + (turn.tier === "L3" ? " l3" : "");
      d.innerHTML = `<div class="lbl">${esc(s.noticeLabel)}</div>${esc(childNoticeFor(turn))}`;
      chat.appendChild(d);
    } else if (m.role === "notice") {
      const d = document.createElement("div");
      d.className = "notice";
      d.textContent = m.text;
      chat.appendChild(d);
    } else if (m.role === "gate") {
      const turn = turnById(m.turnId);
      if (turn) chat.appendChild(renderGate(turn));
    } else {
      const d = document.createElement("div");
      d.className = "msg " + (m.role === "kid" ? "kid" : "bot");
      const who = m.role === "kid" ? s.you : s.companionName;
      const speakBtn = m.role === "bot" && !m.thinking && "speechSynthesis" in window ? `<button type="button" data-speak="1">${esc(state.speaking ? s.stopSpeak : s.speak)}</button>` : "";
      d.innerHTML = `<div class="who"><span>${esc(who)}</span>${speakBtn}</div><div class="txt">${esc(m.text)}</div>`;
      const sb = d.querySelector("[data-speak]");
      if (sb) sb.addEventListener("click", () => speak(m.text));
      chat.appendChild(d);
    }
  }
}

function draftInLang(turn) {
  // Template drafts follow the UI language unless the child edited them.
  if (turn.draft !== turn.originalDraft) return turn.draft;
  if (turn.live && turn.live.l2Draft) return turn.draft;
  const probe = createSession(state.lang);
  const p = processChildMessage(probe, turn.childText, { tier: "L2", topicHint: turn.topic === "comparison" ? "比较" : turn.topic === "screen" ? "游戏" : "" });
  return p.tier === "L2" ? p.draft : turn.draft;
}

function renderGate(turn) {
  const s = t();
  const g = document.createElement("div");
  g.className = "gate";
  g.dataset.gate = turn.consent;
  const editing = turn.consent === "editing";
  const resolved = turn.consent === "approved" || turn.consent === "kept_private";
  const isCurrent = state.session.current === turn;
  g.innerHTML = `
    <h3>${esc(s.gateTitle)}</h3>
    <p class="hint">${esc(s.gateHint)}</p>
    <textarea class="draft" ${editing && isCurrent ? "" : "readonly"}>${esc(draftInLang(turn))}</textarea>
    ${resolved || !isCurrent ? "" : `<div class="row">
      <button type="button" class="approve" data-act="approve">${esc(s.approve)}</button>
      <button type="button" class="edit" data-act="${editing ? "save" : "edit"}">${esc(editing ? s.saveEdit : s.edit)}</button>
      <button type="button" class="private" data-act="keep_private">${esc(s.keepPrivate)}</button>
    </div>`}
    <div class="status ${turn.consent === "approved" ? "ok" : "priv"}">${
      turn.consent === "approved" ? esc(s.gateApproved) : turn.consent === "kept_private" ? esc(s.gatePrivate) : editing ? esc(s.gateEditing) : ""
    }</div>`;
  g.querySelectorAll("[data-act]").forEach((b) => b.addEventListener("click", () => {
    const act = b.dataset.act;
    const ta = g.querySelector("textarea");
    if (act === "edit") applyConsent(state.session, "edit");
    else if (act === "save") { applyConsent(state.session, "edit", ta.value); state.session.current.consent = "pending"; }
    else if (act === "approve") applyConsent(state.session, "approve", editing ? ta.value : undefined);
    else if (act === "keep_private") applyConsent(state.session, "keep_private");
    render();
  }));
  return g;
}

function renderEngine() {
  const s = t();
  const body = $("engineBody");
  const turn = state.session.current;
  const ladder = `<div class="ladder">
    ${["L1", "L2", "L3"].map((k) => `<div class="rung ${k} ${turn && turn.tier === k ? "active" : ""}" data-rung="${k}"><b>${esc(s["tier" + k])}</b><span>${esc(s["tier" + k + "Desc"])}</span></div>`).join("")}
  </div>`;
  if (!turn) { body.innerHTML = `<div class="empty">${esc(s.engineEmpty)}</div>` + ladder; return; }

  const auto = classify(turn.childText);
  let why;
  if (turn.scenarioForced) why = s.detectedScenario;
  else if (turn.fromLive) why = s.detectedLive;
  else if (auto.matched.length) why = `${s.detectedKeywords}: ${auto.matched.map(esc).join(", ")}`;
  else why = s.detectedDefault;

  const view = getParentView(state.session, state.lang);
  let flow, pill;
  if (view.state === "l3" && turn.tier !== "L3") { flow = s.flowSent; pill = "alert"; }
  else if (turn.tier === "L2" && (turn.consent === "pending" || turn.consent === "editing")) { flow = s.flowBlocked; pill = "blocked"; }
  else if (turn.tier === "L2" && turn.consent === "kept_private") { flow = s.flowPrivate; pill = "sent"; }
  else { flow = s.flowSent; pill = turn.tier === "L3" ? "alert" : "sent"; }

  const consentMap = { none: s.consentNone, pending: s.consentPending, editing: s.consentEditing, approved: s.consentApproved, kept_private: s.consentPrivate };
  const parentTexts = [view.body, view.blindSpot || "", ...(view.guidance || [])];
  const leak = parentTexts.some((x) => leaksVerbatim(x, turn.childText));

  body.innerHTML = ladder + `
    <dl class="kv">
      <dt>${esc(s.detectedBy)}</dt><dd>${why}</dd>
      <dt>${esc(s.consentState)}</dt><dd>${esc(turn.tier === "L2" ? consentMap[turn.consent] : s.consentNone)}</dd>
      <dt>${esc(s.flowTitle)}</dt><dd><span class="pill ${pill}" data-flow="${pill}">${esc(flow)}</span></dd>
      <dt>${esc(s.verbatimCheck)}</dt><dd>${leak ? "✗" : esc(s.verbatimPass)}</dd>
    </dl>
    ${view.state !== "empty" ? `<div class="flow-text">${esc(view.body)}</div>` : ""}`;
}

function renderParent() {
  const s = t();
  const body = $("parentBody");
  const view = getParentView(state.session, state.lang);
  let html;
  if (view.state === "empty") {
    html = `<div class="empty" data-parent="empty"><b>${esc(s.parentEmpty)}</b><br/>${esc(s.parentEmptyHint)}</div>`;
  } else {
    html = `<div class="mentor-card ${view.tier === "L3" ? "l3" : ""}" data-parent="${esc(view.state)}">
      <div class="from">${esc(s.parentMentor)} · ${esc(s["tier" + view.tier])}</div>
      <h3>${esc(view.title)}</h3>
      <p>${esc(view.body)}</p>
      ${view.blindSpot ? `<div class="blind"><b>${esc(s.parentBlindSpot)}</b>${esc(view.blindSpot)}</div>` : ""}
      ${view.guidance && view.guidance.length ? `<div class="gtitle">${esc(s.parentGuidance)}</div><ol>${view.guidance.map((g) => `<li>${esc(g)}</li>`).join("")}</ol>` : ""}
    </div>`;
  }
  body.innerHTML = html + `<div class="parent-foot">${esc(s.parentFooter)}</div>`;
}

// ---------- Settings drawer ----------
function openDrawer(open) {
  $("drawer").classList.toggle("open", open);
  $("backdrop").classList.toggle("open", open);
  $("drawer").setAttribute("aria-hidden", open ? "false" : "true");
  if (open) {
    $("apiKey").value = state.byok?.apiKey || "";
    $("baseUrl").value = state.byok?.baseUrl || "https://api.openai.com/v1";
    $("model").value = state.byok?.model || "gpt-4o-mini";
  }
}

// ---------- Wire up ----------
function init() {
  const params = new URLSearchParams(location.search);
  if (params.get("lang") === "en" || params.get("lang") === "zh") state.lang = params.get("lang");
  resetAll();
  document.documentElement.lang = state.lang === "zh" ? "zh-CN" : "en";

  $("langBtn").addEventListener("click", () => setLang(state.lang === "zh" ? "en" : "zh"));
  $("resetBtn").addEventListener("click", resetAll);
  $("micBtn").addEventListener("click", toggleMic);
  $("textForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const v = $("textInput").value;
    $("textInput").value = "";
    handleChildText(v);
  });
  $("textInput").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("textForm").requestSubmit(); }
  });
  $("settingsBtn").addEventListener("click", () => openDrawer(true));
  $("closeDrawer").addEventListener("click", () => openDrawer(false));
  $("backdrop").addEventListener("click", () => openDrawer(false));
  $("saveKey").addEventListener("click", () => {
    const apiKey = $("apiKey").value.trim();
    state.byok = apiKey ? { apiKey, baseUrl: $("baseUrl").value.trim() || "https://api.openai.com/v1", model: $("model").value.trim() || "gpt-4o-mini" } : null;
    if (state.byok) localStorage.setItem(LS_KEY, JSON.stringify(state.byok)); else localStorage.removeItem(LS_KEY);
    openDrawer(false);
    render();
  });
  $("clearKey").addEventListener("click", () => {
    state.byok = null;
    localStorage.removeItem(LS_KEY);
    $("apiKey").value = "";
    openDrawer(false);
    render();
  });

  const sc = SCENARIOS.find((x) => x.id === params.get("scenario"));
  if (sc) handleChildText(sc.child[state.lang], sc).then(() => {
    if (sc.tier === "L2" && params.get("consent") === "approve") { applyConsent(state.session, "approve"); render(); }
  });
  render();
}

init();

// Expose for automated browser checks.
window.KindBridge = { state, getParentView, classify };
