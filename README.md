# auto-tier

[한국어](#한국어) · [English](#english)

**아낄 곳에서 아끼고, 쓸 곳에서 쓴다.**

"고마워" 한마디에 최상위 모델이 깊게 고민할 필요는 없습니다. 반대로 원인을 모르는 버그나 아키텍처 설계를 가벼운 모델에 맡기면 몇 번을 다시 시켜도 제자리입니다. 둘 다 토큰을 버리는 일입니다.

auto-tier는 Claude Code가 일의 크기를 보고 **어려운 작업에는 강한 모델과 높은 effort를, 쉬운 작업에는 가벼운 모델과 낮은 effort를** 쓰게 합니다. 목표는 하나, **같은 품질을 더 적은 토큰으로** 내는 것입니다.

- 세션 첫 질문에서 모델을 한 번 고르고, 그 뒤로는 질문마다 effort만 다시 고릅니다. 모델을 자주 바꾸면 캐시가 깨져 오히려 비싸지기 때문입니다.
- 판정은 가장 가벼운 Haiku가 1~2초 안에 합니다. 만든 사람의 맥에서 616번 판정하는 데 든 비용은 모두 합쳐 $0.14였습니다.
- 막히면 무작정 큰 모델로 가지 않습니다. 결과를 확인할 수단(테스트·빌드·스크립트)을 먼저 만들고, 그다음 effort, 마지막에 모델을 올립니다.
- 당신이 직접 고른 모델과 effort가 언제나 이깁니다.

> 지원 도구: **Claude Code** (Codex·Antigravity는 아직 지원하지 않음)
>
> auto-tier는 Anthropic과 관계없는 커뮤니티 프로젝트입니다. Claude는 Anthropic의 상표입니다.

## 한국어

### 설치

터미널의 Claude Code 입력창에서:

```
/plugin install auto-tier --marketplace TRIDENT-KR/auto-tier
```

`Add marketplace?`에 `y`를 누르고 범위(user 추천)를 고르면 끝입니다. 셸에서는 `claude plugin install auto-tier --marketplace TRIDENT-KR/auto-tier`로도 설치할 수 있습니다.
데스크톱 앱: 입력창 옆 + → Plugins → Add marketplace에 `TRIDENT-KR/auto-tier` → Add plugin.

### 처음 쓸 때

첫 질문을 보내면 몇 가지를 묻습니다. 답하면 바로 그 질문부터 적용됩니다.

| 질문 | 고를 수 있는 것 |
| --- | --- |
| 언어 | 한국어 · English |
| 어떻게 시작할까요? | **기본 세팅(추천)** · 직접 설정 · 쓰지 않음 |
| (직접 설정) 무엇을 자동으로? | 모델과 강도 · 강도만 · 모델만 |
| (직접 설정) 쓸 수 있는 모델 | Haiku · Sonnet · Opus · Fable 중 여러 개. 요금제에 없는 모델은 빼세요 |
| (직접 설정) 강도 상한 | high · xhigh(Fable에서만) |
| (직접 설정) 어떤 세션을 맡을까요? | Opus·Sonnet + medium으로 시작한 세션 · **지금 쓰는 모델·강도로 시작한 세션** · 모든 새 세션 |
| (직접 설정) 위임 규칙 | 켜기 · 끄기 |

기본 세팅은 Opus·Sonnet + medium으로 시작한 세션을 맡고, 모델과 강도를 모두 자동으로 고르며, 위임 규칙을 켭니다.
창을 닫으면 그 세션은 기본 세팅으로 돌고 다음 세션에 다시 묻습니다. 나중에 바꾸려면 `/tier setup`.

### 쓰는 법

- `/tier`: 지금 고른 모델·강도와 판정 횟수
- `/tier off`: 이 세션에서 끄기 · `/tier on`: 자동 강도만 다시 켜기
- `/tier setup`: 인터뷰 다시 하기
- 앱에서 모델이나 강도를 직접 바꾸면 그 항목의 자동은 꺼집니다. 직접 고른 것이 늘 이깁니다.
- 질문에 "effort high로", "강도 높게"처럼 적으면 그대로 따릅니다.

### 동작

- 첫 질문: 모델(세션 고정)과 강도를 함께 고릅니다. 출발점은 Opus · medium입니다.
- 다음 질문부터: 강도만 다시 고릅니다. 일이 커지면 세션당 한 번, 대화가 15만 토큰 이하일 때만 위 모델로 올립니다.
- 막혔다는 말이 오면: 확인 수단(테스트·빌드·스크립트) → 강도 한 칸 → 모델 한 칸 순서로 갑니다.
- 데스크톱 앱에서는 고른 모델이 모델 칸과 다르면 입력창에 `/model …`을 채워 둡니다. Enter를 누르면 칸이 맞춰집니다. 터미널에서는 채우지 않습니다(터미널의 `/model`은 새 세션 기본값으로 저장되기 때문입니다).
- 건드리지 않는 것: `claude -p` 무인 실행, 예약 작업·알림이 보낸 질문, 알 수 없는 모델로 도는 세션.

### 위임 규칙과 서브에이전트

플러그인에 서브에이전트 세 개가 들어 있습니다. 위임 규칙을 켜면 메인 대화의 시스템 프롬프트에 이들을 언제 쓰는지 다섯 줄이 붙습니다. 따로 `CLAUDE.md`를 고칠 필요가 없습니다.

| 에이전트 | 모델 · 강도 | 용도 |
| --- | --- | --- |
| `auto-tier:scout` | Haiku · low | 파일 찾기, 로그 읽기, 요약 (읽기 전용) |
| `auto-tier:worker` | Sonnet · medium | 범위가 분명한 하위 작업, 테스트 실행 |
| `auto-tier:senior` | Opus · high | 어려운 판단의 두 번째 의견 (읽기 전용) |

### Codex · Antigravity (아직 지원하지 않음)

> **Codex와 Antigravity는 아직 지원하지 않습니다.** auto-tier의 자동 선택은 Claude Code 전용입니다. 두 도구에는 요청마다 모델을 바꿔 끼울 훅이 없기 때문입니다.

아래 가이드 스킬은 실험용 대안입니다. 모델을 바꾸지는 못하고, 같은 판단 기준으로 작업을 시작할 때 모델·강도가 맞지 않으면 바꾸라고 한 줄로 알려 줍니다.

- Codex: `portable/skills/auto-tier-guide`를 `~/.agents/skills/`(모든 저장소) 또는 저장소의 `.agents/skills/`에 복사합니다.
- Antigravity: 같은 폴더를 `~/.gemini/config/skills/`(전역) 또는 작업 공간의 `.agents/skills/`에 복사합니다.
- 규칙 조각 `portable/AGENTS.md`는 `AGENTS.md`나 Antigravity 규칙에 붙입니다.

### 개인정보와 비용

- 판정은 **본인 계정**으로 Haiku를 부릅니다. 질문의 앞 3,000자와 끝 1,500자, 직전 대화 일부가 전달됩니다. 판정 한 번은 짧은 Haiku 호출 하나라서 사용량을 조금 씁니다.
- 모델을 쓸 수 있는지 확인할 때 1토큰짜리 호출을 보냅니다.
- 설정과 판정 기록(고른 모델·강도·짧은 사유)은 이 컴퓨터의 Claude Code 플러그인 저장소에만 남습니다. 외부 서버로 보내는 것은 없습니다. 원격 측정(telemetry)도 쓰지 않습니다.
- API 키를 읽거나 저장하지 않습니다.

### 제거

```
/plugin uninstall auto-tier
```

### 개발

```bash
node tests/mock-test.mjs hooks/register.js
claude plugin validate .
claude --plugin-dir .
```

사용량 집계(읽기 전용, 비용은 API 정가 환산 참고치):

```bash
python3 scripts/baseline_usage.py ~/.claude/projects "<프로젝트 폴더 접두사>" 7 "<지금 ISO 시각>"
```

### 출처와 라이선스

MIT. 판정 구조와 강도 지침 일부는 [pilot](https://github.com/somegee/somegee-skills)과 [effortless](https://github.com/HeyCubit/effortless)(둘 다 MIT)를 바탕으로 줄였습니다. 원본 저작권 고지는 `NOTICE`에 있습니다.

---

## English

**Save where you can, spend where it counts.**

A "thanks" doesn't need the strongest model thinking hard. A bug with no known cause, or an architecture decision, handed to a light model just goes in circles. Both waste tokens.

auto-tier lets Claude Code size up the work and use **a strong model and high effort for hard work, a light model and low effort for easy work**. One goal: **the same quality for fewer tokens**.

- It picks the model once, on the session's first message, then re-picks only the effort for each message — switching models often breaks the cache and costs more.
- Haiku makes each call in a second or two. On the author's machine, 616 judgments cost $0.14 in total.
- When stuck, it doesn't jump straight to a bigger model: first a way to verify the result, then more effort, then a stronger model.
- Your own choice of model and effort always wins.

### Install

At the Claude Code prompt in a terminal:

```
/plugin install auto-tier --marketplace TRIDENT-KR/auto-tier
```

Answer `y` to `Add marketplace?` and pick a scope (user recommended). From a shell: `claude plugin install auto-tier --marketplace TRIDENT-KR/auto-tier`.
Desktop app: + next to the prompt box → Plugins → Add marketplace with `TRIDENT-KR/auto-tier` → Add plugin.

### First use

Your first message opens a short setup. Once you answer, it applies from that message on.

- **Language**: 한국어 or English
- **How should auto-tier start?** Default setup (recommended) · Customize · Don't use it
- **Customize** asks: what to choose automatically (model and effort / effort only / model only), which models it may choose (leave out any your plan lacks), the highest effort (high / xhigh on Fable only), which sessions to take over (Opus/Sonnet + medium starts / **sessions that start on your current model and effort** / every new session), and whether to add the delegation rules.

Close the dialog and that session runs on the default setup; you are asked again next session. Run `/tier setup` to change your answers.

### Commands

- `/tier` shows the chosen model and effort · `/tier off` turns it off for this session · `/tier on` turns auto effort back on · `/tier setup` reruns the setup.
- Changing the model or effort yourself in the app turns that part off. Your choice always wins.

### What it does

- First message: picks the session's model and this message's effort, starting from Opus · medium.
- Later messages: re-picks effort only. If the work outgrows the model, it moves one model up, once per session, only while the conversation is under 150K tokens.
- When you say it is stuck: a way to verify first, then one step of effort, then one step of model.
- It leaves alone `claude -p` runs, prompts sent by scheduled tasks or notifications, and sessions on models it does not know.

### Codex and Antigravity (not supported yet)

> **Codex and Antigravity are not supported yet.** Automatic selection works in Claude Code only, since neither tool has a per-request model hook.

As an experimental stopgap, `portable/skills/auto-tier-guide` carries the same criteria as a guide skill that tells you, in one line, when to switch. Copy it to `~/.agents/skills/` or a repository's `.agents/skills/` for Codex, and to `~/.gemini/config/skills/` or a workspace's `.agents/skills/` for Antigravity. `portable/AGENTS.md` is a rules snippet.

### Privacy and cost

- Judgments call Haiku **on your own account**, sending the first 3,000 and last 1,500 characters of your message and a little recent context. Each is one short Haiku call that counts toward your usage.
- Settings and the judgment log stay in Claude Code's local plugin store. Nothing is sent anywhere else, and no telemetry is used. It never reads or stores API keys.

### License

MIT. Parts of the judging structure and effort guidelines are adapted from [pilot](https://github.com/somegee/somegee-skills) and [effortless](https://github.com/HeyCubit/effortless), both MIT; their notices are in `NOTICE`.
