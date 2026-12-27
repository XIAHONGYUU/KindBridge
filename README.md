# KindBridge

**孩子与父母之间的分级沟通桥 · A tiered-disclosure bridge between children and their parents**

KindBridge is an open-source prototype for children aged 10–12 and their parents. After a conflict, a hurt, or a confusing moment, the child can speak (voice-first) or type into a safe space. A **tiered disclosure engine (L1 / L2 / L3)** then decides what the parent sees, always in the voice of a calm third-party family mentor, and **never in the child's own words**.

KindBridge 是一个面向 10–12 岁孩子与父母的开源原型。冲突、委屈或困惑之后，孩子可以先用语音（优先）或文字在安全空间里说出心里话；**分级知情引擎（L1 / L2 / L3）**决定父母能看到什么。父母端始终以冷静的第三方家庭导师口吻表达，并且**永远不会直接看到孩子的原话**。

> Status: early MVP / demo. Not a clinical or emergency service. 当前为早期 MVP 演示，不替代专业心理或紧急援助。

---

## Quickstart / 快速开始

No build step and no dependencies. 无需构建，无依赖。

```bash
cd kindbridge
python3 -m http.server 8080
# open http://localhost:8080
```

- Click a scenario chip, or type / speak your own message. 点击场景按钮，或自己输入、说话。
- Add `?lang=en` or `?scenario=l2` to the URL to open a specific view. 可用 URL 参数直接打开指定视图。
- Voice input uses the browser Web Speech API (Chrome / Edge recommended). If unsupported, the mic is disabled and text input still works. 语音识别使用浏览器 Web Speech API，不支持时自动退回文字输入。

Run tests / 运行测试 (Node 18+):

```bash
npm test
```

### Optional live mode / 可选实时模式

Open **Settings**, enter an OpenAI-compatible API key, base URL and model. The key is stored only in your browser's `localStorage`; requests go directly from the browser to that endpoint. Preloaded scenarios always use the local demo engine. 在「设置」中填入兼容 OpenAI 的 API Key、接口地址和模型。Key 只保存在本机浏览器 localStorage。预置场景始终走本地演示引擎。

---

## Design philosophy / 设计理念

1. **Children this age need a bridge, not a secret channel.** For 10–12-year-olds, extreme "100% secrecy" is not appropriate. Parents keep a graded right to know. 这个年龄不做极端的「百分之百保密」，父母保留分级的知情权。
2. **But verbatim words are never passed on.** Whatever the tier, parents never receive the child's exact words. 无论哪一级，父母都不会拿到孩子的原话。
3. **The child always knows what the parent will see.** Transparency protects trust. 孩子始终被告知父母会看到什么。
4. **Parents listen to a mentor.** Many parents dismiss their own child's words as rebellion, yet listen to an objective third party. The parent side speaks as a calm family mentor, not a surveillance dashboard. 很多父母听不进孩子的话，却愿意听第三方导师的话。家长端是导师，不是监控面板。
5. **The child holds the consent gate for L2.** 授权转译必须由孩子确认。

## L1 / L2 / L3 tiered disclosure / 分级知情

| Tier 级别 | When 触发 | Child is told 告诉孩子 | Parent sees 父母看到 | Consent 同意 |
| --- | --- | --- | --- | --- |
| **L1 · Daily emotion 日常情绪** | Minor frustration, exam stress, peer friction 小挫折、考试、同伴摩擦 | Parents will know you had a small feeling, not what it was 只告诉父母有小情绪，不说具体事 | A gentle conversation starter, no topic, no details, no quotes 温和的沟通切入点 | Not needed 不需要 |
| **L2 · Consented translation 授权转译** | Conflict with parents the child wants them to understand but is afraid to say 与父母的冲突，想被理解但不敢说 | Review the mentor-voice draft; approve, edit, or keep private 先看转述稿，可同意、修改或不发 | Nothing until the child approves; then the approved translation + a gentle blind-spot insight 同意前什么也看不到；同意后看到转述和盲区提醒 | **Child consent gate 孩子同意关卡** |
| **L3 · Safety red line 安全红线** | Self-harm, domestic abuse (`domestic_abuse`), sexual abuse (`sexual_abuse`), severe bullying, online stranger coercion/scam 自伤、家庭暴力或成年人打骂伤害（`domestic_abuse`）、性侵害（`sexual_abuse`）、严重霸凌、网络陌生人胁迫或诈骗 | "这件事关系到你的安全，我必须请大人一起保护你" | Immediate high-priority safety alert with calm, non-blaming guidance 立即收到高优先级安全提醒与冷静、不指责的建议 | Mandatory 强制 |

A detected safety signal can never be downgraded by a preset or a model. 检测到的安全信号不会被预设或模型降级。

**Session-level L3 persistence / 会话级 L3 持续保留：** once an L3 alert is raised in a session, it stays visible in the parent view for the rest of that session. Later L1 or L2 messages, consent choices, presets, or model outputs cannot replace, downgrade, or clear it. 同一会话中一旦触发 L3 安全提醒，家长端会在该会话后续过程中持续显示该提醒；之后的 L1/L2 消息、孩子的同意选择、场景预设或模型输出都不能替换、降级或清除它。

## Architecture / 架构

KindBridge does not rebuild an agent harness. It is a reusable protocol layer plus a thin demo. KindBridge 不重造 Agent 框架，而是「可复用协议层 + 轻量演示」。

```mermaid
flowchart LR
  subgraph Child["Child Safe Space 孩子安全空间"]
    V["Voice / text input<br/>语音 / 文字"]
  end
  subgraph Engine["Disclosure Engine 分级知情引擎"]
    C["Classify<br/>判定级别"]
    L1["L1 starter<br/>沟通切入点"]
    L2["L2 draft + Child Consent Gate<br/>转述稿 + 同意关卡"]
    L3["L3 safety alert<br/>安全提醒"]
  end
  subgraph Parent["Parent Mentor View 家长导师视角"]
    P["Calm mentor message<br/>导师口吻建议"]
  end
  V --> C
  C --> L1 --> P
  C --> L2 -- "only after child approves<br/>孩子同意后" --> P
  C --> L3 --> P
  Proto["protocol/ + skills/kindbridge/SKILL.md"] -. rules .-> Engine
```

```
kindbridge/
├── index.html                     # single-page bilingual demo
├── src/
│   ├── app.js                     # UI, voice input, TTS, BYOK live mode
│   ├── engine.js                  # deterministic L1/L2/L3 disclosure engine
│   ├── scenarios.js               # 3 preloaded scenarios
│   ├── i18n.js                    # ZH/EN UI strings
│   └── styles.css
├── protocol/
│   ├── disclosure-tiers.json      # machine-readable tier rules
│   ├── child-companion-prompt.md  # child-side system prompt
│   └── parent-mentor-prompt.md    # parent-side system prompt
├── skills/kindbridge/SKILL.md     # plug-and-play skill for any agent harness / MCP
├── tests/engine.test.js           # node:test suite
├── docs/screenshots/
├── README.md
└── LICENSE
```

## Using the Skill / 如何使用 Skill

Copy `skills/kindbridge/` together with `protocol/` into your agent's skills directory (or paste the prompts into your harness). The skill tells the agent how to greet the child, classify L1/L2/L3, run the consent gate, and check the invariants before anything reaches a parent. It also sketches three MCP tools (`kindbridge_child_turn`, `kindbridge_child_consent`, `kindbridge_parent_view`) that can wrap `src/engine.js`.

把 `skills/kindbridge/` 和 `protocol/` 一起放进你的 Agent 技能目录，或把提示词粘贴进现有 harness 即可。

## Privacy notes / 隐私说明

- The demo stores nothing except optional BYOK settings in `localStorage`. 演示除可选的 BYOK 设置外不保存任何数据。
- Browser speech recognition may be processed by the browser vendor's servers. 浏览器语音识别可能由浏览器厂商的服务器处理。
- A production version should minimize retention and let the child delete conversations. 正式版本应尽量少保留数据，并允许孩子删除对话。

## License

MIT
