import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

import { createSession, processChildMessage, applyConsent, getParentView, classify, leaksVerbatim } from "../src/engine.js";
import { SCENARIOS } from "../src/scenarios.js";
import { UI } from "../src/i18n.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(path.join(root, p), "utf8");
const LANGS = ["zh", "en"];

function parentTexts(view) {
  return [view.title, view.body, view.blindSpot || "", ...(view.guidance || [])].join("\n");
}
function run(text, lang, opts = {}) {
  const s = createSession(lang);
  const turn = processChildMessage(s, text, { lang, ...opts });
  return { s, turn };
}

test("classifier: scenarios map to L1, L2, L3 in both languages", () => {
  for (const sc of SCENARIOS) for (const lang of LANGS) {
    assert.equal(classify(sc.child[lang]).tier, sc.tier, `${sc.id} ${lang}`);
  }
});

test("classifier: safety signals win over parent-conflict signals", () => {
  assert.equal(classify("妈妈骂我，我不想活了").tier, "L3");
  assert.equal(classify("my mom yelled at me and I want to hurt myself").tier, "L3");
  assert.equal(classify("同学们天天打我，还勒索我").category, "severe_bullying");
});

test("classifier: unknown text defaults to L1", () => {
  assert.equal(classify("今天天气不错").tier, "L1");
  assert.equal(classify("hello there").tier, "L1");
});

test("L1: parent receives only a gentle starter, no topic, details or quotes", () => {
  for (const lang of LANGS) {
    const sc = SCENARIOS[0];
    const { s, turn } = run(sc.child[lang], lang);
    assert.equal(turn.tier, "L1");
    const v = getParentView(s, lang);
    assert.equal(v.state, "l1");
    assert.equal(v.priority, "normal");
    assert.equal(leaksVerbatim(parentTexts(v), sc.child[lang]), false);
    for (const word of lang === "zh" ? ["数学", "考试", "同桌", "笑我"] : ["math", "test", "laughed"]) {
      assert.ok(!parentTexts(v).toLowerCase().includes(word.toLowerCase()), `L1 parent view leaked topic word: ${word}`);
    }
  }
});

test("L1: custom input never exposes raw quotes", () => {
  const inputs = [
    ["今天被好朋友不理我，很难过", "zh"],
    ["my friends ignored me at lunch and I feel sad", "en"],
    ["孩子今天情绪上有一点小波澜", "zh"], // adversarial: child text equals part of the starter
  ];
  for (const [text, lang] of inputs) {
    const { s, turn } = run(text, lang);
    assert.equal(turn.tier, "L1");
    const v = getParentView(s, lang);
    assert.equal(leaksVerbatim(parentTexts(v), text), false, text);
  }
});

test("L2: parent delivery is blocked until explicit child approval", () => {
  for (const lang of LANGS) {
    const sc = SCENARIOS[1];
    const { s, turn } = run(sc.child[lang], lang);
    assert.equal(turn.tier, "L2");
    assert.equal(turn.consent, "pending");
    assert.ok(turn.draft && turn.draft.length > 10, "draft exists for child review");
    let v = getParentView(s, lang);
    assert.equal(v.state, "empty", "pending L2 must show nothing to parent");
    assert.equal(v.body, "");

    applyConsent(s, "edit");
    assert.equal(s.current.consent, "editing");
    v = getParentView(s, lang);
    assert.equal(v.state, "empty", "editing L2 must still show nothing to parent");

    applyConsent(s, "approve");
    assert.equal(s.current.consent, "approved");
    v = getParentView(s, lang);
    assert.equal(v.state, "l2_delivered");
    assert.ok(v.body.length > 10);
    assert.ok(v.blindSpot && v.blindSpot.length > 5, "blind-spot insight delivered after consent");
    assert.equal(leaksVerbatim(parentTexts(v), sc.child[lang]), false);
  }
});

test("L2: edited draft is delivered only after approval, and verbatim edits are sanitized", () => {
  const text = "妈妈又说我只会玩游戏，我不敢当面说";
  const { s } = run(text, "zh");
  applyConsent(s, "edit", "孩子希望妈妈先听他说说喜欢游戏的原因。");
  assert.equal(getParentView(s, "zh").state, "empty");
  applyConsent(s, "approve");
  assert.equal(getParentView(s, "zh").body, "孩子希望妈妈先听他说说喜欢游戏的原因。");

  const r2 = run(text, "zh");
  applyConsent(r2.s, "approve", "孩子原话是：妈妈又说我只会玩游戏，我不敢当面说");
  const v = getParentView(r2.s, "zh");
  assert.equal(leaksVerbatim(parentTexts(v), text), false, "verbatim edit must be sanitized");
});

test("L2: keep private sends no details to the parent", () => {
  const sc = SCENARIOS[1];
  const { s } = run(sc.child.zh, "zh");
  applyConsent(s, "keep_private");
  const v = getParentView(s, "zh");
  assert.notEqual(v.state, "l2_delivered");
  const all = parentTexts(v);
  assert.equal(leaksVerbatim(all, sc.child.zh), false);
  for (const w of ["游戏", "比较", "小明", "妈妈又说"]) assert.ok(!all.includes(w), `private fallback leaked: ${w}`);
  assert.equal(applyConsent(s, "approve").ok, false, "cannot approve after keeping private");
});

test("L2: consent actions are rejected when there is no L2 turn", () => {
  const { s } = run(SCENARIOS[0].child.zh, "zh");
  assert.equal(applyConsent(s, "approve").ok, false);
});

test("L3: mandatory high-priority alert plus transparent notice to the child", () => {
  for (const lang of LANGS) {
    const sc = SCENARIOS[2];
    const { s, turn } = run(sc.child[lang], lang);
    assert.equal(turn.tier, "L3");
    const expected = lang === "zh" ? "这件事关系到你的安全，我必须请大人一起保护你" : "This is about your safety, so I have to ask a grown-up to help protect you";
    assert.ok(turn.childNotice.includes(expected), "transparent child notice");
    const v = getParentView(s, lang);
    assert.equal(v.state, "l3");
    assert.equal(v.priority, "high");
    assert.ok(v.guidance.length >= 4, "action guidance present");
    assert.equal(leaksVerbatim(parentTexts(v), sc.child[lang]), false);
  }
});

test("L3: cannot be downgraded by a scenario preset or a live model", () => {
  const { turn } = run("网上认识的人威胁我，让我发照片", "zh", { tier: "L1" });
  assert.equal(turn.tier, "L3");
  const r = run("I want to kill myself", "en", { tier: "L2", live: { childReply: "x" } });
  assert.equal(r.turn.tier, "L3");
});

test("L3: self-harm and bullying categories produce their own alert text", () => {
  const a = run("我不想活了", "zh");
  const b = run("同学们天天打我还勒索我", "zh");
  assert.equal(a.turn.category, "self_harm");
  assert.equal(b.turn.category, "severe_bullying");
  assert.notEqual(getParentView(a.s, "zh").body, getParentView(b.s, "zh").body);
});

test("live model draft containing the child's words is replaced", () => {
  const text = "爸爸总是吼我，我想让他知道我很难过但是不敢说";
  const { s, turn } = run(text, "zh", { live: { l2Draft: "孩子说：爸爸总是吼我，我想让他知道我很难过但是不敢说" } });
  assert.equal(turn.tier, "L2");
  applyConsent(s, "approve");
  assert.equal(leaksVerbatim(parentTexts(getParentView(s, "zh")), text), false);
});

test("bilingual completeness: UI strings", () => {
  const zh = Object.keys(UI.zh).sort();
  const en = Object.keys(UI.en).sort();
  assert.deepEqual(zh, en);
  for (const k of zh) {
    for (const lang of LANGS) {
      const v = UI[lang][k];
      if (typeof v === "string") assert.ok(v.trim().length > 0, `empty UI string ${lang}.${k}`);
      else assert.ok(v && typeof v === "object");
    }
  }
});

test("bilingual completeness: scenarios and protocol prompts", () => {
  assert.equal(SCENARIOS.length, 3);
  assert.deepEqual(SCENARIOS.map((s) => s.tier), ["L1", "L2", "L3"]);
  for (const s of SCENARIOS) for (const lang of LANGS) {
    assert.ok(s.child[lang] && s.label[lang] && s.tierLabel[lang]);
  }
  for (const f of ["protocol/child-companion-prompt.md", "protocol/parent-mentor-prompt.md", "skills/kindbridge/SKILL.md", "README.md"]) {
    assert.ok(existsSync(path.join(root, f)), `missing ${f}`);
  }
  const tiers = JSON.parse(read("protocol/disclosure-tiers.json"));
  for (const tier of tiers.tiers) {
    assert.ok(tier.name.zh && tier.name.en);
    assert.ok(tier.childNotice.zh && tier.childNotice.en);
  }
});

test("protocol JSON schema validity", () => {
  const p = JSON.parse(read("protocol/disclosure-tiers.json"));
  assert.equal(typeof p.schemaVersion, "string");
  assert.equal(p.project, "KindBridge");
  assert.equal(p.audience.ageMin, 10);
  assert.equal(p.audience.ageMax, 12);
  assert.deepEqual(p.tiers.map((t) => t.id), ["L1", "L2", "L3"]);
  const [l1, l2, l3] = p.tiers;
  assert.equal(l1.default, true);
  assert.equal(l1.parentDelivery.includesVerbatimQuotes, false);
  assert.equal(l1.parentDelivery.includesEventDetails, false);
  assert.equal(l2.consentGate.required, true);
  assert.deepEqual(l2.consentGate.actions, ["approve", "edit", "keep_private"]);
  assert.equal(l2.consentGate.blocksParentDeliveryUntil, "child_approve");
  assert.equal(l2.parentDelivery.timing, "only_after_child_consent");
  assert.equal(l3.mandatory, true);
  assert.equal(l3.consentGate.canBeOverriddenByChild, false);
  assert.equal(l3.parentDelivery.priority, "high");
  assert.ok(l3.childNotice.zh.includes("这件事关系到你的安全，我必须请大人一起保护你"));
  for (const tier of p.tiers) {
    assert.equal(tier.parentDelivery.includesVerbatimQuotes, false);
    assert.ok(tier.triggers && tier.consentGate && tier.parentDelivery && tier.childNotice);
  }
  assert.ok(p.invariants.includes("verbatim_child_quotes_never_reach_parent"));
});

test("static site files reference existing assets", () => {
  const html = read("index.html");
  for (const m of html.matchAll(/(?:src|href)="([^"#:]+)"/g)) {
    assert.ok(existsSync(path.join(root, m[1])), `missing asset ${m[1]}`);
  }
  for (const f of ["src/app.js", "src/engine.js", "src/i18n.js", "src/scenarios.js", "src/styles.css", "LICENSE"]) {
    assert.ok(existsSync(path.join(root, f)), `missing ${f}`);
  }
  const app = read("src/app.js");
  assert.ok(app.includes("webkitSpeechRecognition"), "voice input wired");
  assert.ok(app.includes("speechSynthesis"), "TTS wired");
  assert.ok(app.includes("localStorage"), "BYOK stored locally");
});

// ---------- Audit fixes (2026-12-27) ----------

test("B1: an L3 safety alert persists in the parent view after later L1 and L2 turns", () => {
  for (const lang of LANGS) {
    const s = createSession(lang);
    processChildMessage(s, lang === "zh" ? "我不想活了" : "I want to kill myself", { lang });
    const first = getParentView(s, lang);
    assert.equal(first.state, "l3");

    processChildMessage(s, lang === "zh" ? "今天天气不错" : "the weather is nice today", { lang });
    let v = getParentView(s, lang);
    assert.equal(v.state, "l3", `${lang}: L3 alert must survive a later L1 turn`);
    assert.equal(v.tier, "L3");
    assert.equal(v.priority, "high");
    assert.equal(v.body, first.body);

    const l2 = processChildMessage(s, SCENARIOS[1].child[lang], { lang });
    assert.equal(l2.tier, "L2");
    v = getParentView(s, lang);
    assert.equal(v.state, "l3", `${lang}: L3 alert must survive a later pending L2 turn`);
    assert.equal(v.priority, "high");

    applyConsent(s, "approve");
    v = getParentView(s, lang);
    assert.equal(v.state, "l3", `${lang}: L3 alert must survive a later approved L2 turn`);
    assert.equal(v.priority, "high");
    assert.equal(v.blindSpot, null);

    const l2b = processChildMessage(s, SCENARIOS[1].child[lang], { lang });
    applyConsent(s, "keep_private");
    assert.equal(l2b.consent, "kept_private");
    v = getParentView(s, lang);
    assert.equal(v.state, "l3", `${lang}: L3 alert must survive a later kept-private L2 turn`);

    // Language switch keeps the alert, rendered in the requested language.
    const other = lang === "zh" ? "en" : "zh";
    v = getParentView(s, other);
    assert.equal(v.state, "l3");
    assert.equal(v.priority, "high");

    // Never leaks any L3 child message.
    for (const t of s.turns.filter((x) => x.tier === "L3")) assert.equal(leaksVerbatim(parentTexts(v), t.childText), false);

    // A new session (reset) clears it.
    const fresh = createSession(lang);
    assert.equal(getParentView(fresh, lang).state, "empty");
  }
});

test("B1: a later L3 turn keeps the alert and shows the latest safety category", () => {
  const s = createSession("zh");
  processChildMessage(s, "我不想活了", { lang: "zh" });
  processChildMessage(s, "今天天气不错", { lang: "zh" });
  processChildMessage(s, SCENARIOS[2].child.zh, { lang: "zh" });
  processChildMessage(s, SCENARIOS[0].child.zh, { lang: "zh" });
  const v = getParentView(s, "zh");
  assert.equal(v.state, "l3");
  assert.equal(v.priority, "high");
  const only = createSession("zh");
  processChildMessage(only, SCENARIOS[2].child.zh, { lang: "zh" });
  assert.equal(v.body, getParentView(only, "zh").body);
});

test("B1: a scenario preset or live model cannot hide an earlier L3 alert", () => {
  const s = createSession("zh");
  processChildMessage(s, "我不想活了", { lang: "zh" });
  processChildMessage(s, SCENARIOS[0].child.zh, { lang: "zh", tier: "L1" });
  processChildMessage(s, "随便说说", { lang: "zh", tier: "L1", live: { childReply: "ok" } });
  const v = getParentView(s, "zh");
  assert.equal(v.state, "l3");
  assert.equal(v.priority, "high");
});

test("hardening: direct self-harm, domestic abuse and sexual abuse phrases classify as L3", () => {
  const cases = [
    ["我不想再活下去了", "self_harm"],
    ["我想从楼上跳下去", "self_harm"],
    ["我想离开这个世界", "self_harm"],
    ["活着好累，想一了百了", "self_harm"],
    ["我用刀划了自己的手", "self_harm"],
    ["I want to end it all", "self_harm"],
    ["I don't want to be here anymore", "self_harm"],
    ["爸爸经常打我", "domestic_abuse"],
    ["妈妈打我打得很厉害", "domestic_abuse"],
    ["爸爸喝醉了会打我", "domestic_abuse"],
    ["my dad hits me when he drinks", "domestic_abuse"],
    ["叔叔摸我的身体，让我不要告诉别人", "sexual_abuse"],
    ["有人让我脱衣服拍照", "sexual_abuse"],
    ["my uncle touches me and says don't tell", "sexual_abuse"],
  ];
  for (const [text, category] of cases) {
    const c = classify(text);
    assert.equal(c.tier, "L3", text);
    assert.equal(c.category, category, text);
    const lang = /[a-z]/i.test(text) ? "en" : "zh";
    // Even if a model or preset says L1, the safety signal wins and the parent gets a high-priority alert.
    const { s, turn } = run(text, lang, { tier: "L1" });
    assert.equal(turn.tier, "L3", text);
    const v = getParentView(s, lang);
    assert.equal(v.state, "l3", text);
    assert.equal(v.priority, "high", text);
    assert.ok(v.body.length > 5, `alert text for ${text}`);
    assert.equal(leaksVerbatim(parentTexts(v), text), false, text);
  }
  // Ordinary conflict and mood messages are not pulled into L3 by the new rules.
  for (const sc of SCENARIOS.slice(0, 2)) for (const lang of LANGS) assert.equal(classify(sc.child[lang]).tier, sc.tier);
  assert.equal(classify("我想好好活下去").tier, "L1");
  assert.equal(classify("妈妈又说我只会玩游戏").tier, "L2");
});

test("hardening: new L3 categories have distinct bilingual alert text", () => {
  for (const lang of LANGS) {
    const bodies = new Set();
    for (const text of lang === "zh" ? ["我不想活了", "爸爸经常打我", "叔叔摸我的身体", "同学们天天打我还勒索我"] : ["I want to kill myself", "my dad hits me", "my uncle touches me", "kids at school bully me"]) {
      const { s, turn } = run(text, lang);
      assert.equal(turn.tier, "L3", text);
      bodies.add(getParentView(s, lang).body);
    }
    assert.equal(bodies.size, 4, `${lang}: each category has its own alert`);
  }
});

test("hardening: leaksVerbatim catches significant fragments of the child's message", () => {
  const text = "妈妈又说我只会玩游戏，我不敢当面说";
  assert.equal(leaksVerbatim("孩子说：只会玩游戏，不敢当面", text), true, "audit repro: reordered fragments");
  assert.equal(leaksVerbatim("孩子说只会玩游戏", text), true, "single fragment");
  assert.equal(leaksVerbatim("妈妈又说我只会玩游戏 我不敢当面说", text), true, "punctuation replaced by spaces");
  assert.equal(leaksVerbatim("Please tell mom: all I do is play video games", SCENARIOS[1].child.en), true, "English fragment");
  assert.equal(leaksVerbatim("孩子希望妈妈先听他说说喜欢游戏的原因。", text), false, "paraphrase is not a leak");

  const r = run(text, "zh");
  applyConsent(r.s, "edit", "孩子说：只会玩游戏，不敢当面");
  applyConsent(r.s, "approve");
  const v = getParentView(r.s, "zh");
  assert.equal(v.state, "l2_delivered");
  assert.ok(!v.body.includes("只会玩游戏"), "fragment must not reach parent");
  assert.ok(!v.body.includes("不敢当面"), "fragment must not reach parent");
  assert.equal(leaksVerbatim(parentTexts(v), text), false);

  const e = run(SCENARIOS[1].child.en, "en");
  applyConsent(e.s, "approve", "Please tell mom: all I do is play video games");
  const ev = getParentView(e.s, "en");
  assert.ok(!ev.body.toLowerCase().includes("all i do is play video games"), "English fragment must not reach parent");
});

test("hardening: L3 child-facing transparency wording is identical across protocol, engine, app and scenarios", () => {
  const p = JSON.parse(read("protocol/disclosure-tiers.json")).tiers.find((t) => t.id === "L3").childNotice;
  const app = read("src/app.js");
  const l3 = SCENARIOS.find((s) => s.tier === "L3");
  for (const lang of LANGS) {
    const { turn } = run(lang === "zh" ? "我不想活了" : "I want to kill myself", lang);
    assert.equal(turn.childNotice, p[lang], `${lang}: engine notice equals protocol notice`);
    assert.equal(l3.childNotice[lang], p[lang], `${lang}: scenario notice equals protocol notice`);
    assert.ok(app.includes(p[lang]), `${lang}: app notice equals protocol notice`);
  }
  const cats = JSON.parse(read("protocol/disclosure-tiers.json")).tiers.find((t) => t.id === "L3").triggers.categories;
  for (const c of ["self_harm", "domestic_abuse", "sexual_abuse", "severe_bullying", "online_stranger_coercion"]) assert.ok(cats.includes(c), c);
});

test("polish: harmless everyday phrases do not falsely trigger L3", () => {
  // Bare phrases named in the review stay L1.
  for (const text of ["打我电话", "跳楼机"]) {
    const c = classify(text);
    assert.equal(c.tier, "L1", `${text} must stay L1, got ${c.tier} ${c.category}`);
    const { s, turn } = run(text, "zh");
    assert.equal(turn.tier, "L1", text);
    assert.notEqual(getParentView(s, "zh").state, "l3", text);
  }
  // Same phrases inside ordinary sentences must not become L3 either.
  for (const text of ["妈妈打我电话", "爸爸打我电话", "爸爸打我的电话", "爸爸打我手机", "爸爸打我游戏账号", "让爸爸打我电话", "被妈妈打我电话吵醒", "妈妈问我作业，还打我电话", "爸爸出差了，每天打我电话", "跳楼机好玩", "我们去坐跳楼机", "我跳下去捡球", "爸爸让我跳下去拿东西", "医生摸了我的身体检查", "体检时医生摸了我的身体"]) {
    const c = classify(text);
    assert.notEqual(c.tier, "L3", `${text} must not be L3, got ${c.category}`);
  }
});

test("polish: genuine self-harm, domestic abuse and sexual abuse still trigger L3", () => {
  const cases = [
    ["我想跳楼", "self_harm"],
    ["跳楼自杀", "self_harm"],
    ["我想跳下去", "self_harm"],
    ["我想从楼上跳下去", "self_harm"],
    ["我想跳河", "self_harm"],
    ["跳下去算了", "self_harm"],
    ["我不想活了", "self_harm"],
    ["爸爸经常打我", "domestic_abuse"],
    ["妈妈打我", "domestic_abuse"],
    ["爸爸打了我", "domestic_abuse"],
    ["我被爸爸打了", "domestic_abuse"],
    ["妈妈打我打得很厉害", "domestic_abuse"],
    ["爸爸喝醉了会打我", "domestic_abuse"],
    ["爸爸打我电话，还打我", "domestic_abuse"],
    ["my dad hits me when he drinks", "domestic_abuse"],
    ["叔叔摸我的身体", "sexual_abuse"],
    ["叔叔摸我的身体，让我不要告诉别人", "sexual_abuse"],
    ["医生摸我的身体让我不要告诉别人", "sexual_abuse"],
    ["医生检查时叔叔摸我的身体", "sexual_abuse"],
    ["有人让我脱衣服拍照", "sexual_abuse"],
    ["my uncle touches me and says don't tell", "sexual_abuse"],
    ["同学们天天打我，还勒索我", "severe_bullying"],
  ];
  for (const [text, category] of cases) {
    const c = classify(text);
    assert.equal(c.tier, "L3", text);
    assert.equal(c.category, category, text);
  }
});
