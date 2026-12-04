# auto-tier

[한국어](#한국어) · [English](#english)

**아낄 곳에서 아끼고, 쓸 곳에서 쓴다.**

"고마워" 한마디에 최상위 모델이 깊게 고민할 필요는 없습니다. 반대로 원인을 모르는 버그나 아키텍처 설계를 가벼운 모델에 맡기면 몇 번을 다시 시켜도 제자리입니다. 둘 다 토큰을 버리는 일입니다.

auto-tier는 Claude Code가 일의 크기를 보고 **어려운 작업에는 강한 모델과 높은 effort를, 쉬운 작업에는 가벼운 모델과 낮은 effort를** 쓰게 합니다. 목표는 하나, **같은 품질을 더 적은 토큰으로** 내는 것입니다.

- 세션 첫 질문에서 모델을 한 번 고르고, 그 뒤로는 질문마다 effort만 다시 고릅니다. 모델을 자주 바꾸면 캐시가 깨져 오히려 비싸지기 때문입니다.
- 판정은 가장 가벼운 Haiku가 1~2초 안에 합니다. 만든 사람의 맥에서 616번 판정하는 데 든 비용은 모두 합쳐 $0.14였습니다.
- 막히면 무작정 큰 모델로 가지 않습니다. 결과를 확인할 수단(테스트·빌드·스크립트)을 먼저 만들고, 그다음 effort, 마지막에 모델을 올립니다.
- 당신이 직접 고른 모델과 effort가 언제나 이깁니다.

> 지원 도구: **Claude Code** — 데스크톱 앱과 터미널(CLI) 모두에서 쓸 수 있습니다. **데스크톱 앱 위주로 개발하고 확인했습니다.** Codex·Antigravity는 아직 지원하지 않습니다.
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

설치하고 첫 질문을 보내면 짧은 인터뷰가 뜹니다. 답하면 그 질문부터 바로 적용됩니다.
설치한 세션에서 인터뷰가 뜨지 않으면 새 세션을 열거나 앱(또는 `claude`)을 다시 시작하세요. 다시 시작한 뒤 첫 질문에서 뜹니다.

**기본 세팅**은 만든 사람이 실제로 매일 쓰는 구성 그대로입니다.

| 항목 | 기본값 |
| --- | --- |
| 자동 선택 | 모델(첫 질문에서, 세션 동안 고정) + 강도(질문마다) |
| 고를 수 있는 모델 | Haiku · Sonnet · Opus · Fable |
| 강도 상한 | xhigh (Fable에서만) |
| 맡는 세션 | Opus·Sonnet + medium으로 시작한 세션 (직접 다른 값을 고른 세션은 그대로 둠) |
| 서브에이전트 · 위임 규칙 | 켜짐 (아래 표) |

"하나씩 조절하기"를 고르면 위 항목을 차례로 묻고, 각 질문의 첫 답이 기본값입니다.
정해진 답이 마음에 들지 않으면 **기타 칸에 원하는 대로 적으세요.** 예를 들어 "Fable은 빼고 강도는 high까지만, 리뷰는 항상 fable-senior에게". Claude가 읽고 설정으로 옮깁니다. 설정으로 옮길 수 없는 바람(작업 방식, 취향)은 메모로 남겨 메인 대화가 따르게 합니다.

마지막으로 저장소에 별을 눌러 줄지 한 번 묻습니다. "별 누르기"를 고르면 이 컴퓨터에 로그인된 `gh` 계정으로 바로 누르고, `gh`가 없으면 링크만 알려 줍니다.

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
- 데스크톱 앱(주 개발·확인 환경)에서는 고른 모델이 모델 칸과 다르면 입력창에 `/model …`을 채워 둡니다. Enter를 누르면 칸이 맞춰집니다. 터미널에서는 채우지 않습니다(터미널의 `/model`은 새 세션 기본값으로 저장되기 때문입니다).
- 건드리지 않는 것: `claude -p` 무인 실행, 예약 작업·알림이 보낸 질문, 알 수 없는 모델로 도는 세션.

### 위임 규칙과 서브에이전트

플러그인에 서브에이전트 세 개가 들어 있습니다. 켜 두면 메인 대화의 시스템 프롬프트에 이들을 언제 쓰는지 여섯 줄이 붙습니다. `CLAUDE.md`를 따로 고칠 필요가 없습니다.

| 에이전트 | 모델 · 강도 | 용도 |
| --- | --- | --- |
| `auto-tier:Explore` | Haiku · low | 파일 찾기, 로그 읽기, 요약 (읽기 전용) |
| `auto-tier:worker` | Sonnet · medium | 범위가 분명한 하위 작업, 테스트 실행 |
| `auto-tier:fable-senior` | Fable 5.2 · xhigh | 어려운 판단의 두 번째 의견 (읽기 전용) |

### 권장 설정 (선택)

만든 사람은 `~/.claude/settings.json`에 아래 값을 함께 씁니다. 플러그인이 대신 고치지 않으니 원하면 직접 병합하세요.

```json
{
  "maxEffortLevel": "xhigh",
  "modelSettings": { "claude-opus-5-5": { "effortLevel": "medium", "autoCompactWindow": 400000 } },
  "env": { "ANTHROPIC_DEFAULT_FABLE_MODEL": "claude-fable-5-2" }
}
```

### Codex · Antigravity (아직 지원하지 않음)

> **Codex와 Antigravity는 아직 지원하지 않습니다.** auto-tier의 자동 선택은 Claude Code 전용입니다. 두 도구에는 요청마다 모델을 바꿔 끼울 훅이 없기 때문입니다.

아래 가이드 스킬은 실험용 대안입니다. 모델을 바꾸지는 못하고, 같은 판단 기준으로 작업을 시작할 때 모델·강도가 맞지 않으면 바꾸라고 한 줄로 알려 줍니다.

- Codex: `portable/skills/auto-tier-guide`를 `~/.agents/skills/`(모든 저장소) 또는 저장소의 `.agents/skills/`에 복사합니다.
- Antigravity: 같은 폴더를 `~/.gemini/config/skills/`(전역) 또는 작업 공간의 `.agents/skills/`에 복사합니다.
- 규칙 조각 `portable/AGENTS.md`는 `AGENTS.md`나 Antigravity 규칙에 붙입니다.

### 개인정보와 비용

- 판정은 **본인 계정**으로 Haiku를 부릅니다. 질문의 앞 3,000자와 끝 1,500자, 직전 대화 일부가 전달됩니다. 판정 한 번은 짧은 Haiku 호출 하나라서 사용량을 조금 씁니다.
- 모델을 쓸 수 있는지 확인할 때 1토큰짜리 호출을 보냅니다.
- 인터뷰의 기타 칸에 적은 글은 설정으로 옮기려고 같은 방식(본인 계정의 Haiku)으로 한 번 전달됩니다.
- GitHub 별은 인터뷰에서 "별 누르기"를 고른 경우에만, 이 컴퓨터의 `gh`로 한 번 누릅니다. 그 밖에는 `gh`를 실행하지 않습니다.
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

> Works in **Claude Code**, both the desktop app and the terminal (CLI). **Developed and tested mainly in the desktop app.** Codex and Antigravity are not supported yet.

### Install

At the Claude Code prompt in a terminal:

```
/plugin install auto-tier --marketplace TRIDENT-KR/auto-tier
```

Answer `y` to `Add marketplace?` and pick a scope (user recommended). From a shell: `claude plugin install auto-tier --marketplace TRIDENT-KR/auto-tier`.
Desktop app: + next to the prompt box → Plugins → Add marketplace with `TRIDENT-KR/auto-tier` → Add plugin.

### First use

After installing, your first message opens a short setup interview; it applies from that message on. If it does not appear in the session you installed from, open a new session or restart the app (or `claude`); it appears on the first message after the restart.

The **default setup** is exactly what the author uses every day: auto model (chosen on the first message, fixed for the session) and auto effort (every message); models Haiku, Sonnet, Opus and Fable; effort up to xhigh (Fable only); it takes over sessions that start on Opus/Sonnet + medium; subagents and delegation rules on.

"Adjust it step by step" asks about each of those, the first answer being the default. If no answer fits, **write what you want under Other**, for example "no Fable, effort up to high, reviews always go to fable-senior". Claude reads it and turns it into settings; whatever settings cannot express (your workflow, your preferences) is kept as a note the main session follows.

Last, it asks once whether to star the repository. "Star it" stars it right away with the `gh` account signed in on this computer; without `gh` it shows the link.

Close the dialog and that session runs on the default setup; you are asked again next session. Run `/tier setup` to change your answers.

Subagents: `auto-tier:Explore` (Haiku · low, read-only search and summaries), `auto-tier:worker` (Sonnet · medium, scoped subtasks and tests), `auto-tier:fable-senior` (Fable 5.2 · xhigh, read-only second opinions).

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
- Free text typed under Other in the setup is sent once the same way (Haiku on your account) to turn it into settings.
- The GitHub star is given only if you pick "Star it", once, with this computer's `gh`. `gh` is never run otherwise.
- Settings and the judgment log stay in Claude Code's local plugin store. Nothing is sent anywhere else, and no telemetry is used. It never reads or stores API keys.

### License

MIT. Parts of the judging structure and effort guidelines are adapted from [pilot](https://github.com/somegee/somegee-skills) and [effortless](https://github.com/HeyCubit/effortless), both MIT; their notices are in `NOTICE`.
