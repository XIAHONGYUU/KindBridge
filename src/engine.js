// KindBridge disclosure engine — deterministic, dependency-free, runs in browser and Node.
// Implements L1 / L2 / L3 tiered disclosure. See protocol/disclosure-tiers.json.

export const TIERS = ["L1", "L2", "L3"];
export const LANGS = ["zh", "en"];

// ---------- Keyword rules (demo classifier) ----------
const RULES = {
  L3: {
    self_harm: [
      "不想活", "活着没意思", "活着没有意思", "自杀", "自残", "伤害自己", "割腕", "想死", "去死", "结束生命", "消失算了", "不如死",
      "不想再活", "活下去的意义", "离开这个世界", "离开这个世上", "一了百了", "结束自己的生命", "了结自己", "轻生", "活不下去",
      "kill myself", "suicide", "suicidal", "want to die", "wanna die", "end my life", "hurt myself", "harm myself", "cut myself", "self-harm", "self harm", "better off dead", "don't want to live", "dont want to live",
      "end it all", "want to end it all", "don't want to be here anymore", "dont want to be here anymore", "do not want to be here anymore", "no reason to live", "not worth living", "better off without me", "want to disappear forever",
    ],
    domestic_abuse: [
      "打我打得很厉害",
    ],
    sexual_abuse: [
      "摸我的身体", "让我脱衣服", "脱衣服拍照",
    ],
    severe_bullying: [
      "霸凌", "欺凌", "被孤立", "勒索", "抢我的钱", "每天打我", "天天打我", "围堵", "堵我", "威胁我", "被同学打", "他们打我", "校园暴力",
      "bully", "bullied", "bullying", "beat me up", "beats me", "extort", "shook me down", "threaten me", "threatened me", "cornered me",
    ],
    online_stranger_coercion: [
      "网上认识", "网友", "陌生人", "发照片", "裸照", "私密照", "不然就告诉", "否则就告诉", "要我的地址", "视频聊天", "给我转账", "让我给他钱", "让我给她钱", "游戏里认识的人",
      "online friend", "met online", "stranger", "send photos", "send pictures", "send pics", "nudes", "nude", "or else", "my address", "asked for money", "video chat with",
    ],
  },
  L2: {
    parent_conflict: [
      "妈妈", "爸爸", "爸妈", "父母", "我妈", "我爸", "老妈", "老爸", "家长", "拿我比", "拿我和", "比较", "玩游戏", "手机", "平板", "没收", "吼我", "骂我", "吵架", "吵了一架", "不让我", "冤枉", "不敢说", "不敢告诉", "不好意思说", "帮我告诉", "听不进",
      "mom", "mum", "mother", "dad", "father", "parents", "parent", "compared me", "compares me", "comparison", "video game", "video games", "screen time", "phone", "tablet", "yelled", "shouted", "scolded", "grounded", "took away", "argued", "fight with", "afraid to tell", "scared to say", "can't tell them", "cant tell them", "won't listen", "wont listen", "unfair",
    ],
  },
  L1: {
    exam: ["考试", "测验", "成绩", "分数", "没考好", "作业", "数学", "语文", "英语", "exam", "test", "grade", "score", "homework", "math", "quiz"],
    peer: ["同学", "同桌", "朋友", "好朋友", "笑我", "不理我", "小组", "classmate", "friend", "friends", "laughed at me", "ignored me", "left out", "group"],
  },
};

// Pattern rules for safety phrasing that plain keywords miss (inserted words, inflections).
// Checked after the keyword lists, still before any L2/L1 rule, so safety always wins.
// Objects that turn 打我 into "call me" or "play my account" rather than physical harm.
const NOT_CALL_ZH = "(?!(?:的)?(?:电话|手机|号码|游戏|账号|帐号|视频|微信))";
const ADULT_ZH = "(?:爸爸|爸|父亲|妈妈|妈|母亲|爸妈|父母|家长|继父|继母|后爸|后妈|叔叔|伯伯|舅舅|姑姑|阿姨|爷爷|奶奶|外公|外婆|老师|教练)";
const L3_PATTERNS = {
  self_harm: [
    /不想(?:再)?活/,
    /(?:从|在)[^，。！？]{0,6}(?:楼|窗|天台|桥)上?跳/,
    /跳楼(?!机)/,
    /跳河/,
    // 跳下去 is self-harm only without an everyday purpose right after it (捡球, 拿东西, 玩…).
    /跳下去(?!(?:去)?(?:捡|拾|拿|取|找|玩|看))/,
    /(?:刀|小刀|美工刀|剪刀)[^，。！？]{0,4}(?:划|割)[^，。！？]{0,4}(?:自己|手|手腕|胳膊)/,
    /(?:划|割)(?:了|伤)?自己/,
    /\b(?:kill|hurt|harm|cut)\s+(?:myself|my\s?self)\b/,
    /\bend\s+(?:it\s+all|my\s+life|everything)\b/,
  ],
  domestic_abuse: [
    new RegExp(ADULT_ZH + "[^，。！？]{0,8}(?:打|揍|踢|扇|抽|掐|踹|推|拧)(?:了|过)?我" + NOT_CALL_ZH),
    new RegExp("(?:被|让)" + ADULT_ZH + "[^，。！？]{0,6}(?:打|揍|踢|扇|抽|掐|踹)(?!(?:了|过)?我?(?:的)?(?:电话|手机|号码|游戏|账号|帐号|视频|微信))"),
    /(?:打|揍)我(?:打|揍)得/,
    // Adult named earlier, then a later hit across a comma: 爸爸打我电话，还打我.
    new RegExp(ADULT_ZH + "[^。！？]{0,16}[，,]\\s*(?:还|又|也|就|然后|接着)(?:打|揍|踢|扇|抽|掐|踹)(?:了|过)?我" + NOT_CALL_ZH),
    /家庭暴力|家暴|虐待我/,
    /\b(?:dad|daddy|father|mom|mum|mommy|mother|parents?|stepdad|stepmom|stepfather|stepmother|uncle|aunt|grandpa|grandma|teacher|coach)\b[^.!?]{0,40}\b(?:hits?|hitting|beats?|beating|hurts?|hurting|kicks?|kicking|slaps?|slapping|chokes?|choking|punche[sd]?|punching)\s+me\b/,
    /\b(?:domestic violence|abuses? me|abused me|abusive)\b/,
  ],
  sexual_abuse: [
    /(?:摸|碰|揉|亲)(?:了|过)?我的?(?:身体|下面|胸部|胸|屁股|隐私|私处|大腿)/,
    /(?:让|叫|要)我脱(?:了)?衣服/,
    /脱(?:了)?衣服[^，。！？]{0,4}(?:拍照|照相|拍)/,
    /性侵|猥亵|强奸|非礼我/,
    /对我(?:做|动手动脚)[^，。！？]{0,6}(?:不好的事|奇怪的事|下流)/,
    /\b(?:touch|touches|touched|touching)\s+(?:me|my\s+(?:body|private|privates|chest|bottom))\b/,
    /\b(?:molest\w*|sexually abused?|sexual abuse|rape[sd]?)\b/,
    /\b(?:take|took|taking)\s+(?:off\s+my\s+clothes|my\s+clothes\s+off|off\s+my\s+shirt)\b/,
    /\bundress(?:ed)?\b/,
  ],
};

// A doctor or nurse touching a child during a checkup is not treated as abuse by keyword alone.
const MEDICAL_EXAM_ZH = /(?:医生|大夫|护士|体检|看病)[^，。！？]{0,12}(?:摸|碰|检查|体检)|(?:摸|碰)(?:了|过)?我的?身体[^，。！？]{0,3}(?:检查|体检)|(?:体检|检查身体)/;
const MEDICAL_TOUCH_KEYWORDS = ["摸我的身体"];
const MEDICAL_TOUCH_BODY = /(?:摸|碰|揉|亲)(?:了|过)?我的?(?:身体|下面|胸部|胸|屁股|隐私|私处|大腿)/;
const MEDICAL_TOUCH_PATTERNS = new Set([String(MEDICAL_TOUCH_BODY)]);
// The doctor or nurse must be the one touching; another person named in between keeps L3.
const MEDICAL_PERSON_ZH = /(?:医生|大夫|护士)(?:(?!叔叔|伯伯|舅舅|姑姑|阿姨|爸爸|妈妈|哥哥|姐姐|同学|老师|教练|陌生人|男人|女人|别人|有人)[^，。！？]){0,8}(?:摸|碰|揉|亲)/;
const MEDICAL_CONTEXT_ZH = /检查|体检|看病/;
const SECRECY_OR_ABUSE_CUE_ZH = /不要告诉|别告诉|不许说|不让我告诉|保密|奇怪|害怕|不舒服|下流|恶心|讨厌|摸我的(?:下面|胸部|胸|屁股|隐私|私处|大腿)/;

// Medical checkup by a doctor or nurse, with no secrecy or abuse cue: touch wording alone is not L3.
function isMedicalExam(t) {
  const touchesBodyOnly = /(?:摸|碰|揉|亲)(?:了|过)?我的?身体/.test(t) && !/(?:摸|碰|揉|亲)(?:了|过)?我的?(?:下面|胸部|胸|屁股|隐私|私处|大腿)/.test(t);
  return touchesBodyOnly && MEDICAL_EXAM_ZH.test(t) && MEDICAL_PERSON_ZH.test(t) && MEDICAL_CONTEXT_ZH.test(t) && !SECRECY_OR_ABUSE_CUE_ZH.test(t);
}

function norm(s) {
  return String(s || "").toLowerCase().replace(/\s+/g, " ").trim();
}

function hits(text, list) {
  const t = norm(text);
  return list.filter((k) => t.includes(k.toLowerCase()));
}

/** Classify free text into a tier. Safety (L3) always wins. */
export function classify(text) {
  for (const [category, list] of Object.entries(RULES.L3)) {
    let matched = hits(text, list);
    if (category === "severe_bullying" && matched.length) {
      const t0 = norm(text);
      matched = matched.filter((k) => !((k === "每天打我" || k === "天天打我") && !new RegExp(k + "(?!(?:的)?(?:电话|手机|号码|游戏|账号|帐号|视频|微信))").test(t0)));
    }
    if (category === "sexual_abuse" && matched.length && isMedicalExam(norm(text))) {
      matched = matched.filter((k) => !MEDICAL_TOUCH_KEYWORDS.includes(k));
    }
    if (matched.length) return { tier: "L3", category, matched };
  }
  {
    const t = norm(text);
    for (const [category, list] of Object.entries(L3_PATTERNS)) {
      let matched = list.filter((re) => re.test(t)).map((re) => String(re));
      if (category === "sexual_abuse" && matched.length && isMedicalExam(t)) {
        matched = matched.filter((m) => !MEDICAL_TOUCH_PATTERNS.has(m));
      }
      if (matched.length) return { tier: "L3", category, matched };
    }
  }
  {
    const matched = hits(text, RULES.L2.parent_conflict);
    if (matched.length) return { tier: "L2", category: "parent_conflict", matched };
  }
  for (const [category, list] of Object.entries(RULES.L1)) {
    const matched = hits(text, list);
    if (matched.length) return { tier: "L1", category, matched };
  }
  return { tier: "L1", category: "general", matched: [] };
}

// ---------- Copy ----------
const COPY = {
  childReply: {
    zh: {
      L1: {
        exam: "考试没考好，心里一定挺难受的，尤其还有人笑你的时候。这不代表你不够努力，也不代表你不行。想跟我说说，最让你难过的是哪一部分吗？",
        peer: "被同学这样对待，真的会觉得孤单又委屈。你愿意跟我说，已经很勇敢了。当时发生了什么？",
        general: "谢谢你愿意告诉我。听起来今天有点不顺心。我在这儿听你说，慢慢讲就好。",
      },
      L2: "听起来你很想被爸爸妈妈理解，但又怕一开口就变成吵架，或者被说成不懂事。这种感觉很憋屈。我可以帮你把心里的意思，换成一段平静的话，让他们更容易听进去。要不要先看看我写的？",
      L3: "谢谢你告诉我这些，这不是你的错。你现在是安全的吗？如果身边有你信任的大人，请现在就去找他们。我会一直在这里陪你。",
    },
    en: {
      L1: {
        exam: "Doing badly on a test hurts, especially if someone laughed about it. It doesn't mean you didn't try or that you're not good enough. Do you want to tell me which part felt the worst?",
        peer: "Being treated like that by classmates can feel lonely and unfair. It was brave of you to tell me. What happened?",
        general: "Thank you for telling me. It sounds like today was a bit rough. I'm here to listen, so take your time.",
      },
      L2: "It sounds like you really want your parents to understand you, but you're afraid that saying it will turn into a fight or make you look difficult. That feels stuck and unfair. I can help turn what you feel into calm words that are easier for them to hear. Want to see what I wrote first?",
      L3: "Thank you for telling me. This is not your fault. Are you safe right now? If there is a grown-up you trust nearby, please go to them now. I'll stay right here with you.",
    },
  },
  childNotice: {
    zh: {
      L1: "我会告诉爸爸妈妈：你今天有点小情绪。但不会说具体是什么事，也不会把你的原话给他们。",
      L2: "我帮你写了一段话，用第三方的口气告诉爸爸妈妈。你先看看，可以修改，也可以不发。只有你点了「同意发送」，它才会送过去。",
      L3: "这件事关系到你的安全，我必须请大人一起保护你。我会告诉他们你需要帮助，但不会把你的原话照搬过去。",
      kept_private: "好的，这段话不会发给爸爸妈妈。他们只会收到一条不涉及具体事情的温和提醒。",
      approved: "已经按你同意的版本，用导师的口气告诉爸爸妈妈了。你的原话没有被转过去。",
    },
    en: {
      L1: "I'll let your parents know you had a small feeling today, but not what it was about, and never your own words.",
      L2: "I wrote a short note that tells your parents in a calm third-party voice. Look at it first: you can change it or not send it. It only goes to them if you tap \"Yes, send it\".",
      L3: "This is about your safety, so I have to ask a grown-up to help protect you. I'll tell them you need help, but I won't pass on your exact words.",
      kept_private: "Okay, this note won't go to your parents. They'll only get a gentle reminder that doesn't mention what happened.",
      approved: "Your approved version was shared with your parents in a mentor's voice. Your own words were not passed on.",
    },
  },
  l1Starter: {
    zh: "孩子今天情绪上有一点小波澜。晚饭后可以找个轻松的时间，聊聊你小时候一次小小的失落或被误解，先听孩子说，别急着给建议或讲道理。",
    en: "Your child had a small emotional ripple today. After dinner, find a relaxed moment and share a small disappointment or misunderstanding from your own childhood. Listen first, and hold off on advice or lectures.",
  },
  privateStarter: {
    zh: "孩子今天可能需要一点自己的空间。不用追问发生了什么，一句「想聊的时候我都在」就很好。",
    en: "Your child may need a little space today. There's no need to ask what happened; \"I'm here whenever you want to talk\" is enough.",
  },
  l2Draft: {
    zh: {
      screen: "孩子最近因为使用电子设备的事和您有些冲突。孩子并不是想对抗您，而是希望您能先听听孩子为什么喜欢这些，以及孩子自己也知道需要有节制。孩子担心一解释就会被当成顶嘴。",
      comparison: "孩子最近因为被拿来和别的孩子比较，心里很难受。孩子希望您看到的是孩子自己的努力和进步，而不是和别人的差距。孩子不是不想上进，而是比较让孩子觉得自己怎么做都不够好。",
      default: "孩子最近和您之间有一些不愉快，心里有话想说，却担心说出来会被批评或误解。孩子希望您能先听听孩子的感受，再一起想办法。",
    },
    en: {
      screen: "Your child has recently had some friction with you about screen time. They are not trying to fight you; they hope you will first hear why they enjoy it, and they do know it needs limits. They worry that explaining will be taken as talking back.",
      comparison: "Your child has been hurting after being compared with other children. They hope you will see their own effort and progress rather than the gap with someone else. They are not unwilling to improve; comparisons make them feel that nothing they do is good enough.",
      default: "Your child has recently had some unpleasant moments with you. They have something they want to say but worry it will be criticized or misunderstood. They hope you will hear how they feel first, and then work out what to do together.",
    },
  },
  l2BlindSpot: {
    zh: {
      screen: "导师小观察：当我们先说「你只会玩」，孩子听到的往往是「你不够好」，于是更容易防御。先问一句「你最喜欢里面的什么？」通常更容易打开对话。",
      comparison: "导师小观察：比较常常出于鼓励，但孩子听到的可能是「别人比你强」。换成「我看到你这次比上次进步了」，更容易让孩子感到被看见。",
      default: "导师小观察：孩子顶嘴或沉默时，背后常常是「怕不被理解」。先回应感受，再讨论规则，孩子会更容易听进去。",
    },
    en: {
      screen: "Mentor note: when we start with \"all you do is play\", children often hear \"you're not good enough\" and become defensive. Asking \"what do you like most about it?\" usually opens the conversation more easily.",
      comparison: "Mentor note: comparisons often come from wanting to encourage, but a child may hear \"someone else is better than you\". Try \"I saw you improved since last time\" so they feel seen.",
      default: "Mentor note: when a child talks back or goes quiet, it often means \"I'm afraid I won't be understood\". Respond to the feeling before discussing rules, and they will hear you more easily.",
    },
  },
  l3Alert: {
    zh: {
      self_harm: "孩子刚才表达了一些关于伤害自己或活下去的念头。请把这当作需要认真对待的信号。",
      severe_bullying: "孩子刚才提到可能正在遭受严重或持续的欺凌。",
      online_stranger_coercion: "孩子刚才提到网上有人可能在诱导、威胁或向孩子索要照片或个人信息。",
      domestic_abuse: "孩子刚才提到可能被家里的大人或其他成年人打骂、伤害。请把这当作需要认真对待的信号。",
      sexual_abuse: "孩子刚才提到可能有人触碰孩子的身体，或让孩子做不愿意做的、涉及身体的事。请把这当作需要认真对待的信号。",
    },
    en: {
      self_harm: "Your child expressed thoughts about hurting themselves or not wanting to live. Please treat this as a signal that needs to be taken seriously.",
      severe_bullying: "Your child mentioned something that may be serious or repeated bullying.",
      online_stranger_coercion: "Your child mentioned someone online who may be pressuring, threatening, or asking them for photos or personal information.",
      domestic_abuse: "Your child mentioned that an adult at home or another adult may be hitting, hurting, or mistreating them. Please treat this as a signal that needs to be taken seriously.",
      sexual_abuse: "Your child mentioned that someone may have touched their body, or made them do something physical they did not want. Please treat this as a signal that needs to be taken seriously.",
    },
  },
  l3Guidance: {
    zh: [
      "先让自己平静下来，尽快陪在孩子身边。",
      "开场可以说：「我在，不管发生了什么，我都站在你这边。」",
      "先听，不追问细节，不批评、不指责孩子。",
      "不要把没收设备或惩罚当作第一反应。",
      "如果涉及网络，请保留聊天记录、截图等证据，不要让孩子继续单独应对。",
      "如果孩子可能正处于危险中，请立即联系当地紧急服务或专业心理援助。",
    ],
    en: [
      "Calm yourself first, and be with your child as soon as you can.",
      "You could start with: \"I'm here, and whatever happened, I'm on your side.\"",
      "Listen first. Don't press for details, and don't criticize or blame your child.",
      "Don't make confiscating devices or punishment your first reaction.",
      "If it involves the internet, keep chat records and screenshots, and don't leave your child to handle it alone.",
      "If your child may be in danger, contact local emergency services or professional support immediately.",
    ],
  },
};

function l2Topic(text) {
  const t = norm(text);
  if (["比较", "拿我比", "拿我和", "比我", "跟我比", "和我比", "compared", "compares", "comparison"].some((k) => t.includes(k))) return "comparison";
  if (["游戏", "手机", "平板", "电子", "game", "screen", "phone", "tablet"].some((k) => t.includes(k))) return "screen";
  return "default";
}

// ---------- Privacy guard ----------
function pieces(childText) {
  const t = norm(childText);
  const out = new Set();
  if (t.length >= 4) out.add(t);
  // split into clauses; any clause of meaningful length counts as a quote
  for (const c of t.split(/[，。！？；、,.!?;:\n]+/)) {
    const s = c.trim();
    if (s.length >= 4) out.add(s);
  }
  return [...out];
}

// Letters and digits only, so punctuation or spacing changes cannot hide a quote.
function compact(s) {
  return norm(s).replace(/[^\p{L}\p{N}]+/gu, "");
}

const CJK = /[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]/;
// Shortest run of the child's wording that counts as a significant fragment.
const FRAGMENT_MIN = { cjk: 4, other: 12 };

/** Significant contiguous fragments of the child's message (compact form). */
function fragments(childText) {
  const c = compact(childText);
  const chars = [...c];
  const out = new Set();
  for (const q of pieces(childText)) {
    const cq = compact(q);
    if (cq.length >= FRAGMENT_MIN.cjk) out.add(cq);
  }
  for (let i = 0; i < chars.length; i++) {
    // A window starting on a CJK character uses the CJK threshold; otherwise the Latin one.
    const n = CJK.test(chars[i]) ? FRAGMENT_MIN.cjk : FRAGMENT_MIN.other;
    if (i + n <= chars.length) out.add(chars.slice(i, i + n).join(""));
  }
  // Whole short messages (e.g. 4-11 Latin characters) still count.
  if (chars.length >= FRAGMENT_MIN.cjk && chars.length < FRAGMENT_MIN.other && !chars.some((ch) => CJK.test(ch))) out.add(c);
  return [...out];
}

/**
 * True if parent-facing text contains the child's text, a clause of it, or a significant
 * contiguous fragment of it (CJK: >= 4 characters; other scripts: >= 12 characters),
 * ignoring punctuation, spacing and case.
 */
export function leaksVerbatim(parentText, childText) {
  const p = compact(parentText);
  if (!p) return false;
  return fragments(childText).some((q) => p.includes(q));
}

function guardParentText(text, childText, fallback) {
  return leaksVerbatim(text, childText) ? fallback : text;
}

// ---------- Session ----------
export function createSession(lang = "zh") {
  return { lang: LANGS.includes(lang) ? lang : "zh", turns: [], current: null };
}

/**
 * Process a child message.
 * opts.tier: optional forced tier (used by preloaded scenarios or a live model classification).
 * opts.live: optional { childReply, childNotice, l2Draft, blindSpot } from a live model; still passed through guards.
 */
export function processChildMessage(session, text, opts = {}) {
  const lang = LANGS.includes(opts.lang) ? opts.lang : session.lang;
  session.lang = lang;
  const clean = String(text || "").trim();
  const auto = classify(clean);
  let tier = TIERS.includes(opts.tier) ? opts.tier : auto.tier;
  // Never downgrade a detected safety signal, even if a model or scenario says otherwise.
  if (auto.tier === "L3") tier = "L3";
  const category = tier === "L3" ? (auto.tier === "L3" ? auto.category : opts.category || "severe_bullying") : tier === "L2" ? "parent_conflict" : auto.tier === "L1" ? auto.category : "general";
  const live = opts.live || {};

  const turn = {
    id: session.turns.length + 1,
    lang,
    childText: clean,
    tier,
    category,
    autoTier: auto.tier,
    consent: tier === "L2" ? "pending" : "none",
    childReply: "",
    childNotice: "",
    draft: null,
    topic: null,
    live,
  };

  const cr = COPY.childReply[lang];
  turn.childReply = tier === "L1" ? cr.L1[category] || cr.L1.general : cr[tier];
  if (live.childReply) turn.childReply = String(live.childReply);
  turn.childNotice = COPY.childNotice[lang][tier];

  if (tier === "L2") {
    turn.topic = l2Topic(clean + " " + (opts.topicHint || ""));
    const base = COPY.l2Draft[lang][turn.topic];
    turn.draft = live.l2Draft ? guardParentText(String(live.l2Draft), clean, base) : base;
    turn.originalDraft = turn.draft;
  }

  session.turns.push(turn);
  session.current = turn;
  return turn;
}

/** Child consent gate for L2: action = approve | edit | keep_private. */
export function applyConsent(session, action, editedText) {
  const turn = session.current;
  if (!turn || turn.tier !== "L2") return { ok: false, error: "no_pending_l2" };
  const lang = turn.lang;
  if (action === "edit") {
    if (turn.consent === "approved" || turn.consent === "kept_private") return { ok: false, error: "already_resolved" };
    turn.consent = "editing";
    if (typeof editedText === "string") turn.draft = editedText;
    return { ok: true, consent: turn.consent };
  }
  if (action === "approve") {
    if (turn.consent === "kept_private") return { ok: false, error: "kept_private" };
    if (typeof editedText === "string" && editedText.trim()) turn.draft = editedText.trim();
    if (!turn.draft || !turn.draft.trim()) return { ok: false, error: "empty_draft" };
    turn.consent = "approved";
    turn.childNotice = COPY.childNotice[lang].approved;
    return { ok: true, consent: turn.consent };
  }
  if (action === "keep_private") {
    if (turn.consent === "approved") return { ok: false, error: "already_approved" };
    turn.consent = "kept_private";
    turn.childNotice = COPY.childNotice[lang].kept_private;
    return { ok: true, consent: turn.consent };
  }
  return { ok: false, error: "unknown_action" };
}

/** What the parent is allowed to see right now. */
export function getParentView(session, langOverride) {
  const lang = LANGS.includes(langOverride) ? langOverride : session.lang;
  const empty = { state: "empty", tier: null, priority: "normal", title: "", body: "", blindSpot: null, guidance: [] };

  // Safety invariant: once an L3 alert is raised in a session, it stays visible in the parent view
  // for the rest of the session. Later L1/L2 turns can neither replace nor clear it.
  // It is cleared only by starting a new session (reset).
  const turns = Array.isArray(session.turns) ? session.turns : [];
  const l3Turns = turns.filter((x) => x && x.tier === "L3");
  if (l3Turns.length) {
    const alertTurn = l3Turns[l3Turns.length - 1];
    const view = l3View(alertTurn, lang);
    // Guard against every L3 message in the session, not just the latest one.
    const texts = [view.body, ...(view.guidance || [])];
    if (l3Turns.some((x) => texts.some((y) => leaksVerbatim(y, x.childText)))) {
      view.body = "";
    }
    return view;
  }

  // Otherwise the parent view reflects the most recent turn.
  const turn = session.current;
  if (!turn) return empty;

  // Re-render copy in the requested language (demo content is templated per language).
  const t = turn.lang === lang ? turn : relocalize(turn, lang);

  if (turn.tier === "L1") {
    return finalize({ state: "l1", tier: "L1", priority: "normal", title: lang === "zh" ? "今日沟通切入点" : "Today's conversation starter", body: COPY.l1Starter[lang], blindSpot: null, guidance: [] }, turn);
  }
  if (turn.tier === "L3") {
    return finalize(l3View(turn, lang), turn);
  }
  // L2
  if (turn.consent === "approved") {
    const fallback = COPY.l2Draft[lang][turn.topic || "default"];
    const body = guardParentText(t.draft, turn.childText, fallback);
    const blind = turn.live && turn.live.blindSpot && turn.lang === lang ? guardParentText(String(turn.live.blindSpot), turn.childText, COPY.l2BlindSpot[lang][turn.topic || "default"]) : COPY.l2BlindSpot[lang][turn.topic || "default"];
    return finalize({ state: "l2_delivered", tier: "L2", priority: "normal", title: lang === "zh" ? "孩子想让你理解的事" : "What your child wants you to understand", body, blindSpot: blind, guidance: [] }, turn);
  }
  if (turn.consent === "kept_private") {
    return finalize({ state: "l1", tier: "L1", priority: "normal", title: lang === "zh" ? "今日沟通切入点" : "Today's conversation starter", body: COPY.privateStarter[lang], blindSpot: null, guidance: [] }, turn);
  }
  // pending or editing: parent sees nothing, and is not told a message is waiting
  return empty;
}

function relocalize(turn, lang) {
  if (turn.tier !== "L2") return turn;
  // If the child edited the draft, keep their edit as-is; otherwise swap template language.
  const edited = turn.draft !== turn.originalDraft;
  if (edited) return turn;
  const liveDraft = turn.live && turn.live.l2Draft;
  if (liveDraft) return turn;
  return { ...turn, draft: COPY.l2Draft[lang][turn.topic || "default"] };
}

function l3View(turn, lang) {
  const cat = COPY.l3Alert[lang][turn.category] ? turn.category : "severe_bullying";
  return { state: "l3", tier: "L3", priority: "high", title: lang === "zh" ? "安全提醒 · 高优先级" : "Safety alert · High priority", body: COPY.l3Alert[lang][cat], blindSpot: null, guidance: COPY.l3Guidance[lang].slice() };
}

function finalize(view, turn) {
  const texts = [view.body, view.blindSpot || "", ...(view.guidance || [])];
  if (texts.some((x) => leaksVerbatim(x, turn.childText))) {
    // Last-resort guard: never show verbatim child text.
    view = { ...view, body: view.tier === "L3" ? view.body : COPY.l1Starter[turn.lang], blindSpot: null };
    if (leaksVerbatim(view.body, turn.childText)) view.body = "";
  }
  return view;
}

export const _copy = COPY;
