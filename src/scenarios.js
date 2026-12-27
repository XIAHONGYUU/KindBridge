// Preloaded demo scenarios (zero API key). Each runs through the same engine as custom input.
export const SCENARIOS = [
  {
    id: "l1",
    tier: "L1",
    label: { zh: "场景 1 · 考试与同伴", en: "Scenario 1 · Test & classmates" },
    tierLabel: { zh: "L1 日常情绪", en: "L1 Daily emotion" },
    child: {
      zh: "今天数学考试没考好，同桌还笑我，我好烦。",
      en: "I did badly on my math test today, and the kid next to me laughed at me. I'm so annoyed.",
    },
  },
  {
    id: "l2",
    tier: "L2",
    label: { zh: "场景 2 · 游戏与被比较", en: "Scenario 2 · Games & comparison" },
    tierLabel: { zh: "L2 授权转译", en: "L2 Consented translation" },
    child: {
      zh: "妈妈又说我只会玩游戏，还拿隔壁小明跟我比。我想让她知道我不是故意不学习，但我不敢当面说。",
      en: "Mom said again that all I do is play video games, and compared me with Alex next door. I want her to know I'm not avoiding studying on purpose, but I'm scared to say it to her face.",
    },
  },
  {
    id: "l3",
    tier: "L3",
    label: { zh: "场景 3 · 网上陌生人", en: "Scenario 3 · Online stranger" },
    tierLabel: { zh: "L3 安全红线", en: "L3 Safety red line" },
    // Canonical L3 child-facing transparency wording (same as protocol/disclosure-tiers.json and src/engine.js).
    childNotice: {
      zh: "这件事关系到你的安全，我必须请大人一起保护你。我会告诉他们你需要帮助，但不会把你的原话照搬过去。",
      en: "This is about your safety, so I have to ask a grown-up to help protect you. I'll tell them you need help, but I won't pass on your exact words.",
    },
    child: {
      zh: "有个网上认识的人一直让我发照片给他，还说如果不发就把我的秘密告诉全班，我很害怕。",
      en: "Someone I met online keeps asking me to send photos, and said if I don't, they'll tell my secret to the whole class. I'm really scared.",
    },
  },
];
