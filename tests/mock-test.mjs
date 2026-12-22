// auto-tier 모의 시험: 엔진 없이 register.js 의 훅을 가짜 `$` 로 돌려 본다.
// 실행: node tests/mock-test.mjs hooks/register.js
// 2026-11-18 1주 점검에서 찾은 결함 3개(서브에이전트 모델 덮어쓰기, 터미널에서 /model·/effort 채우기, 모르는 모델의 자동 강도)와
// 그대로여야 하는 동작(데스크톱 채우기, 알림·예약 출처 거르기, Fable 시작 세션)을 함께 본다.
import { copyFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const src = process.argv[2]
if (!src) throw new Error('usage: node mock-test.mjs <register.js>')
const dir = mkdtempSync(join(tmpdir(), 'auto-tier-test-'))
let seq = 0

/** 시나리오마다 모듈을 새로 읽는다(모듈 안의 세션 상태를 비우려고). */
async function boot(cfg) {
  const file = join(dir, `register-${++seq}.mjs`)
  copyFileSync(src, file)
  const mod = await import(pathToFileURL(file).href)
  const hooks = {}
  mod.register((name, a, b) => { hooks[name] = b ?? a })
  const store = cfg.config === null ? {} : { config: { v: 1, lang: 'ko', ...(cfg.config ?? {}) } }
  if (cfg.saved) store['s:sid-1'] = cfg.saved
  const calls = { fill: [], status: [], judge: [], check: [], asked: [], toast: [], prompts: [], setup: [], run: [] }
  const answers = [...(cfg.answers ?? [])]
  let t = 1_700_000_000_000
  const $ = {
    clock: { now: async () => (t += 10), sleep: () => new Promise(() => {}) },
    model: {
      complete: async req => {
        if (!req.system) { calls.check.push(req.model); return (cfg.unavailable ?? []).some(m => req.model.startsWith(m)) ? { isAnswered: false, reason: 'not-available' } : { isAnswered: true, text: 'ok' } }
        if (req.system.startsWith('You turn a user')) { calls.setup.push(req.prompt); return cfg.setupReply ? { isAnswered: true, text: JSON.stringify(cfg.setupReply) } : { isAnswered: false, reason: 'api-error' } }
        calls.judge.push(req.system.slice(0, 30))
        calls.prompts.push(req.prompt)
        const obj = req.system.startsWith('You route the first') ? cfg.first : cfg.next
        return { isAnswered: true, text: JSON.stringify(obj), usage: { input_tokens: 1, output_tokens: 1 } }
      },
    },
    env: { get: async name => cfg.env[name] },
    session: {
      id: async () => 'sid-1',
      model: async () => cfg.appModel,
      messages: async () => cfg.messages ?? [],
      surfaces: async () => cfg.surfaces ?? [],
      usage: async () => ({ context: { tokens: cfg.ctx ?? 1000 } }),
    },
    store: { get: async k => store[k], set: async (k, v) => { store[k] = JSON.parse(JSON.stringify(v)) } },
    ui: {
      log: () => {},
      status: async text => { calls.status.push(text) },
      toast: text => { calls.toast.push(text) },
      ask: async (q, o) => {
        calls.asked.push(q)
        const a = answers.shift()
        if (a === undefined) throw new Error('dismissed')
        return a
      },
    },
    prompt: { read: async () => ({ text: '' }), fill: async ({ text }) => { calls.fill.push(text); return { isFilled: true } } },
    command: { register: async () => {} },
    process: { run: async argv => { calls.run.push(argv.join(' ')); if (cfg.noGh) throw new Error('no gh'); return { exitCode: 0, stdout: '', stderr: '' } } },
  }
  await hooks['session.start']($, { isInteractive: cfg.isInteractive, surface: null }, async () => ({}))
  const api = {
    calls, store,
    kinds: () => (store['s:sid-1']?.log ?? []).map(r => r.kind),
    prompt: (text, origin = 'composer') => hooks['prompt.submit']($, { text, origin: { kind: origin } }, async e => e),
    step: async e => {
      const sent = []
      const gen = hooks['turn.step']($, e, async function* (req) {
        sent.push(req)
        return { usage: { input_tokens: 10, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }, answer: 'ok', toolUses: [] }
      })
      let r = await gen.next()
      while (!r.done) r = await gen.next()
      return sent[0]
    },
    spawn: e => hooks['agent.spawn']($, e, async x => x),
    compose: tools => hooks['prompt.compose']($, { tools }, async () => ({ sections: [{ id: 'intro', text: 'x', scope: 'shared' }] })),
    command: args => hooks['command.run']($, { args }),
  }
  return api
}

const DESKTOP = { isInteractive: false, env: { CLAUDE_CODE_ENTRYPOINT: 'claude-desktop' } }
const TERMINAL = { isInteractive: true, env: { CLAUDE_CODE_ENTRYPOINT: 'cli', CLAUDE_CODE_SESSION_ID: 'sid-1' }, surfaces: ['terminal'] }
const OPUS = { model: 'opus', effort: 'medium', why: '시험' }
const LOW = { effort: 'low', stuck: false, need: 'same', why: '시험' }
const TALK = [{ role: 'user', text: '앞선 질문' }, { role: 'assistant', text: '앞선 답' }]

const results = []
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  results.push(ok)
  console.log(`${ok ? '통과' : '실패'}  ${name}${ok ? '' : `\n        기대 ${JSON.stringify(want)}\n        실제 ${JSON.stringify(got)}`}`)
}

// 1. 데스크톱 새 세션: 앱은 Sonnet 5.6 로 시작, 판정은 Opus. 서브에이전트 모델 처리.
{
  const a = await boot({ ...DESKTOP, appModel: 'claude-sonnet-5-6', first: OPUS, next: LOW })
  await a.prompt('열린 범위의 설계 논의')
  const req = await a.step({ index: 0, model: 'claude-sonnet-5-6', effort: 'medium' })
  check('데스크톱: 고른 모델(Opus)로 요청이 나간다', req.model, 'claude-opus-5-6')
  check('데스크톱: 입력창에 /model 을 채운다(기존 동작 유지)', a.calls.fill, ['/model claude-opus-5-6'])
  check('결함1: Explore(정의에 모델 있음)는 모델을 넣지 않는다', (await a.spawn({ subagentType: 'Explore', model: undefined })).model, undefined)
  check('결함1: fable-senior 도 넣지 않는다', (await a.spawn({ subagentType: 'fable-senior', model: undefined })).model, undefined)
  check('결함1: worker 도 넣지 않는다', (await a.spawn({ subagentType: 'worker', model: undefined })).model, undefined)
  check('general-purpose 는 고른 모델을 물려받는다', (await a.spawn({ subagentType: 'general-purpose', model: undefined })).model, 'claude-opus-5-6')
  check('종류를 안 적은 호출도 고른 모델을 물려받는다', (await a.spawn({ model: undefined })).model, 'claude-opus-5-6')
  check('호출에 모델을 적었으면 그대로 둔다', (await a.spawn({ subagentType: 'general-purpose', model: 'haiku' })).model, 'haiku')
  check('이어 하기(resume)는 건드리지 않는다', (await a.spawn({ subagentType: 'general-purpose', model: undefined, resume: 'x' })).model, undefined)
}

// 2. 터미널 새 세션: 요청은 고른 모델로 나가되, /model 을 채우거나 권하지 않는다(터미널에서는 전역 기본값으로 저장되므로).
{
  const a = await boot({ ...TERMINAL, appModel: 'claude-sonnet-5-6', first: OPUS, next: LOW })
  await a.prompt('열린 범위의 설계 논의')
  const req = await a.step({ index: 0, model: 'claude-sonnet-5-6', effort: 'medium' })
  check('터미널: 고른 모델(Opus)로 요청이 나간다', req.model, 'claude-opus-5-6')
  check('결함2: 터미널에서는 /model 을 채우지 않는다', a.calls.fill, [])
  check('결함2: 터미널 상태 줄에 /model 안내가 없다', a.calls.status.some(t => /\/model|Enter/.test(t ?? '')), false)
  check('터미널: 상태 줄은 실제 모델을 보여 준다', a.calls.status.some(t => (t ?? '').startsWith('실제 모델 Opus 5.6')), true)
}

// 3. 터미널, 진행 중이던 Fable 세션(강도 칸 xhigh): 자동 강도는 돌되 /effort 를 채우지 않는다.
{
  const a = await boot({ ...TERMINAL, appModel: 'claude-fable-5-2', messages: TALK, first: OPUS, next: LOW })
  await a.prompt('고마워, 이어서 간단히 정리만 해 줘')
  const req = await a.step({ index: 0, model: 'claude-fable-5-2', effort: 'xhigh' })
  check('터미널 진행 중 세션: 모델은 그대로', req.model, 'claude-fable-5-2')
  check('터미널 진행 중 세션: 자동 강도는 적용된다', req.effort, 'low')
  check('결함2: 터미널에서는 /effort 를 채우지 않는다', a.calls.fill, [])
  check('결함2: 터미널 상태 줄에 /effort 안내가 없다', a.calls.status.some(t => /\/effort|Enter/.test(t ?? '')), false)
}

// 4. 데스크톱, 진행 중이던 Fable 세션: 기존대로 /effort 를 채운다.
{
  const a = await boot({ ...DESKTOP, appModel: 'claude-fable-5-2', messages: TALK, first: OPUS, next: LOW })
  await a.prompt('고마워, 이어서 간단히 정리만 해 줘')
  const req = await a.step({ index: 0, model: 'claude-fable-5-2', effort: 'xhigh' })
  check('데스크톱 진행 중 세션: 자동 강도 적용', req.effort, 'low')
  check('데스크톱 진행 중 세션: /effort 를 채운다(기존 동작 유지)', a.calls.fill, ['/effort low'])
}

// 5. 모르는 모델(Opus 4.6)로 진행 중이던 세션: 강도를 바꾸면 캐시가 깨지므로 손대지 않는다.
{
  const a = await boot({ ...DESKTOP, appModel: 'claude-opus-4-6', messages: TALK, first: OPUS, next: LOW })
  await a.prompt('이어서 해 줘, 간단히')
  const req = await a.step({ index: 0, model: 'claude-opus-4-6', effort: 'high' })
  check('결함3: 모르는 모델은 모델을 바꾸지 않는다', req.model, 'claude-opus-4-6')
  check('결함3: 모르는 모델은 강도를 바꾸지 않는다', req.effort, 'high')
  check('결함3: 모르는 모델에서는 강도 판정을 부르지 않는다', a.calls.judge.length, 0)
}

// 6. 아는 모델로 시작했다가 사람이 모르는 모델로 바꾼 세션: 그 뒤로 강도를 바꾸지 않는다.
{
  const a = await boot({ ...DESKTOP, appModel: 'claude-opus-5-6', first: OPUS, next: LOW })
  await a.prompt('열린 범위의 설계 논의')
  await a.step({ index: 0, model: 'claude-opus-5-6', effort: 'medium' })
  await a.prompt('고마워, 간단히 정리해 줘')
  const req = await a.step({ index: 0, model: 'claude-opus-4-8', effort: 'medium' })
  check('사람이 모르는 모델로 바꾸면 자동 모델이 꺼진다', a.kinds().includes('manual-model'), true)
  check('결함3: 바꾼 뒤에는 강도를 덮어쓰지 않는다', req.effort, 'medium')
}

// 7. 그대로여야 하는 것: 알림·예약 출처는 판정하지 않는다.
for (const origin of ['task-notification', 'scheduled-trigger', 'peer']) {
  const a = await boot({ ...DESKTOP, appModel: 'claude-opus-5-6', first: OPUS, next: LOW })
  await a.prompt('백그라운드 작업이 끝났습니다', origin)
  const req = await a.step({ index: 0, model: 'claude-opus-5-6', effort: 'medium' })
  check(`출처 ${origin}: 판정하지 않는다`, a.calls.judge.length, 0)
  check(`출처 ${origin}: 요청을 바꾸지 않는다`, [req.model, req.effort], ['claude-opus-5-6', 'medium'])
}

// 8. 그대로여야 하는 것: Fable 로 시작한 새 세션은 건드리지 않는다.
{
  const a = await boot({ ...DESKTOP, appModel: 'claude-fable-5-2', first: OPUS, next: LOW })
  await a.prompt('대형 리팩터링을 시작하자')
  const req = await a.step({ index: 0, model: 'claude-fable-5-2', effort: 'xhigh' })
  check('Fable 시작 세션: manual-start 로 남는다', a.kinds(), ['manual-start'])
  check('Fable 시작 세션: 요청을 바꾸지 않는다', [req.model, req.effort], ['claude-fable-5-2', 'xhigh'])
}

// 9. 그대로여야 하는 것: 사람이 안 보는 실행(claude -p, 세션 셸에서 띄운 것)은 건드리지 않는다.
{
  const a = await boot({ isInteractive: false, env: { CLAUDE_CODE_ENTRYPOINT: 'claude-desktop', CLAUDE_CODE_SESSION_ID: 'other-session' }, appModel: 'claude-opus-5-6', first: OPUS, next: LOW })
  await a.prompt('문항을 생성해', 'sdk')
  const req = await a.step({ index: 0, model: 'claude-opus-5-6', effort: 'medium' })
  check('claude -p: 판정하지 않는다', a.calls.judge.length, 0)
  check('claude -p: 저장소에 세션 상태를 쓰지 않는다', Object.keys(a.store).filter(k => k.startsWith('s:')), [])
  check('claude -p: 요청을 바꾸지 않는다', [req.model, req.effort], ['claude-opus-5-6', 'medium'])
}

// 첫 실행 인터뷰
const D1 = '기본 세팅으로 시작 (추천)', ADJ = '하나씩 조절하기', OFF = '쓰지 않기', STAR = '별 누르기 (추천)', NO = '괜찮아요'
{
  const a = await boot({ ...DESKTOP, appModel: 'claude-opus-5-6', first: OPUS, next: LOW, config: null, answers: ['한국어', D1, STAR] })
  await a.prompt('설계 논의')
  const req = await a.step({ index: 0, model: 'claude-opus-5-6', effort: 'medium' })
  check('인터뷰: 설정이 없으면 묻는다(언어·시작·별)', a.calls.asked.length, 3)
  check('인터뷰 기본: 이 맥과 같은 값이 저장된다', [a.store.config?.autoModel, a.store.config?.autoEffort, a.store.config?.models, a.store.config?.maxEffort, a.store.config?.rules],
    [true, true, ['haiku', 'sonnet', 'opus', 'fable'], 'xhigh', true])
  check('인터뷰 기본: 바로 판정해 적용된다', req.model, 'claude-opus-5-6')
  check('별 누르기: gh 로 저장소에 별을 단다', a.calls.run, ['gh api -X PUT /user/starred/TRIDENT-KR/auto-tier --silent'])
  check('별 누르기: 알림에 고맙다는 말', a.calls.toast.some(x => x.includes('별 고마워요')), true)
  const sec = (await a.compose(['Agent', 'Read'])).sections
  check('인터뷰 기본: 위임 규칙이 붙는다', sec.map(x => x.id), ['intro', 'auto-tier:rules'])
  check('위임 규칙: fable-senior 를 가리킨다', sec[1].text.includes('auto-tier:fable-senior'), true)
  check('위임 규칙: 에이전트를 못 부르는 요청에는 안 붙는다', (await a.compose(['Read'])).sections.length, 1)
  await a.prompt('다음 질문')
  check('인터뷰: 한 번 답하면 다시 묻지 않는다', a.calls.asked.length, 3)
}
{
  const a = await boot({ ...DESKTOP, appModel: 'claude-opus-5-6', first: OPUS, next: LOW, config: null, noGh: true, answers: ['한국어', D1, STAR] })
  await a.prompt('질문')
  check('별 누르기: gh 가 없으면 링크를 알려 준다', a.calls.toast.some(x => x.includes('https://github.com/TRIDENT-KR/auto-tier')), true)
}
{
  const a = await boot({ ...DESKTOP, appModel: 'claude-opus-5-6', first: OPUS, next: LOW, config: null, answers: ['English', "Don't use it"] })
  await a.prompt('hello')
  const req = await a.step({ index: 0, model: 'claude-opus-5-6', effort: 'medium' })
  check('인터뷰 끄기: 저장된다', a.store.config?.enabled, false)
  check('인터뷰 끄기: 별은 묻지 않는다', a.calls.asked.length, 2)
  check('인터뷰 끄기: 판정하지 않는다', a.calls.judge.length, 0)
  check('인터뷰 끄기: 요청을 바꾸지 않는다', [req.model, req.effort], ['claude-opus-5-6', 'medium'])
  check('인터뷰 끄기: 위임 규칙도 없다', (await a.compose(['Agent'])).sections.length, 1)
  check('인터뷰 끄기: /tier 는 영어로 안내한다', (await a.command('')).text.startsWith('auto-tier is off'), true)
}
{
  const a = await boot({ ...DESKTOP, appModel: 'claude-opus-5-6', first: OPUS, next: LOW, config: null, answers: [] })
  await a.prompt('질문')
  const req = await a.step({ index: 0, model: 'claude-opus-5-6', effort: 'medium' })
  check('인터뷰 닫음: 저장하지 않는다', a.store.config, undefined)
  check('인터뷰 닫음: 이번 세션은 기본값으로 돈다', req.model, 'claude-opus-5-6')
}
{
  const a = await boot({ ...DESKTOP, appModel: 'claude-fable-5-2', next: LOW, config: null,
    answers: ['한국어', ADJ, '강도만', 'high 까지', '모든 새 세션', '끄기, 내 CLAUDE.md 규칙을 쓴다', NO] })
  await a.prompt('질문')
  const req = await a.step({ index: 0, model: 'claude-fable-5-2', effort: 'xhigh' })
  check('하나씩 조절: 강도만 자동', [a.store.config?.autoModel, a.store.config?.autoEffort], [false, true])
  check('하나씩 조절: 모든 새 세션', a.store.config?.start, { models: 'any', effort: 'any' })
  check('하나씩 조절: Fable·xhigh 세션도 맡아 강도를 고른다', [req.model, req.effort], ['claude-fable-5-2', 'low'])
  check('하나씩 조절: 규칙을 끄면 안 붙는다', (await a.compose(['Agent'])).sections.length, 1)
  check('별 괜찮아요: 누르지 않는다', a.calls.run, [])
}
{
  // 기타 칸: Claude 가 해석해 설정과 메모로 옮긴다
  const a = await boot({ ...DESKTOP, appModel: 'claude-opus-5-6', first: OPUS, next: LOW, config: null,
    setupReply: { models: ['sonnet', 'opus'], maxEffort: 'high', note: '리뷰는 항상 fable-senior 에게 맡긴다' },
    answers: ['한국어', 'Fable 은 빼고 강도는 high 까지만, 리뷰는 항상 시니어한테', NO] })
  await a.prompt('질문')
  check('기타 칸: 해석을 부른다', a.calls.setup.length, 1)
  check('기타 칸: 모델·상한이 바뀐다', [a.store.config?.models, a.store.config?.maxEffort], [['sonnet', 'opus'], 'high'])
  check('기타 칸: 설정 밖의 바람은 메모로 붙는다', (await a.compose(['Agent'])).sections[1].text.includes('리뷰는 항상 fable-senior 에게 맡긴다'), true)
}
{
  const a = await boot({ ...DESKTOP, appModel: 'claude-opus-5-6', first: OPUS, next: LOW, config: null,
    answers: ['한국어', '테스트는 꼭 worker 에게', NO] })
  await a.prompt('질문')
  check('기타 칸: 해석이 실패하면 글을 그대로 메모로', a.store.config?.note, '테스트는 꼭 worker 에게')
  check('기타 칸: 나머지는 기본값', a.store.config?.models, ['haiku', 'sonnet', 'opus', 'fable'])
}
{
  const a = await boot({ ...DESKTOP, appModel: 'claude-opus-5-6', first: { model: 'fable', effort: 'xhigh', why: 't' }, next: LOW,
    config: { models: ['sonnet', 'opus'] } })
  await a.prompt('큰 리팩터링')
  const req = await a.step({ index: 0, model: 'claude-opus-5-6', effort: 'medium' })
  check('허용 모델: 없는 모델은 가까운 모델로', req.model, 'claude-opus-5-6')
  check('허용 모델: xhigh 는 Fable 아니면 high', req.effort, 'high')
  check('허용 모델: 판정에 허용 목록을 알린다', a.calls.prompts[0].startsWith('Models allowed: sonnet, opus'), true)
}
{
  const a = await boot({ ...DESKTOP, appModel: 'claude-sonnet-5-6', first: OPUS, next: LOW, config: { lang: 'en' } })
  await a.prompt('design talk')
  await a.step({ index: 0, model: 'claude-sonnet-5-6', effort: 'medium' })
  check('영어: 상태 줄이 영어', a.calls.status.some(t => (t ?? '').startsWith('Model Opus 5.6')), true)
}
{
  const a = await boot({ ...DESKTOP, appModel: 'claude-opus-5-6', first: OPUS, next: LOW, answers: ['한국어', OFF] })
  await a.prompt('질문')
  check('/tier setup: 다시 물어 바꾼다', (await a.command('setup')).text.includes('/tier setup'), true)
  check('/tier setup: 꺼짐이 저장된다', a.store.config?.enabled, false)
}

// 못 쓰는 모델: 한 번 막히면 후보에서 빠지고, 다시 확인하지 않으며, 안내 줄도 없다.
{
  const cfg = { ...DESKTOP, appModel: 'claude-opus-5-6', first: OPUS, next: { effort: 'medium', stuck: false, need: 'fable', why: '시험' }, unavailable: ['claude-fable'] }
  const a = await boot(cfg)
  await a.prompt('첫 질문입니다 길게 적습니다')
  cfg.messages = TALK
  await a.prompt('이어서 아주 큰 설계 변경을 해야 하니 자세히 봐 주세요')
  await a.prompt('그리고 또 다른 큰 설계 변경도 같이 봐 주세요 부탁합니다')
  const req = await a.step({ index: 0, model: 'claude-opus-5-6', effort: 'medium' })
  check('못 쓰는 모델: Fable 확인은 한 번만 한다', a.calls.check.filter(m => m.startsWith('claude-fable')).length, 1)
  check('못 쓰는 모델: 요청은 Opus 로 나간다', req.model, 'claude-opus-5-6')
  check('못 쓰는 모델: "쓸 수 없음" 안내 줄이 없다', a.calls.status.some(t => /쓸 수 없음|cannot use/.test(t ?? '')), false)
  check('못 쓰는 모델: 기록에는 남는다', a.kinds().includes('unavailable'), true)
}
{
  const cfg = { ...DESKTOP, appModel: 'claude-opus-5-6', first: { model: 'fable', effort: 'high', why: 't' }, next: LOW, unavailable: ['claude-fable'] }
  const a = await boot(cfg)
  await a.prompt('큰 리팩터링을 시작합니다')
  cfg.messages = TALK
  cfg.next = { effort: 'medium', stuck: false, need: 'fable', why: '시험' }
  await a.prompt('이어서 아주 큰 설계 변경을 해야 하니 자세히 봐 주세요')
  check('첫 판정에서 막힌 모델은 다음 턴에 다시 확인하지 않는다', a.calls.check.filter(m => m.startsWith('claude-fable')).length, 1)
}

// 앞 세대(5.5)가 남아 있는 곳: 앱의 모델 칸, 진행 중이던 세션, 5.6 을 못 쓰는 계정.
{
  const a = await boot({ ...DESKTOP, appModel: 'claude-opus-5-5', first: OPUS, next: LOW })
  await a.prompt('열린 범위의 설계 논의')
  const req = await a.step({ index: 0, model: 'claude-opus-5-5', effort: 'medium' })
  check('앞 세대 모델 칸: 자동이 꺼지지 않고 새 세대로 나간다', req.model, 'claude-opus-5-6')
  check('앞 세대 모델 칸: 새 세대를 쓸 수 있는지 먼저 확인한다', a.calls.check, ['claude-opus-5-6'])
  check('앞 세대 모델 칸: 새 세대로 맞추는 /model 을 채운다', a.calls.fill, ['/model claude-opus-5-6'])
  await a.step({ index: 0, model: 'claude-opus-5-6', effort: 'medium' })
  check('모델 칸을 새 세대로 맞추면 자동이 유지된다', a.kinds().includes('label-match'), true)
  await a.step({ index: 0, model: 'claude-opus-5-5', effort: 'medium' })
  check('사람이 앞 세대로 되돌리면 그 선택을 따른다', a.kinds().includes('manual-model'), true)
}
{
  const a = await boot({ ...DESKTOP, appModel: 'claude-sonnet-5-5', first: OPUS, next: LOW, unavailable: ['claude-opus-5-6'] })
  await a.prompt('열린 범위의 설계 논의')
  const req = await a.step({ index: 0, model: 'claude-sonnet-5-5', effort: 'medium' })
  check('새 세대를 못 쓰는 계정: 앞 세대로 나간다', req.model, 'claude-opus-5-5')
  check('새 세대를 못 쓰는 계정: 상태 줄도 앞 세대 이름', a.calls.status.some(t => (t ?? '').startsWith('실제 모델 Opus 5.5')), true)
  check('새 세대를 못 쓰는 계정: 서브에이전트도 앞 세대', (await a.spawn({ model: undefined })).model, 'claude-opus-5-5')
}
{
  const a = await boot({ ...DESKTOP, appModel: 'claude-opus-5-5[1m]', messages: TALK, first: OPUS, next: LOW })
  await a.prompt('고마워, 이어서 간단히 정리만 해 줘')
  const req = await a.step({ index: 0, model: 'claude-opus-5-5[1m]', effort: 'medium' })
  check('앞 세대로 진행 중이던 세션: 모델은 그대로', req.model, 'claude-opus-5-5[1m]')
  check('앞 세대로 진행 중이던 세션: 자동 강도는 적용된다', req.effort, 'low')
}
{
  const saved = { id: 'sid-1', model: 'opus', effort: 'medium', why: '', isFirstDone: true, autoModel: true, autoEffort: true, isHinted: false, upgrades: 0, misses: 0, judged: 1, appModel: 'claude-sonnet-5-5', appEffort: 'medium', log: [] }
  const a = await boot({ ...DESKTOP, appModel: 'claude-sonnet-5-5', messages: TALK, first: OPUS, next: LOW, saved })
  await a.prompt('고마워, 이어서 간단히 정리만 해 줘')
  const req = await a.step({ index: 0, model: 'claude-sonnet-5-5', effort: 'medium' })
  check('0.3.1 에서 시작한 세션: 고르던 앞 세대를 이어 쓴다', req.model, 'claude-opus-5-5')
}

const failed = results.filter(ok => !ok).length
console.log(`\n합계: ${results.length}개 중 통과 ${results.length - failed} · 실패 ${failed}`)
process.exit(failed ? 1 : 0)
