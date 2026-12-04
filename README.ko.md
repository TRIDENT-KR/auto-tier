# auto-tier

Claude Code의 model과 reasoning effort를 자동으로 고르는 plugin입니다.

[English](README.md)

Claude Code는 사람이 직접 바꾸지 않는 한 모든 message를 같은 model, 같은 effort로 보냅니다.

effort를 항상 xhigh나 max에 두고 쓰는 게 정말 효율적일까? Fable이 잘하는 건 알지만, 웬만한 작업은 Opus로도 충분하지 않을까? 이런 고민 해 보신 적 있나요?

답은 message마다 다르다는 것입니다. 기계적인 rename에 xhigh는 필요 없고, 간헐적인 race condition을 잡는 데는 필요합니다. 하지만 message를 보낼 때마다 model과 effort를 다시 고르는 건 번거로워서 아무도 하지 않고, 설정은 마지막에 둔 자리에 그대로 남습니다. 그러면 쉬운 작업에 돈을 더 쓰거나, 어려운 작업을 약하게 돌렸다가 retry 비용을 치르게 됩니다.

auto-tier는 그 판단을 message마다, request가 나가기 직전에 대신 합니다. 어려운 작업에는 강한 model과 높은 effort를, 일상적인 작업에는 그만큼 덜 씁니다. judge는 Haiku가 맡고 비용은 message당 약 $0.0002, 만든 사람의 컴퓨터에서 message 한 건 평균 비용의 1만분의 1 정도입니다. model이나 effort를 잘못 골랐을 때 드는 비용에 비하면 무시할 수 있는 수준입니다.

| Prompt | auto-tier가 보내는 방식 |
| --- | --- |
| `LGTM. squash merge 하고 branch 삭제.` | session model, low |
| `src/config/ 전체에서 parseConfig 를 loadConfig 로 rename. behavior 변경 없음, public API 유지.` | session model, low 또는 medium |
| `test_checkout_flow 가 CI 에서만 20회 중 1회꼴로 flaky. race 원인 찾고 deterministic repro test 먼저 추가한 뒤 fix.` | session model, high |
| `offline-first sync layer 설계: conflict resolution, schema migration, failure mode. CRDT 와 server-authoritative model 비교.` (첫 message) | session model을 Fable로, high |

*예시입니다. 실제 선택은 judge model이 message를 읽고 정합니다.*

### 3주 실사용 기록

만든 사람의 컴퓨터에서 judge가 판정한 message 613개의 결과입니다.

- **81%는 high가 필요 없었습니다.** low 34%, medium 47%, high 이상 19%.
- **judge는 싸고 빠릅니다.** judge call 616번 전부에 Haiku 비용 약 $0.14, latency 중앙값 1.6초.
- **방해하지 않습니다.** session 도중 사람이 직접 바꾼 경우는 5번이었습니다.
- **message당 비용이 약 18% 줄었습니다.** 설치 전 2주와 비교한 값이고 두 기간의 작업이 달랐으니, benchmark가 아니라 참고 signal로 봐 주세요.

| | |
| --- | --- |
| 지원 | Claude Code desktop app과 CLI. 주로 desktop app에서 개발하고 확인했습니다. |
| 미지원 | Codex, Antigravity ([다른 agent](#다른-agent) 참고) |
| License | MIT |

## 동작 방식

auto-tier는 Claude Code의 hooks-module API로 만든 plugin입니다. 작은 judge model(Haiku 5.5)이 사용자가 보내는 message를 읽고 두 가지를 정합니다.

- **model은 session당 한 번.** 첫 message에서 Haiku, Sonnet, Opus, Fable 중 하나를 고릅니다. 출발점은 Opus, medium입니다. 대화 중에 model을 바꾸면 prompt cache 없이 전체 context를 다시 읽어야 하므로, 고른 model은 session 동안 유지합니다.
- **effort는 message마다.** 둘째 message부터는 그 request의 effort(low, medium, high)만 다시 고릅니다. 5.x model에서는 effort를 바꿔도 cache가 유지됩니다.

작업이 잘 풀리지 않으면 정해진 순서로 escalate 합니다. 먼저 결과를 verify할 수단(test, build, script)을 만들라고 지시하고, 그래도 안 되면 effort를 한 단계, 그다음에야 model을 한 단계 올립니다. model upgrade는 session당 한 번, context가 150K tokens 이하일 때만 합니다.

사용자의 선택이 우선합니다. app에서 model이나 effort를 직접 바꾸면 그 session에서는 해당 항목을 더 이상 자동으로 정하지 않습니다. message에 effort를 적으면("effort high로") 그대로 따릅니다.

`claude -p` 실행, scheduled task나 notification이 보낸 prompt, 알 수 없는 model로 도는 session에는 관여하지 않습니다. judge call이 실패하면 app 설정대로 request를 보냅니다.

## 설치

terminal의 Claude Code session에서:

```
/plugin install auto-tier --marketplace TRIDENT-KR/auto-tier
```

`Add marketplace?`에 `y`로 답하고 install scope를 고릅니다(user 권장). shell에서는 `claude plugin install auto-tier --marketplace TRIDENT-KR/auto-tier`로도 설치할 수 있습니다.

desktop app에서는 prompt box 옆 **+**를 누르고 **Plugins → Add marketplace**에 `TRIDENT-KR/auto-tier`를 입력한 뒤 **Add plugin**을 고릅니다.

setup interview는 다음 message를 보낼 때 열립니다. 설치한 session에서 열리지 않으면 새 session을 열거나 app을 다시 시작하세요.

## 설정

설치 후 첫 message에서 짧은 setup interview가 열립니다. 기본 세팅을 고르면 바로 적용되고, 직접 조절을 고르면 항목을 차례로 묻습니다.

| 항목 | 기본값 | 선택지 |
| --- | --- | --- |
| 자동으로 고를 것 | model과 effort | model과 effort, effort만, model만 |
| 고를 수 있는 model | Haiku, Sonnet, Opus, Fable | 원하는 조합. plan에 없는 model은 빼 주세요 |
| effort 상한 | xhigh (Fable에서만) | xhigh (Fable에서만), high |
| 맡는 session | Opus나 Sonnet, medium으로 시작한 session | 그 session, 또는 모든 새 session |
| subagent와 delegation rules | 켜짐 | 켜기, 끄기 |

기본값은 만든 사람이 실제로 매일 쓰는 구성입니다.

모든 질문은 **Other**(기타) 칸에 자유롭게 적을 수도 있습니다. judge model이 그 내용을 읽어 위 항목에 반영하고, 항목으로 표현할 수 없는 내용(일을 나누는 방식 같은 workflow 취향)은 짧은 note로 남겨 main session의 system prompt에 붙입니다. 예: *"Fable은 빼고 effort는 high까지만, review는 항상 fable-senior에게."*

마지막 질문은 이 repository에 star를 눌러 줄지 묻습니다. **별 누르기**를 고르면 이 컴퓨터에 로그인된 `gh` 계정으로 한 번 누르고, `gh`를 쓸 수 없으면 link만 보여 줍니다. 이 질문은 한 번만 합니다.

interview 창을 닫으면 그 session은 기본 세팅으로 돌고, 다음 session에서 다시 묻습니다. 언제든 `/tier setup`으로 다시 설정할 수 있습니다.

## Command

| Command | 동작 |
| --- | --- |
| `/tier` | 고른 model과 effort, judge 횟수, app 설정을 보여 줍니다 |
| `/tier off` | 이 session의 자동 선택을 끕니다 |
| `/tier on` | 이 session의 자동 effort를 다시 켭니다 |
| `/tier setup` | setup interview를 다시 합니다 |

## Subagent

plugin에 subagent 세 개가 들어 있습니다. delegation rules를 켜면 이들을 언제 쓰는지 적은 여섯 줄이 main session의 system prompt에 붙으므로 `CLAUDE.md`를 고칠 필요가 없습니다.

| Agent | Model, effort | 용도 |
| --- | --- | --- |
| `auto-tier:Explore` | Haiku, low | read-only 탐색: 파일 찾기, log 읽기, 요약 |
| `auto-tier:worker` | Sonnet, medium | scope가 분명한 subtask, test 실행 |
| `auto-tier:fable-senior` | Fable 5.2, xhigh | 어려운 판단에 대한 read-only second opinion |

정의에 model이 적힌 subagent는 그 model로 돕니다. 정의에 model이 없는 `general-purpose` subagent는 auto-tier가 session에 고른 model을 물려받습니다.

## Desktop app과 CLI

판정 logic은 같습니다. 다른 점은 app의 model·effort picker를 맞추는 방식입니다.

- **Desktop app.** 고른 model이 picker와 다르면 비어 있는 prompt box에 `/model <id>`를 채워 둡니다. Enter를 누르면 picker가 바뀝니다. request 자체는 그 전부터 고른 model로 나갑니다. prompt box 아래 status line에 실제로 보낸 model과 effort가 표시됩니다.
- **CLI.** status line만 갱신합니다. terminal에서 보낸 `/model`과 `/effort`는 새 session의 기본값까지 바꾸므로 prompt box를 채우지 않습니다.

## 권장 설정

만든 사람은 `~/.claude/settings.json`에 아래 값도 함께 씁니다. plugin은 사용자의 settings 파일을 고치지 않으니, 필요하면 직접 merge 하세요.

```json
{
  "maxEffortLevel": "xhigh",
  "modelSettings": { "claude-opus-5-5": { "effortLevel": "medium", "autoCompactWindow": 400000 } },
  "env": { "ANTHROPIC_DEFAULT_FABLE_MODEL": "claude-fable-5-2" }
}
```

## Privacy와 비용

- judge call은 사용자 본인 계정으로 이뤄집니다. message의 앞 3,000자와 끝 1,500자, 직전 대화의 짧은 발췌를 Haiku 5.5에 보냅니다.
- 다른 model로 바꾸기 전에 그 model을 쓸 수 있는지 1 token짜리 call로 확인합니다.
- setup interview의 Other 칸에 적은 글은 설정에 반영하기 위해 같은 방식으로 한 번 전달됩니다.
- 설정과 judge log는 Claude Code의 local plugin store에만 남습니다. 다른 서비스로 보내는 것은 없고 telemetry도 수집하지 않습니다. API key를 읽거나 저장하지 않습니다.
- `gh`는 별 누르기를 고른 경우에만 한 번 실행합니다.

## 다른 agent

Codex와 Antigravity는 지원하지 않습니다. 두 도구 모두 개별 request의 model을 바꿀 수 있는 hook이 없어서 auto-tier의 자동 선택을 그대로 옮길 수 없습니다.

`portable/`에는 experimental 대체물이 있습니다. 같은 기준으로 지금 model이나 effort가 작업에 맞지 않을 때 알려 주는 `SKILL.md`와 `AGENTS.md`용 rules snippet입니다. 스스로 무언가를 바꾸지는 못합니다.

| Agent | `portable/skills/auto-tier-guide`를 복사할 곳 |
| --- | --- |
| Codex | `~/.agents/skills/` 또는 repository의 `.agents/skills/` |
| Antigravity | `~/.gemini/config/skills/` 또는 workspace의 `.agents/skills/` |

## Uninstall

```
/plugin uninstall auto-tier
```

## Development

```bash
node tests/mock-test.mjs hooks/register.js   # engine 없이 도는 mock test
claude plugin validate .
claude --plugin-dir .                        # working copy로 session 실행
```

`scripts/baseline_usage.py`와 `scripts/effort_stats.py`는 local session log에서 model별 token 사용량을 집계합니다. read-only이며, 비용은 API list price 환산치이고 subscription 사용량과는 다릅니다.

Claude Code 2.1.336에서 확인했습니다. auto-tier는 hooks-module API에 의존하므로 Claude Code를 update한 뒤에는 test를 다시 돌려 주세요.

## Acknowledgements

judge 구조와 effort guideline 일부는 somegee의 [pilot](https://github.com/somegee/somegee-skills)과 HeyCubit의 [effortless](https://github.com/HeyCubit/effortless)를 바탕으로 했습니다. 두 프로젝트 모두 MIT License이며, 원본의 copyright notice와 permission notice는 [NOTICE](NOTICE)에 그대로 실었습니다.

## License

[MIT](LICENSE). auto-tier는 독립 프로젝트로, Anthropic과 제휴하거나 Anthropic의 보증을 받지 않았습니다. Claude는 Anthropic의 상표입니다.
