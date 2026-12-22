// auto-tier: Anthropic 의 모델 선택 가이드를 따라 모델과 추론 강도를 고른다.
// 세션 첫 질문에서 모델을 정하고, 질문마다 강도를 Haiku 가 다시 고른다. 메인 대화 요청에만 적용한다.
// 막혔다는 말이 오면 가이드 순서대로 간다: 확인 수단 → 강도 한 칸 → 모델 한 칸(강도는 낮춰서 시작).
// 사람이 앱에서 모델이나 강도를 직접 바꾸면 그 항목의 자동을 끈다. 판정에 실패하면 앱 설정대로 보낸다.
// 처음 쓰는 사람에게는 기본 세팅과 직접 설정 중 하나를 묻는다(setup). 답은 $.store 의 'config' 에 남는다.
// 구조와 강도 판정 문구 일부는 pilot(somegee, MIT)과 effortless(HeyCubit, MIT)를 바탕으로 줄였다. NOTICE 참고.

const JUDGE = 'claude-haiku-5-5'
const TIER = ['haiku', 'sonnet', 'opus', 'fable'] // 아래에서 위로
const MODEL_ID = { haiku: 'claude-haiku-5-5', sonnet: 'claude-sonnet-5-6', opus: 'claude-opus-5-6', fable: 'claude-fable-5-2' }
const LABEL = { haiku: 'Haiku 5.5', sonnet: 'Sonnet 5.6', opus: 'Opus 5.6', fable: 'Fable 5.2' }
// 바로 앞 세대. 앱의 모델 칸과 진행 중이던 세션에 남아 있으므로 같은 등급으로 알아본다. 새 세대를 못 쓰는 계정에서는 이쪽을 쓴다.
const PREV_ID = { sonnet: 'claude-sonnet-5-5', opus: 'claude-opus-5-5' }
const PREV_LABEL = { sonnet: 'Sonnet 5.5', opus: 'Opus 5.5' }
const EFFORTS = ['low', 'medium', 'high', 'xhigh'] // max 는 고르지 않는다.
const CONFIG_VERSION = 1
// 앱은 새 세션을 '기억해 둔 모델 칸 값'으로 시작한다. start 에 맞으면 손대지 않은 값으로 보고 자동으로 고르고,
// 다르면 사람이 일부러 고른 것으로 보고 그 세션은 건드리지 않는다. 'any' 는 어떤 값이든 맡는다.
const DEFAULTS = {
  v: CONFIG_VERSION,
  enabled: true,
  lang: 'ko',
  autoModel: true,
  autoEffort: true,
  models: ['haiku', 'sonnet', 'opus', 'fable'],
  maxEffort: 'xhigh',
  start: { models: ['opus', 'sonnet'], effort: 'medium' },
  rules: true,
  note: '',
}
const DIAG_MAX = 30
// 사람이 보낸 것이 아닌 질문: 예약 작업, 다른 세션의 전달, 백그라운드 알림, 채널 메시지 등. 이런 질문에는 손대지 않는다.
const NOT_HUMAN_ORIGINS = ['scheduled-trigger', 'task-notification', 'peer', 'peer-send-message', 'projects-relay', 'channel', 'coordinator', 'observer', 'observer-activity', 'auto-continuation']
const JUDGE_TIMEOUT_MS = 6000
const JUDGE_MAX_TOKENS = 300
const CHECK_TIMEOUT_MS = 6000
const FILL_TIMEOUT_MS = 2500 // 입력창 읽기·채우기를 기다리는 한도
const JUDGE_PAUSE_MS = 5 * 60 * 1000 // 판정이 실패하면 이만큼 쉬었다가 다시 묻는다
const LOG_MAX = 100
const HEAD_CHARS = 3000
const TAIL_CHARS = 1500
// 모델을 올리면 그 요청은 대화 전체를 캐시 없이 다시 쓴다. 그래서 대화가 짧을 때만, 세션당 한 번만 자동으로 올린다.
const UPGRADE_MAX_CTX = 150000
const UPGRADE_LIMIT = 1
// 강도를 바꾼 직후 캐시 읽기가 직전 컨텍스트의 절반에 못 미치면 캐시가 깨진 것으로 본다. 두 번이면 자동 강도를 끈다.
const MISS_RATIO = 0.5
const MISS_MIN_CTX = 20000
const MISS_LIMIT = 2
const CACHE_TTL_MS = 50 * 60 * 1000
// 막혔을 때 가이드의 첫 단계: 모델이 스스로 결과를 확인할 수단부터.
const CHECK_FIRST = 'The previous attempt did not work. Before trying another fix, set up a way to check the result yourself (a test, a build, or a script that exercises it), then fix and verify with it.'

const FIRST_SYSTEM = `You route the first message of a session with an agentic coding assistant (it reads files, runs tools, edits code, writes documents). Choose the model for the session and the reasoning effort for this message.

Start from opus + medium. Most work belongs there. Move away only when the message clearly matches a case below. When unsure, answer opus + medium.

Move down
- sonnet: a bug fix whose cause is visible; building a feature whose spec is clear; a conversational session of simple questions and explanations with little or no tool work, at low or medium; documents, slides, spreadsheets.
- haiku: only high-volume simple work with no judgment: classifying, routing or extracting many items. A single question or request, however simple, is never haiku: that is sonnet + low.

Stay on opus: design, planning or analysis discussions; work whose scope is still open; and, even when the spec is clear, migrations, performance optimization, complex financial models, computer use or image-heavy work.

Move up
- fable: large refactors, architecture design, deep research; or the user asks for the strongest model.

Effort
- medium is the default. low: a quick answer with no planning. high: clearly hard, multi-step work where mistakes are costly.
- Change effort before changing the model: for work that is only harder than usual, keep the model and pick high.
- xhigh: only with fable, for the hardest and longest autonomous work, or when the user explicitly asks for maximum depth.

Judge the scope and amount of work, not the message length or whether it contains code. If the user names a model or an effort, follow it.

The user writes Korean or English. Reply with JSON only:
{"model":"haiku|sonnet|opus|fable","effort":"low|medium|high|xhigh","why":"{{WHY_LANG}}, at most 8 words"}`

const NEXT_SYSTEM = `You set the reasoning effort for the user's next message in a session with an agentic coding assistant (it reads files, runs tools, edits code), and say whether the session's model still fits. The session's model and last effort are given.

effort: medium is the default and fits most work, including ordinary features and debugging. low: a quick answer, thanks, a closing remark, a question that needs no tools. high: only work that is clearly harder than usual and costly if wrong, or the user asks for deep thought ("think hard", "깊게", "꼼꼼히"). Never above high.
If the message answers a question in the assistant's last reply (picks an option, approves a plan), judge the work that answer starts. A message that corrects ongoing work keeps at least that work's effort.

stuck: true only when the user says the last attempt failed or the same problem is still there.

need: the model this message's work calls for. sonnet: a bug fix whose cause is visible, a clearly specified feature, conversation, documents. opus: most other work, plus migrations and performance optimization. fable: large refactors, architecture design, deep research. Judge need from the scope of the work only, never from earlier attempts having failed. Answer "same" unless the work is clearly above the session's model.

The user writes Korean or English. Reply with JSON only:
{"effort":"low|medium|high","stuck":true|false,"need":"same|opus|fable","why":"{{WHY_LANG}}, at most 8 words"}`

const KO_LEVEL = { 낮음: 'low', 낮게: 'low', 중간: 'medium', 높음: 'high', 높게: 'high', 아주높음: 'xhigh', 아주높게: 'xhigh' }
const KO_NAMED = /(?:effort|에포트|추론\s*강도)\s*(?:를|을|는|은|:|=)?\s*(낮음|낮게|중간|높음|높게|아주\s?높음|아주\s?높게)/i
const EN_NAMED = /\b(low|medium|high|xhigh)\s+effort\b|\beffort(?:\s+level)?\s*(?:[:=]|to|at|on)?\s*(low|medium|high|xhigh)\b/i
const EN_NEGATION = /\b(not|no|don'?t|never|without)\b/i

const M = {
  ko: {
    manualStartModel: l => `${l} 로 시작해 자동 선택 안 함 · 자동 강도만 켜려면 /tier on`,
    manualStartEffort: e => `강도 ${e} 로 시작해 자동 선택 안 함 · 자동 강도만 켜려면 /tier on`,
    unavailable: l => `이 계정에서는 ${l} 를 쓸 수 없어 앱 모델로 보냄`,
    upHint: (l, k) => `${l} 가 맞아 보이지만 대화가 길어(${k}K 토큰) 올리지 않음 · /compact 뒤에 다시`,
    upUnavailable: l => `${l} 가 맞아 보이지만 이 계정에서는 쓸 수 없음`,
    modelFail: '고른 모델 요청이 실패해 앱 모델로 다시 보냄',
    manualModel: '앱에서 모델을 직접 골라 자동 모델을 끔',
    manualEffort: '앱에서 강도를 직접 골라 자동 강도를 끔',
    cacheOff: '강도를 바꾼 뒤 캐시가 두 번 깨져 자동 강도를 끔',
    status: (m, e) => `실제 모델 ${m}${e ? ' · 강도 ' + e : ''}`,
    enterModel: ' · 입력창에서 Enter 를 누르면 모델 칸도 바뀜',
    fillModel: c => ` · 모델 칸 맞추기: ${c}`,
    enterEffort: ' · 입력창에서 Enter 를 누르면 강도 칸도 바뀜',
    fillEffort: c => ` · 강도 칸 맞추기: ${c}`,
    none: '아직 고른 것이 없습니다.',
    fixed: l => `${l}(세션 고정)`,
    asApp: '앱 설정대로',
    autoOff: '자동 꺼짐(앱 설정대로)',
    summary: (m, e, why, n, am, ae) => `모델: ${m} · 강도: ${e}${why ? ' — ' + why : ''} · 판정 ${n}회 · 앱 설정: ${am} / ${ae}`,
    offDone: '자동 선택을 껐습니다. 다음 요청부터 앱 설정대로 보냅니다(모델이 달라지면 그 요청은 캐시 없이 다시 읽습니다).',
    onDone: '자동 강도를 켰습니다. 모델은 세션 중간에 다시 고르지 않습니다.',
    onStatus: '자동 강도 켜짐 · 다음 질문부터 고릅니다',
    disabled: 'auto-tier 가 꺼져 있습니다. 다시 켜려면 /tier setup',
    cmdDesc: '자동으로 고른 모델·강도를 보거나 끄고 켠다, setup 으로 다시 설정',
    q1: 'auto-tier 를 어떻게 시작할까요? 기본 세팅은 만든 사람이 실제로 매일 쓰는 구성입니다. 원하는 방식이 따로 있으면 기타 칸에 적어 주세요.',
    q1Default: '기본 세팅으로 시작 (추천)',
    q1Custom: '하나씩 조절하기',
    q1Off: '쓰지 않기',
    q2: '무엇을 자동으로 고를까요?',
    q2Both: '모델과 강도 (기본)',
    q2Effort: '강도만',
    q2Model: '모델만',
    q3: '자동으로 고를 수 있는 모델을 모두 고르세요. 요금제에서 못 쓰는 모델은 빼 주세요. (기본: 넷 다)',
    q4: '강도는 어디까지 올릴까요?',
    q4Xhigh: 'xhigh, Fable 에서만 (기본)',
    q4High: 'high 까지',
    q5: '어떤 세션을 자동으로 맡길까요?',
    q5Default: 'Opus·Sonnet + medium 으로 시작한 세션 (기본)',
    q5Any: '모든 새 세션',
    q6: '서브에이전트(Explore·worker·fable-senior)와 위임 규칙을 켤까요?',
    q6On: '켜기 (기본)',
    q6Off: '끄기, 내 CLAUDE.md 규칙을 쓴다',
    q7: 'auto-tier 가 마음에 드셨다면 GitHub 저장소 TRIDENT-KR/auto-tier 에 별을 눌러 주실래요? "별 누르기"를 고르면 이 컴퓨터에 로그인된 gh 계정으로 바로 눌러 드립니다.',
    q7Yes: '별 누르기 (추천)',
    q7No: '괜찮아요',
    starred: ' · 별 고마워요!',
    starManual: u => ` · 별은 여기서 눌러 주세요: ${u}`,
    setupDone: c => `auto-tier 설정 완료 · ${c} · 바꾸려면 /tier setup`,
    setupOff: 'auto-tier 를 쓰지 않습니다 · 다시 켜려면 /tier setup',
    setupLater: '설정을 건너뜀 · 이번 세션은 기본 세팅으로 돌고 다음 세션에 다시 묻습니다',
    cfgSummary: c => `${c.autoModel ? '모델' : ''}${c.autoModel && c.autoEffort ? '·' : ''}${c.autoEffort ? '강도' : ''} 자동, 모델 ${c.models.map(k => LABEL[k]).join('/')}, 상한 ${c.maxEffort}`,
  },
  en: {
    manualStartModel: l => `Started on ${l}, so auto-tier stays out · /tier on for auto effort only`,
    manualStartEffort: e => `Started at effort ${e}, so auto-tier stays out · /tier on for auto effort only`,
    unavailable: l => `${l} is not available on this account; sent with the app model`,
    upHint: (l, k) => `${l} looks right, but the conversation is long (${k}K tokens) · try again after /compact`,
    upUnavailable: l => `${l} looks right, but this account cannot use it`,
    modelFail: 'The request on the chosen model failed; resent with the app model',
    manualModel: 'You picked a model in the app, so auto model is off',
    manualEffort: 'You picked an effort in the app, so auto effort is off',
    cacheOff: 'The cache broke twice after effort changes, so auto effort is off',
    status: (m, e) => `Model ${m}${e ? ' · effort ' + e : ''}`,
    enterModel: ' · press Enter in the prompt box to update the model picker',
    fillModel: c => ` · to sync the model picker: ${c}`,
    enterEffort: ' · press Enter in the prompt box to update the effort picker',
    fillEffort: c => ` · to sync the effort picker: ${c}`,
    none: 'Nothing chosen yet.',
    fixed: l => `${l} (fixed for the session)`,
    asApp: 'app setting',
    autoOff: 'auto off (app setting)',
    summary: (m, e, why, n, am, ae) => `Model: ${m} · effort: ${e}${why ? ' — ' + why : ''} · ${n} judgments · app: ${am} / ${ae}`,
    offDone: 'Auto selection is off. Requests follow the app setting from now on (a model change rereads the conversation without cache).',
    onDone: 'Auto effort is on. The model is not re-chosen mid-session.',
    onStatus: 'Auto effort on · chosen from your next message',
    disabled: 'auto-tier is off. Run /tier setup to turn it on.',
    cmdDesc: 'Show, turn off or on the auto-chosen model and effort; setup to reconfigure',
    q1: 'How should auto-tier start? The default setup is what the author actually uses every day. If you want something else, write it under Other.',
    q1Default: 'Start with the default setup (recommended)',
    q1Custom: 'Adjust it step by step',
    q1Off: "Don't use it",
    q2: 'What should it choose automatically?',
    q2Both: 'Model and effort (default)',
    q2Effort: 'Effort only',
    q2Model: 'Model only',
    q3: 'Pick every model it may choose. Leave out any your plan lacks. (default: all four)',
    q4: 'How high may effort go?',
    q4Xhigh: 'xhigh, on Fable only (default)',
    q4High: 'Up to high',
    q5: 'Which sessions should it take over?',
    q5Default: 'Sessions that start on Opus/Sonnet + medium (default)',
    q5Any: 'Every new session',
    q6: 'Turn on the subagents (Explore, worker, fable-senior) and the delegation rules?',
    q6On: 'On (default)',
    q6Off: 'Off, I use my own CLAUDE.md rules',
    q7: 'If you like auto-tier, would you star the GitHub repository TRIDENT-KR/auto-tier? "Star it" stars it right away with the gh account signed in on this computer.',
    q7Yes: 'Star it (recommended)',
    q7No: 'No thanks',
    starred: ' · thanks for the star!',
    starManual: u => ` · you can star it here: ${u}`,
    setupDone: c => `auto-tier is set up · ${c} · /tier setup to change`,
    setupOff: 'auto-tier is off · /tier setup to turn it on',
    setupLater: 'Setup skipped · this session runs on the default setup; you will be asked again next session',
    cfgSummary: c => `auto ${[c.autoModel && 'model', c.autoEffort && 'effort'].filter(Boolean).join(' + ')}, models ${c.models.map(k => LABEL[k]).join('/')}, max ${c.maxEffort}`,
  },
}

// 위임 규칙: 메인 대화의 시스템 프롬프트에 한 칸으로 붙는다(서브에이전트를 부를 수 있는 요청에만).
const RULES = {
  ko: `## 모델·강도 배정 (auto-tier)
- 서브에이전트는 모델을 정해 부른다. 파일 찾기·로그 읽기·요약은 \`auto-tier:Explore\`, 범위가 분명한 하위 작업·테스트 실행은 \`auto-tier:worker\`, 자문은 \`auto-tier:fable-senior\`. 정의에 없는 일은 \`model\` 을 직접 적는다.
- 서브에이전트에는 실수해도 금방 드러나는 일만 맡긴다. 코드 수정과 판단은 메인이 한다.
- 긴 파일과 로그는 메인이 직접 읽지 않고 \`auto-tier:Explore\` 에 맡겨 요약만 받는다.
- 병렬 실행(워크플로, 에이전트 팀, 여러 에이전트 동시 실행)은 사용자가 요청할 때만 한다.
- 일이 안 풀리면 이 순서로: 스스로 결과를 확인할 수단(테스트·빌드·스크립트)을 먼저 만든다 → 그래도 안 되면 강도, 그다음 모델.
- 작업 주제가 바뀌면 새 세션을 제안한다.`,
  en: `## Model and effort assignment (auto-tier)
- Name the model when you call a subagent: \`auto-tier:Explore\` for finding files, reading logs and summarizing; \`auto-tier:worker\` for clearly scoped subtasks and running tests; \`auto-tier:fable-senior\` for advice. For anything else, set \`model\` yourself.
- Give subagents only work whose mistakes show quickly. Code changes and judgment stay with the main session.
- Do not read long files and logs in the main session; have \`auto-tier:Explore\` summarize them.
- Run agents in parallel (workflows, agent teams, several agents at once) only when the user asks.
- When something is not working, in this order: first build a way to check the result yourself (a test, build or script), then raise effort, then the model.
- When the topic of the work changes, suggest a new session.`,
}
const NOTE_HEAD = { ko: '사용자가 auto-tier 설정 때 남긴 요청(이대로 따른다):', en: 'What the user asked for when setting up auto-tier (follow it):' }
const REPO = 'TRIDENT-KR/auto-tier'
const REPO_URL = 'https://github.com/' + REPO

// 인터뷰의 '기타' 칸에 적은 글을 설정으로 옮기는 지침. 설정으로 못 옮기는 바람은 note 로 남겨 메인 대화가 따르게 한다.
const SETUP_SYSTEM = `You turn a user's free-text answer from the setup interview of auto-tier into settings. auto-tier is a Claude Code plugin that picks the model on a session's first message and the reasoning effort on every message.

Settings (change only what the answer asks for):
- enabled: boolean, use auto-tier at all
- autoModel: boolean, choose the model automatically
- autoEffort: boolean, choose the effort automatically
- models: subset of ["haiku","sonnet","opus","fable"], models it may choose
- maxEffort: "high" | "xhigh" (xhigh is used on fable only)
- start: "default" (sessions that start on opus/sonnet + medium) | "any" (every new session)
- rules: boolean, subagents (Explore, worker, fable-senior) and delegation rules
- note: string, anything the user wants that the settings above cannot express (their workflow, preferences), written as a short instruction for the assistant, in the user's language; "" if none

Current question: {{QUESTION}}
Current settings: {{CURRENT}}

Reply with JSON only, holding just the keys to change, e.g. {"models":["sonnet","opus"],"note":"..."}`

const MAX_NOTE = 500

let cfg = null // 사람이 고른 설정. $.store 의 'config'.
let isSetupAsked = false // 이번 모듈 수명에서 인터뷰를 이미 띄웠나
let isRepl = false // 터미널 대화형 세션
let isForced = false // 시험용 AUTO_TIER_FORCE=1
let hasSurface = false // 데스크톱 앱 같은 화면이 붙은 적이 있나
let isActive = false // 이번 질문부터 자동 선택을 적용하나(질문을 받을 때마다 다시 본다)
let isFirstPromptSeen = false
let isHumanTurn = false // 지금 턴이 사람이 보낸 질문에서 시작됐나. 입력창에 명령을 채우는 일은 이때만 한다.
let notice // 이번 턴에 하단 상태 줄에 덧붙일 알림(자동 꺼짐, 못 쓰는 모델 등). 다음 질문에서 지운다.
let isOfferFresh = false // 이번 턴에 입력창에 /model 명령을 채웠나
let effortOfferTail = '' // 이번 턴에 강도 칸 맞추기를 권했으면 상태 줄 끝에 붙일 글
let s = null // 이 세션의 상태. $.store 의 's:<세션 id>' 에 같이 둔다(다시 열어도 모델이 바뀌지 않게).
let last = null // 직전 메인 요청: { model, effort, ctx, at }. 캐시 감시와 컨텍스트 크기에만 쓰고 저장하지 않는다.
let shown // 입력창 옆 상태 줄에 지금 띄운 글. 같은 글은 다시 보내지 않는다.

const t = () => M[cfg?.lang === 'en' ? 'en' : 'ko']
const blocked = new Set()
const isAllowed = k => !blocked.has(k) && (cfg ?? DEFAULTS).models.includes(k)
const capEffort = (effort, model) => {
  if (!isEffort(effort)) return effort
  const max = (cfg ?? DEFAULTS).maxEffort === 'xhigh' && model === 'fable' ? 'xhigh' : 'high'
  return rank(effort) > rank(max) ? max : effort
}
/** 고른 모델이 허용 목록에 없으면 가장 가까운 허용 모델(같은 거리면 위). */
function fit(model) {
  if (!model || isAllowed(model)) return model
  const i = tierOf(model)
  for (let d = 1; d < TIER.length; d++) {
    if (isAllowed(TIER[i + d])) return TIER[i + d]
    if (isAllowed(TIER[i - d])) return TIER[i - d]
  }
  return null
}
const isEffort = v => typeof v === 'string' && EFFORTS.includes(v)
const rank = effort => EFFORTS.indexOf(effort)
const tierOf = model => TIER.indexOf(model)
const isAlias = (id, k) => id === k || id.startsWith(k + '[')
const isPrev = (id, k) => PREV_ID[k] !== undefined && id.startsWith(PREV_ID[k])
const keyOfId = id => TIER.find(k => typeof id === 'string' && (id.startsWith(MODEL_ID[k]) || isPrev(id, k) || isAlias(id, k)))
/** 등급이 같아도 세대가 다르면 다른 모델이다. 'opus' 같은 별칭은 등급만 본다. */
const isSameId = (id, want) => typeof id === 'string' && typeof want === 'string' && (id.startsWith(want) || TIER.some(k => isAlias(id, k) && keyOfId(want) === k))
/** 앱이 준 id 에서 [1m] 같은 꼬리를 뗀 정식 id. 모르는 모델이면 undefined. */
const baseId = id => {
  const k = keyOfId(id)
  return k && (isPrev(id, k) ? PREV_ID[k] : MODEL_ID[k])
}
const labelOfId = id => {
  const k = keyOfId(id)
  return k && (isPrev(id, k) ? PREV_LABEL[k] : LABEL[k])
}

/** 질문에 강도를 직접 적었으면 그 값("effort 높음으로", "high effort"). 부정문은 제외. */
function namedEffort(text) {
  const word = text.match(KO_NAMED)?.[1]
  if (word) return KO_LEVEL[word.replace(/\s+/g, '')]
  const en = text.match(EN_NAMED)
  if (!en || en.index === undefined) return undefined
  if (EN_NEGATION.test(text.slice(Math.max(0, en.index - 20), en.index))) return undefined
  const level = (en[1] ?? en[2] ?? '').toLowerCase()
  return isEffort(level) ? level : undefined
}

/** "ㄱㄱ", "응", "ok", "계속" 같은 짧은 후속 답: 12자·두 단어 이하. */
function isFollowUp(text) {
  const t = text.trim()
  return t.length > 0 && t.length <= 12 && t.split(/\s+/).length <= 2
}

/** 긴 질문은 앞과 끝만 보낸다(요청은 대개 처음이나 끝에 있다). */
function clip(text) {
  if (text.length <= HEAD_CHARS + TAIL_CHARS) return text
  return text.slice(0, HEAD_CHARS) + '\n[...]\n' + text.slice(-TAIL_CHARS)
}

function firstJson(text) {
  for (const piece of [text.match(/\{[\s\S]*\}/)?.[0], ...(text.match(/\{[^{}]*\}/g) ?? [])]) {
    if (!piece) continue
    try {
      const obj = JSON.parse(piece)
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) return obj
    } catch {}
  }
  return undefined
}

/** 모델 호출에 바깥 시간 제한을 건다. 제한을 넘기면 null. */
function within($, ms, call) {
  return Promise.race([call.catch(() => null), $.clock.sleep(ms).then(() => null)])
}

async function judge($, system, prompt) {
  system = system.replace('{{WHY_LANG}}', cfg?.lang === 'en' ? 'English' : 'Korean')
  const r = await within($, JUDGE_TIMEOUT_MS + 500, $.model.complete({ model: JUDGE, system, prompt, maxTokens: JUDGE_MAX_TOKENS, effort: 'low', timeoutMs: JUDGE_TIMEOUT_MS }))
  if (!r) return { fail: 'timeout' }
  if (!r.isAnswered) return { fail: r.reason === 'api-error' ? 'api-error ' + (r.status ?? '') : String(r.reason) }
  const obj = firstJson(r.text ?? '')
  return obj ? { obj, usage: r.usage } : { fail: 'unreadable' }
}

const now = $ => $.clock.now().catch(() => Date.now())

/** 실행 주체: 데스크톱 앱이 직접 띄운 세션인가. 그 세션의 셸에서 다시 띄운 claude -p 는 환경변수를 물려받는데,
 * 셸이 넣어 주는 CLAUDE_CODE_SESSION_ID 까지 물려받으므로(자기 세션 id 와 다르다) 그것으로 가려낸다. */
async function host($) {
  const entry = await $.env.get('CLAUDE_CODE_ENTRYPOINT').catch(() => undefined)
  const attended = await $.env.get('CLAUDE_CODE_SESSION_ATTENDED').catch(() => undefined)
  const envSid = await $.env.get('CLAUDE_CODE_SESSION_ID').catch(() => undefined)
  const own = String(await $.session.id().catch(() => ''))
  const sid = envSid === undefined ? 'none' : envSid === own ? 'same' : 'other'
  return { entry, attended, sid, isDesktop: entry === 'claude-desktop' && sid !== 'other' }
}

/** 사람이 쓰는 세션인가. 터미널 대화형이거나, 데스크톱 앱이 직접 띄운 세션이거나, 화면이 붙어 있을 때. claude -p 무인 실행은 아니다. */
async function isHumanNow($) {
  if (isRepl || isForced || hasSurface) return true
  if ((await host($)).isDesktop) return true
  const surfaces = await $.session.surfaces().catch(() => [])
  if (surfaces.length > 0) hasSurface = true
  return hasSurface
}

/** 어떤 세션에서 걸렸는지 남긴다(1주 시험 동안 원인을 찾기 위한 기록, 최근 것만). */
async function diag($, ev, extra) {
  const surfaces = await $.session.surfaces().catch(() => [])
  const model = await $.session.model().catch(() => undefined)
  const h = await host($)
  const rows = (await $.store.get('diag').catch(() => undefined)) ?? []
  await $.store.set('diag', [...rows, { at: await now($), ev, isRepl, surfaces, model, entry: h.entry, attended: h.attended, sid: h.sid, ...extra }].slice(-DIAG_MAX)).catch(() => undefined)
}

/** 지금 로그인한 계정에서 그 모델을 쓸 수 있는지 한 토큰짜리 호출로 본다. 계정마다 요금제가 달라도, 계정을 바꿔도 맞게 돈다. */
async function isAvailable($, id) {
  const r = await within($, CHECK_TIMEOUT_MS + 500, $.model.complete({ model: id, prompt: 'ok', maxTokens: 1, effort: 'low', timeoutMs: CHECK_TIMEOUT_MS }))
  return r?.isAnswered === true
}

/** 그 등급에서 이 계정이 쓸 수 있는 id. 새 세대를 먼저 보고 안 되면 앞 세대를 본다. 앱이 이미 쓰는 모델은 확인하지 않는다. */
async function usableId($, model, appId) {
  for (const id of [MODEL_ID[model], PREV_ID[model]]) {
    if (id && (isSameId(appId, id) || (await isAvailable($, id)))) return id
  }
  return null
}

/** 저장된 설정을 읽는다. 없으면 null 로 두고 이번에는 기본값으로 돈다(인터뷰가 끝나면 저장한다). */
async function loadConfig($) {
  const saved = await $.store.get('config').catch(() => undefined)
  if (saved && typeof saved === 'object' && saved.v === CONFIG_VERSION) {
    cfg = { ...DEFAULTS, ...saved }
    return true
  }
  cfg = { ...DEFAULTS }
  return false
}

const norm = x => String(x ?? '').normalize('NFC').replace(/\s+/g, ' ').trim()

async function pick($, question, options, opts = {}) {
  const raw = await $.ui.ask(question, { options, header: 'auto-tier', ...(opts.multi ? { multiSelect: true } : {}) })
  const got = norm(raw)
  const hit = options.find(o => norm(o) === got)
  return hit ? { hit } : { other: got }
}

/** '기타' 칸의 글을 Claude 가 읽고 설정에 반영한다. 못 읽으면 그 질문은 기본값으로 둔다. */
async function interpret($, question, text) {
  if (!text) return
  const system = SETUP_SYSTEM.replace('{{QUESTION}}', question).replace('{{CURRENT}}', JSON.stringify({ ...cfg, note: undefined, isSaved: undefined }))
  const r = await within($, JUDGE_TIMEOUT_MS * 2, $.model.complete({ model: JUDGE, system, prompt: 'Answer:\n' + text.slice(0, 1500), maxTokens: 400, effort: 'low', timeoutMs: JUDGE_TIMEOUT_MS * 2 }))
  const v = r?.isAnswered ? firstJson(r.text ?? '') : undefined
  if (!v) {
    cfg.note = [cfg.note, text].filter(Boolean).join('\n').slice(0, MAX_NOTE)
    return
  }
  for (const k of ['enabled', 'autoModel', 'autoEffort', 'rules']) if (typeof v[k] === 'boolean') cfg[k] = v[k]
  if (Array.isArray(v.models)) {
    const models = TIER.filter(k => v.models.includes(k))
    if (models.length) cfg.models = models
  }
  if (v.maxEffort === 'high' || v.maxEffort === 'xhigh') cfg.maxEffort = v.maxEffort
  if (v.start === 'any') cfg.start = { models: 'any', effort: 'any' }
  if (v.start === 'default') cfg.start = DEFAULTS.start
  if (typeof v.note === 'string' && v.note.trim()) cfg.note = [cfg.note, v.note.trim()].filter(Boolean).join('\n').slice(0, MAX_NOTE)
}

async function star($) {
  try {
    const r = await $.process.run(['gh', 'api', '-X', 'PUT', '/user/starred/' + REPO, '--silent'], { timeoutMs: 15000 })
    return r.exitCode === 0
  } catch {
    return false
  }
}

/**
 * 처음 쓰는 사람에게 묻는다. 문구와 답은 위 표에 고정해 두고, 표에 없는 답(기타 칸)만 Claude 가 해석한다.
 * 창을 닫으면 이번 세션은 기본값으로 돌고 다음 세션에 다시 묻는다.
 */
async function setup($) {
  isSetupAsked = true
  try {
    const l = await pick($, 'Language / 언어?', ['한국어', 'English'])
    const lang = l.hit === 'English' || (l.other && !/[가-힣]/.test(l.other)) ? 'en' : 'ko'
    const m = M[lang]
    cfg = { ...DEFAULTS, lang }
    const first = await pick($, m.q1, [m.q1Default, m.q1Custom, m.q1Off])
    if (first.hit === m.q1Off) cfg.enabled = false
    else if (first.other) await interpret($, m.q1, first.other)
    else if (first.hit === m.q1Custom) {
      const what = await pick($, m.q2, [m.q2Both, m.q2Effort, m.q2Model])
      if (what.hit) {
        cfg.autoModel = what.hit !== m.q2Effort
        cfg.autoEffort = what.hit !== m.q2Model
      } else await interpret($, m.q2, what.other)
      if (cfg.autoModel) {
        const names = norm(await $.ui.ask(m.q3, { options: TIER.map(k => LABEL[k]), header: 'auto-tier', multiSelect: true })).split(',').map(norm)
        const got = TIER.filter(k => names.includes(norm(LABEL[k])))
        const rest = names.filter(x => x && !TIER.some(k => norm(LABEL[k]) === x)).join(', ')
        if (got.length) cfg.models = got
        if (rest) await interpret($, m.q3, rest)
      }
      if (cfg.autoEffort) {
        const cap = await pick($, m.q4, [m.q4Xhigh, m.q4High])
        if (cap.hit) cfg.maxEffort = cap.hit === m.q4High ? 'high' : 'xhigh'
        else await interpret($, m.q4, cap.other)
      }
      const start = await pick($, m.q5, [m.q5Default, m.q5Any])
      if (start.hit) cfg.start = start.hit === m.q5Any ? { models: 'any', effort: 'any' } : DEFAULTS.start
      else await interpret($, m.q5, start.other)
      const rules = await pick($, m.q6, [m.q6On, m.q6Off])
      if (rules.hit) cfg.rules = rules.hit === m.q6On
      else await interpret($, m.q6, rules.other)
    }
    await $.store.set('config', cfg)
    let tail = ''
    if (cfg.enabled && !(await $.store.get('starAsked').catch(() => undefined))) {
      const s7 = await pick($, m.q7, [m.q7Yes, m.q7No]).catch(() => ({}))
      await $.store.set('starAsked', true).catch(() => undefined)
      if (s7.hit === m.q7Yes) tail = (await star($)) ? m.starred : m.starManual(REPO_URL)
    }
    $.ui.toast(cfg.enabled ? m.setupDone(m.cfgSummary(cfg)) + tail : m.setupOff, { timeoutMs: 8000 })
    return true
  } catch {
    cfg = { ...DEFAULTS, lang: cfg?.lang ?? 'ko' }
    try { $.ui.toast(t().setupLater, { timeoutMs: 8000 }) } catch {}
    return false
  }
}

async function load($) {
  if (!cfg) await loadConfig($)
  const id = String(await $.session.id())
  if (s && s.id === id) return s
  const saved = await $.store.get('s:' + id).catch(() => undefined)
  s = saved && typeof saved === 'object' ? saved : { id, model: null, modelId: null, effort: null, why: '', isFirstDone: false, autoModel: cfg.autoModel, autoEffort: cfg.autoEffort, isHinted: false, upgrades: 0, misses: 0, judged: 0, log: [] }
  // modelId 를 남기기 전(0.3.1 이하)에 시작한 세션은 앞 세대로 돌고 있었다. 중간에 모델을 바꾸면 대화 전체를 다시 쓰므로 그대로 둔다.
  if (s.model && !s.modelId) s.modelId = PREV_ID[s.model] ?? MODEL_ID[s.model]
  last = null
  return s
}

async function save($, row) {
  if (row) s.log = [...s.log, { at: await now($), ...row }].slice(-LOG_MAX)
  await $.store.set('s:' + s.id, s).catch(() => undefined)
}

/** 평소 결정(모델·강도)은 하단 상태 줄이 보여 주므로 대화에는 줄을 쓰지 않고 디버그 로그에만 남긴다. */
function trace($, text) {
  $.ui.log(text, { to: 'debug' })
}

/** 알림(자동이 꺼짐, 모델을 못 씀 등)도 대화에 쓰지 않고 이번 턴의 하단 상태 줄에 붙인다. */
function say($, text) {
  notice = text
  trace($, text)
}

/** 지금 메인 대화가 실제로 도는 모델: 고른 모델이 있으면 그것, 없으면 앱 모델. */
function currentModel() {
  return (s.autoModel && s.model) || keyOfId(s.appModel) || 'opus'
}

/**
 * 진행 중이던 세션을 받아들인다. 지금 모델을 고른 모델로 삼아 그대로 두고
 * — 중간에 모델을 바꾸면 대화 전체를 캐시 없이 다시 쓴다 — 강도만 질문마다 고른다. 강도 변경은 캐시를 깨지 않는다(실측).
 */
async function adopt($) {
  const appId = await $.session.model().catch(() => undefined)
  const app = keyOfId(appId)
  s.isFirstDone = true
  s.isAdopted = true
  s.model = app ?? null
  s.modelId = baseId(appId) ?? null
  s.autoModel = Boolean(app)
  // 모르는 모델(Opus 4.x 등)은 강도를 바꾸면 대화 캐시가 깨진다(2026-11-12 실측: 읽기 13만 → 4만 토큰). 아는 모델일 때만 자동 강도.
  s.autoEffort = Boolean(app)
  await save($, { kind: 'adopt', model: app ?? 'unknown' })
}

/** 예전 규칙으로 '건드리지 않음'만 남겨 둔 진행 중 세션인가(사람이 /tier 로 끄거나 켠 적이 없는 세션). */
const isSkippedOnly = () =>
  s.isFirstDone && !s.isAdopted && !s.autoModel && !s.autoEffort && Array.isArray(s.log) && s.log.length > 0 && s.log.every(r => r.kind === 'first-skip')

/** 세션 첫 질문: 모델과 강도를 함께 고른다. 이미 대화가 있는 세션(모드를 깔기 전 세션 등)은 모델을 건드리지 않는다. */
async function judgeFirst($, text) {
  s.isFirstDone = true
  const messages = await $.session.messages().catch(() => [])
  if (messages.some(m => m.role === 'assistant')) {
    // 모드가 처음부터 보지 못한 세션(깔기 전에 시작한 세션 등): 모델은 그대로 두고 강도만 이 질문부터 고른다.
    await adopt($)
    return s.autoEffort ? judgeNext($, text) : undefined
  }
  const appId = await $.session.model().catch(() => undefined)
  const app = keyOfId(appId)
  if (cfg.start.models !== 'any' && !cfg.start.models.includes(app)) {
    // 사람이 Fable·Haiku 를 골라 시작한 세션(또는 모델을 알 수 없는 세션)은 그 선택을 따른다.
    s.autoModel = false
    s.autoEffort = false
    if (app) say($, t().manualStartModel(labelOfId(appId)))
    return save($, { kind: 'manual-start', model: app ?? 'unknown' })
  }
  const t0 = await now($)
  const got = await judge($, FIRST_SYSTEM, `Models allowed: ${cfg.models.filter(isAllowed).join(', ')}\n\nFirst message:\n` + clip(text))
  const ms = (await now($)) - t0
  s.judged += 1
  if (got.fail) return save($, { kind: 'first-fail', why: got.fail, ms })
  const picked = typeof got.obj.model === 'string' ? got.obj.model.toLowerCase() : ''
  const model = fit(TIER.includes(picked) ? picked : null)
  const effort = isEffort(got.obj.effort) ? capEffort(got.obj.effort, model) : null
  const modelId = model ? await usableId($, model, appId) : null
  if (model && !modelId) {
    blocked.add(model)
    s.effort = namedEffort(text) ?? effort
    await save($, { kind: 'unavailable', model, effort: s.effort, ms })
    say($, t().unavailable(LABEL[model]))
    return
  }
  s.model = model
  s.modelId = modelId
  s.effort = namedEffort(text) ?? effort
  s.why = typeof got.obj.why === 'string' ? got.obj.why.slice(0, 40) : ''
  if (model) s.pendingNote = `model ${labelOfId(modelId)} (fixed) · effort ${s.effort ?? 'app'} — ${s.why}`
  await save($, { kind: 'first', model, effort: s.effort, why: s.why, ms, usage: got.usage })
}

/** 일이 지금 모델보다 커졌거나 강도를 올려도 막혀 있을 때: 대화가 짧으면 세션당 한 번 위 모델로 올린다. 올렸으면 true. */
async function upgrade($, want) {
  if (!s.autoModel || (s.upgrades ?? 0) >= UPGRADE_LIMIT) return false
  const usage = await $.session.usage().catch(() => undefined)
  const ctx = usage?.context?.tokens ?? last?.ctx ?? 0
  if (ctx > UPGRADE_MAX_CTX) {
    if (!s.isHinted) {
      s.isHinted = true
      await save($, { kind: 'up-hint', model: want, ctx })
      say($, t().upHint(LABEL[want], Math.round(ctx / 1000)))
    }
    return false
  }
  const modelId = await usableId($, want, s.appModel)
  if (!modelId) {
    blocked.add(want)
    await save($, { kind: 'unavailable', model: want })
    return false
  }
  s.model = want
  s.modelId = modelId
  s.upgrades = (s.upgrades ?? 0) + 1
  last = null
  await save($, { kind: 'up', model: want, ctx })
  trace($, `upgraded to ${labelOfId(modelId)} (once per session)`)
  return true
}

/** 둘째 질문부터: 강도를 다시 고르고, 막혔는지와 모델이 아직 맞는지 본다. Claude 에게만 덧붙일 한 줄이 있으면 돌려준다. */
async function judgeNext($, text) {
  const named = namedEffort(text)
  const messages = await $.session.messages().catch(() => [])
  const lastAnswer = [...messages].reverse().find(m => m.role === 'assistant' && m.text?.trim())?.text ?? ''
  if (!named && s.effort && isFollowUp(text) && !/[?？]/.test(lastAnswer.slice(-400))) return undefined // 짧은 답이라 그대로
  const lastUser = [...messages].reverse().find(m => m.role === 'user' && m.text?.trim())?.text ?? ''
  const cur = currentModel()
  const before = s.effort ?? 'medium'
  const question = [
    lastUser || lastAnswer ? `Recent conversation:\n${lastUser ? 'user: ' + lastUser.slice(0, 400) + '\n' : ''}${lastAnswer ? 'assistant: ' + lastAnswer.slice(-2000) : ''}` : '',
    `Session model: ${cur}, last effort: ${before}`,
    'Next message:\n' + clip(text),
  ].filter(Boolean).join('\n\n')
  const t0 = await now($)
  const got = await judge($, NEXT_SYSTEM, question)
  const ms = (await now($)) - t0
  s.judged += 1
  if (got.fail) {
    if (named) s.effort = named
    s.pauseUntil = (await now($)) + JUDGE_PAUSE_MS
    return save($, { kind: 'next-fail', why: got.fail, ms })
  }
  const v = got.obj
  const isStuck = v.stuck === true
  let effort = isEffort(v.effort) ? v.effort : before
  effort = capEffort(effort, 'none')
  let want = cur
  let isLowerOnUp = false
  if (isStuck) {
    // 가이드 순서: 확인 수단(아래 CHECK_FIRST) → 강도 한 칸 → 이미 high 면 모델 한 칸, 강도는 낮춰서 시작
    if (rank(before) < rank('high')) effort = EFFORTS[Math.max(rank(effort), rank(before) + 1)]
    else {
      effort = before
      const above = TIER.slice(tierOf(cur) + 1).find(isAllowed)
      if (above) {
        want = above
        isLowerOnUp = true
      }
    }
  }
  // 막힌 턴은 위의 순서만 따른다(강도와 모델을 한꺼번에 올리지 않는다). 일이 커졌는지는 막히지 않은 질문에서만 본다.
  if (!isStuck && TIER.includes(v.need) && isAllowed(v.need) && tierOf(v.need) > tierOf(want)) want = v.need
  if (named) effort = named
  s.why = typeof v.why === 'string' ? v.why.slice(0, 40) : ''
  const isUp = tierOf(want) > tierOf(cur) ? await upgrade($, want) : false
  if (isUp && isLowerOnUp && !named) effort = 'medium'
  s.effort = effort
  await save($, { kind: 'next', effort, stuck: isStuck, need: v.need, why: s.why, ms, usage: got.usage })
  if (before !== effort) trace($, `effort ${effort} — ${s.why}`)
  return isStuck ? CHECK_FIRST : undefined
}

async function onPrompt($, text) {
  await load($)
  s.isDeep = /ultrathink/i.test(text) // 엔진이 그 턴만 올리므로 강도를 건드리지 않는다
  if (isSkippedOnly()) await adopt($)
  if (!s.isFirstDone && s.autoModel) return judgeFirst($, text)
  if (s.autoEffort && !s.isDeep && !(s.pauseUntil > (await now($)))) return judgeNext($, text)
}

/** 입력창이 비어 있을 때만 명령을 채운다(쓰던 글은 건드리지 않는다). 채웠으면 true. */
async function fillCommand($, command) {
  try {
    const box = await within($, FILL_TIMEOUT_MS, $.prompt.read())
    if (box && typeof box.text === 'string' && box.text.trim() === '') {
      const got = await within($, FILL_TIMEOUT_MS, $.prompt.fill({ text: command }))
      return got?.isFilled === true
    }
  } catch {}
  return false
}

/**
 * 강도 칸 맞추기. 자동 강도가 켜졌는데 앱의 강도 칸이 기본값(medium)이 아닌 세션(예: 엑스트라로 쓰던 세션)이면
 * 세션당 한 번, 입력창에 `/effort <고른 강도>` 를 채워 사람이 Enter 로 칸을 맞추게 한다. 앱은 사람이 보낸 /effort 만 칸에 반영한다.
 * 강도는 질문마다 달라지므로 매번 권하지 않는다. 그 뒤로는 하단 상태 줄이 실제 강도를 보여 준다.
 */
async function offerEffort($, e, req) {
  // 터미널(백그라운드 작업 포함)에서 보낸 /effort 는 그 세션이 아니라 새 세션의 기본값으로 저장된다(2026-11-18 실측). 데스크톱 앱에서만 권한다.
  if (isRepl) return
  if (!s.autoEffort || s.isDeep || s.effortOffered || isOfferFresh) return
  if (typeof e.effort !== 'string' || typeof req.effort !== 'string' || e.effort === DEFAULTS.start.effort || e.effort === req.effort) return
  if (s.autoModel && s.model && !isSameId(e.model, s.modelId)) return // 모델 칸 맞추기가 먼저다
  s.effortOffered = req.effort
  const isFilled = await fillCommand($, '/effort ' + req.effort)
  effortOfferTail = isFilled ? t().enterEffort : t().fillEffort('/effort ' + req.effort)
  await save($, { kind: 'effort-offer', effort: req.effort, filled: isFilled })
}

/**
 * 모델 칸 맞추기. 데스크톱 앱의 모델 칸은 사람만 바꿀 수 있다(세션이 스스로 바꾸는 것은 앱이 막는다).
 * 앱은 입력창에서 보낸 `/model <모델 id>` 를 사람의 선택으로 받아 그 세션의 모델을 바꾼다.
 * 그래서 고른 모델이 모델 칸과 다르면 그 명령을 입력창에 채워 두고, 사람이 Enter 로 승인하게 한다.
 * 쓰던 글이 있으면 건드리지 않고 한 줄로만 알린다. 고른 모델마다 한 번만 권한다.
 */
async function offerLabel($, e) {
  // 터미널에서 보낸 /model 은 새 세션의 기본 모델로 저장된다(2026-11-16~18 실측 5회). 맞출 모델 칸도 없다. 데스크톱 앱에서만 권한다.
  if (isRepl) return
  if (!s.autoModel || !s.model || isSameId(e.model, s.modelId) || s.offered === s.model) return
  s.offered = s.model
  const command = '/model ' + s.modelId
  const isFilled = await fillCommand($, command)
  await save($, { kind: 'label-offer', model: s.model, filled: isFilled })
  isOfferFresh = isFilled // 안내는 하단 상태 줄이 한다(statusLine)
  trace($, `label-offer ${command} filled=${isFilled}`)
}

/** 요청이 나가기 직전: 사람이 앱에서 직접 바꿨는지 보고, 고른 모델·강도를 그 요청에만 입힌다. */
async function route($, e) {
  await load($)
  if (s.appModel === undefined) {
    s.appModel = e.model
    s.appEffort = e.effort
    if (!s.isAdopted && !s.isDeep && typeof e.effort === 'string' && cfg.start.effort !== 'any' && e.effort !== cfg.start.effort && (s.autoModel || s.autoEffort)) {
      // 시작 강도가 medium 이 아니면 사람이 일부러 고른 세션이다: 방금 고른 것을 버리고 앱 설정대로 간다.
      s.autoModel = false
      s.autoEffort = false
      s.pendingNote = undefined
      await save($, { kind: 'manual-start', effort: e.effort })
      say($, t().manualStartEffort(e.effort))
    } else {
      if (s.pendingNote) trace($, s.pendingNote)
      s.pendingNote = undefined
      await save($)
    }
  } else if (e.model !== s.appModel) {
    s.appModel = e.model
    s.appEffort = e.effort
    if (s.autoModel && s.model) {
      if (isSameId(e.model, s.modelId)) {
        // 사람이 모델 칸을 고른 모델로 맞췄다(채워 둔 /model 승인, 또는 메뉴에서 직접). 자동은 그대로 둔다.
        await save($, { kind: 'label-match', model: e.model })
        trace($, `model picker now ${labelOfId(s.modelId)}`)
      } else {
        s.autoModel = false
        await save($, { kind: 'manual-model', model: e.model })
        say($, t().manualModel)
      }
    }
  } else if (!s.isDeep && e.effort !== s.appEffort) {
    s.appEffort = e.effort
    if (s.autoEffort) {
      if (e.effort === s.effortOffered || e.effort === s.effort) {
        // 사람이 강도 칸을 고른 강도로 맞췄다(채워 둔 /effort 승인, 또는 메뉴에서 직접). 자동은 그대로 둔다.
        await save($, { kind: 'effort-match', effort: e.effort })
      } else {
        s.autoEffort = false
        await save($, { kind: 'manual-effort', effort: e.effort })
        say($, t().manualEffort)
      }
    }
  }
  const req = { ...e }
  if (s.autoModel && s.model && !isSameId(e.model, s.modelId)) req.model = s.modelId
  if (s.autoEffort && !s.isDeep && s.effort && typeof e.effort === 'string' && keyOfId(req.model)) req.effort = s.effort
  return req
}

/** 응답 뒤: 강도를 바꾼 직후 캐시가 깨졌는지 본다(모델이 같을 때만). */
async function watchCache($, req, result) {
  const u = result?.usage
  if (!u) return
  const read = u.cache_read_input_tokens ?? 0
  const ctx = (u.input_tokens ?? 0) + read + (u.cache_creation_input_tokens ?? 0)
  const at = await now($)
  if (last && req.model === last.model && req.effort !== last.effort && last.ctx > MISS_MIN_CTX && at - last.at < CACHE_TTL_MS && read < last.ctx * MISS_RATIO) {
    s.misses += 1
    if (s.misses >= MISS_LIMIT && s.autoEffort) {
      s.autoEffort = false
      say($, t().cacheOff)
    }
    await save($, { kind: 'cache-miss', model: req.model, read, before: last.ctx })
  }
  last = { model: req.model, effort: req.effort, ctx, at }
}

/**
 * 입력창 옆 상태 줄에 띄울 글. 데스크톱 앱의 모델 칸은 앱이 가진 기록이라 세션이 스스로 바꿀 수 없다(앱이 일부러 막는다).
 * 그래서 이 요청에 실제로 보내는 모델·강도를 여기에 적는다. 자동이 둘 다 꺼지면 지운다.
 */
function statusLine(e, req) {
  if (!s) return undefined
  if (!s.autoModel && !s.autoEffort) return notice // 자동이 꺼진 세션은 알림이 있을 때만 한 턴 보여 준다
  const sent = keyOfId(req.model)
  const app = keyOfId(e.model)
  const effort = s.isDeep ? 'ultrathink' : typeof req.effort === 'string' ? req.effort : undefined
  let tail = ''
  if (notice) tail = ' · ' + notice
  else if (!isRepl && sent && app && !isSameId(e.model, baseId(req.model))) tail = isOfferFresh ? t().enterModel : t().fillModel('/model ' + baseId(req.model))
  else tail = effortOfferTail
  return t().status(labelOfId(req.model) ?? req.model, effort) + tail
}

async function show($, text) {
  if (text === shown) return
  shown = text
  try {
    await $.ui.status(text)
  } catch {}
}

function statusText() {
  if (cfg && !cfg.enabled) return t().disabled
  if (!s) return t().none
  const model = s.autoModel ? (s.model ? t().fixed(labelOfId(s.modelId)) : t().asApp) : t().autoOff
  const effort = s.autoEffort ? (s.effort ?? t().asApp) : t().autoOff
  return t().summary(model, effort, s.why, s.judged, s.appModel ?? '?', s.appEffort ?? '?')
}

export function register(on) {
  on('session.start', async ($, e, next) => {
    const result = await next(e)
    // 사람이 보지 않는 세션(예약 실행, claude -p)은 건드리지 않는다. AUTO_TIER_FORCE=1 은 시험용이다.
    isRepl = e.isInteractive === true
    isForced = (await $.env.get('AUTO_TIER_FORCE').catch(() => undefined)) === '1'
    // 스크립트가 띄우는 claude -p(배치 스크립트 등)는 후보가 아니다. 그런 실행은 저장소에 아무것도 쓰지 않는다.
    const isCandidate = isRepl || isForced || (await host($).then(h => h.isDesktop).catch(() => false))
    if (isCandidate) await diag($, 'start', { surface: e.surface ?? null }).catch(() => undefined)
    try {
      await loadConfig($)
      await $.command.register({ name: 'tier', description: t().cmdDesc, argumentHint: '[off|on|setup]' })
    } catch {}
    return result
  })

  on('session.attach', async ($, e, next) => {
    hasSurface = true
    return next(e)
  })

  on('session.end', async ($, e, next) => {
    s = null // /clear·/resume 뒤에는 새 세션 id 로 다시 읽는다
    last = null
    await show($, undefined)
    return next(e)
  })

  on('prompt.submit', async ($, e, next) => {
    isHumanTurn = false
    if (e.isMeta || e.command) return next(e)
    notice = undefined
    isOfferFresh = false
    effortOfferTail = ''
    // 사람이나 앱이 보낸 질문만 본다. 예약 작업이 스스로 보낸 질문, 다른 세션의 전달, 백그라운드 알림은 건드리지 않는다.
    const origin = e.origin?.kind
    if (origin && NOT_HUMAN_ORIGINS.includes(origin)) return next(e)
    isActive = await isHumanNow($).catch(() => false)
    if (isActive) {
      const hasConfig = cfg?.isSaved || (await loadConfig($))
      if (hasConfig && cfg) cfg.isSaved = true
      if (!hasConfig && !isSetupAsked && (await setup($))) cfg.isSaved = true
      if (!cfg.enabled) isActive = false
    }
    if (isActive && !isFirstPromptSeen) {
      isFirstPromptSeen = true
      await diag($, 'prompt', { isActive, origin }).catch(() => undefined)
    }
    if (!isActive) return next(e)
    // 앱이 스스로 넣는 알림(다른 세션 소식 등)은 출처가 sdk 다. 앱이 띄운 세션의 첫 지시문도 sdk 라서
    // 첫 질문까지만 보고, 그 뒤에 오는 sdk 는 건드리지 않는다(사람이 입력창에서 보낸 질문은 composer).
    if (origin === 'sdk' && !isForced) {
      await load($).catch(() => undefined)
      if (s && s.isFirstDone) return next(e)
    }
    isHumanTurn = true
    const extra = await onPrompt($, e.text ?? '').catch(() => undefined)
    return typeof extra === 'string' ? next({ ...e, context: [...(e.context ?? []), extra] }) : next(e)
  })

  on('turn.step', async function* ($, e, next) {
    if (!isActive || e.agentId !== undefined) return yield* next(e)
    const req = await route($, e).catch(() => e)
    $.ui.log('step ' + e.index + ' app=' + e.model + '/' + e.effort + ' sent=' + req.model + '/' + req.effort, { to: 'debug' })
    if (isHumanTurn) {
      await offerLabel($, e).catch(() => undefined)
      await offerEffort($, e, req).catch(() => undefined)
    }
    await show($, statusLine(e, req))
    const result = yield* next(req)
    if (req.model !== e.model && (!result || (result.usage == null && !result.answer && !(result.toolUses ?? []).length))) {
      s.autoModel = false
      await save($, { kind: 'model-fail', model: req.model }).catch(() => undefined)
      say($, t().modelFail)
      await show($, statusLine(e, e))
      return yield* next(e)
    }
    await watchCache($, req, result).catch(() => undefined)
    return result
  })

  on('prompt.compose', async ($, e, next) => {
    const result = await next(e)
    if (!cfg || !cfg.enabled) return result
    const lang = cfg.lang === 'en' ? 'en' : 'ko'
    if (!(e.tools ?? []).includes('Agent')) return result // 서브에이전트 요청에는 붙이지 않는다
    const parts = []
    if (cfg.rules) parts.push(RULES[lang])
    if (cfg.note) parts.push(NOTE_HEAD[lang] + '\n' + cfg.note)
    if (!parts.length) return result
    return { ...result, sections: [...result.sections, { id: 'auto-tier:rules', text: parts.join('\n\n'), scope: 'session' }] }
  })

  // 정의가 없는 서브에이전트(general-purpose, 종류를 안 적은 호출)는 엔진이 앱의 세션 모델을 물려준다. 고른 모델이 따로 있으면 그 모델을 물려받게 한다.
  // 정의 파일에 모델이 있는 에이전트(Explore·worker·fable-senior 등)는 건드리지 않는다: 호출에 모델이 없으면 이 이벤트의 model 은 비어 있고
  // 정의의 모델은 엔진이 뒤에 입히므로, 여기서 넣으면 정의를 덮어쓴다(2026-11-18 실측: Explore 16회·fable-senior 2회가 세션 모델로 돌았다).
  on('agent.spawn', async ($, e, next) => {
    const isPlain = e.subagentType === undefined || e.subagentType === 'general-purpose'
    if (!isActive || !isPlain || e.model !== undefined || e.resume) return next(e)
    await load($).catch(() => undefined)
    const model = s && s.autoModel && s.model ? s.modelId : undefined
    return model ? next({ ...e, model }) : next(e)
  })

  on('command.run', { command: 'tier' }, async ($, e) => {
    await load($)
    const arg = (e.args ?? '').trim().toLowerCase()
    if (arg === 'setup') {
      isSetupAsked = false
      const isDone = await setup($)
      s = null
      if (isDone) cfg.isSaved = true
      return { text: cfg.enabled ? t().setupDone(t().cfgSummary(cfg)) : t().setupOff }
    }
    if (cfg && !cfg.enabled) return { text: t().disabled }
    if (arg === 'off') {
      s.autoModel = false
      s.autoEffort = false
      await save($, { kind: 'off' })
      await show($, undefined)
      return { text: t().offDone }
    }
    if (arg === 'on') {
      s.autoEffort = true
      s.effortOffered = undefined
      await save($, { kind: 'on' })
      await show($, t().onStatus)
      return { text: t().onDone }
    }
    return { text: statusText() }
  })
}
