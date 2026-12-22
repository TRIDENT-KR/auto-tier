# auto-tier

Claude Code의 모델과 추론 강도(effort)를 자동으로 고르는 플러그인입니다.

[English](README.md)

Claude Code는 사람이 직접 바꾸지 않는 한 모든 메시지를 같은 모델, 같은 effort로 보냅니다.

effort를 항상 xhigh나 max에 두고 쓰는 게 정말 효율적일까? Fable이 잘하는 건 알지만, 웬만한 작업은 Opus로도 충분하지 않을까? 이런 고민 해 보신 적 있나요?

답은 메시지마다 다르다는 것입니다. 함수 이름 하나 바꾸는 데 xhigh는 필요 없고, 가끔씩만 터지는 race condition을 잡는 데는 필요합니다. 하지만 메시지를 보낼 때마다 모델과 effort를 다시 고르는 건 번거로워서 아무도 하지 않고, 설정은 마지막에 둔 자리에 그대로 남습니다. 그러면 쉬운 작업에 돈을 더 쓰거나, 어려운 작업을 약하게 돌렸다가 다시 시키는 비용을 치르게 됩니다.

auto-tier는 그 판단을 메시지마다, 요청이 나가기 직전에 대신 합니다. 어려운 작업에는 강한 모델과 높은 effort를, 일상적인 작업에는 그만큼 덜 씁니다. 판단은 Haiku가 하고 비용은 메시지당 약 $0.0002, 만든 사람의 컴퓨터에서 메시지 한 건 평균 비용의 1만분의 1 정도입니다. 모델이나 effort를 잘못 골랐을 때 드는 비용에 비하면 무시할 수 있는 수준입니다.

| 작업 | 프롬프트 | auto-tier가 보내는 방식 |
| --- | --- | --- |
| 작업 마무리 | `리뷰 반영 끝났으면 squash merge 하고 브랜치 지워줘` | 세션 모델, low |
| 간단한 이름 변경 | `getUserInfo 를 fetchUserProfile 로 바꿔줘. 호출하는 곳도 전부` | 세션 모델, low 또는 medium |
| 재현 가능한 버그 수정 | `주문 목록에서 다음 페이지로 넘기면 같은 주문이 두 번 나와. 재현 테스트부터 만들고 고쳐줘` | 세션 모델, high |
| 프로젝트 구조 설계 | `오프라인에서도 쓸 수 있게 동기화 구조를 새로 짜려고 해. 충돌 처리랑 DB 마이그레이션까지 포함해서 설계안 두 개 비교해줘` (첫 메시지) | 세션 모델을 Fable로, high |

*예시입니다. 실제 선택은 판정 모델이 메시지를 읽고 정합니다.*

### 3주 실사용 기록

만든 사람의 컴퓨터에서 판정한 메시지 613개의 결과입니다.

- **81%는 high가 필요 없었습니다.** low 34%, medium 47%, high 이상 19%.
- **판정은 싸고 빠릅니다.** 판정 호출 616번 전부에 Haiku 비용 약 $0.14, 판정 시간 중앙값 1.6초.
- **방해하지 않습니다.** 세션 도중 사람이 직접 바꾼 경우는 5번이었습니다.
- **메시지당 비용이 약 18% 줄었습니다.** 설치 전 2주와 비교한 값이고 두 기간의 작업이 달랐으니, 엄밀한 측정이 아니라 참고 수치로 봐 주세요.

| | |
| --- | --- |
| 지원 | Claude Code 데스크톱 앱과 CLI. 주로 데스크톱 앱에서 개발하고 확인했습니다. |
| 미지원 | Codex, Antigravity ([다른 에이전트](#다른-에이전트) 참고) |
| 라이선스 | MIT |

## 동작 방식

auto-tier는 Claude Code의 hooks-module API로 만든 플러그인입니다. 작은 판정 모델(Haiku 5.5)이 사용자가 보내는 메시지를 읽고 두 가지를 정합니다.

- **모델은 세션당 한 번.** 첫 메시지에서 Haiku, Sonnet, Opus, Fable 중 하나를 고릅니다. 출발점은 Opus, medium입니다. 대화 중에 모델을 바꾸면 prompt cache 없이 전체 대화를 다시 읽어야 하므로, 고른 모델은 세션 동안 유지합니다.
- **effort는 메시지마다.** 둘째 메시지부터는 그 요청의 effort(low, medium, high)만 다시 고릅니다. 5.x 모델에서는 effort를 바꿔도 캐시가 유지됩니다.

작업이 잘 풀리지 않으면 정해진 순서로 올립니다. 먼저 결과를 확인할 수단(테스트, 빌드, 스크립트)을 만들라고 지시하고, 그래도 안 되면 effort를 한 단계, 그다음에야 모델을 한 단계 올립니다. 모델 상향은 세션당 한 번, 대화가 15만 토큰 이하일 때만 합니다.

사용자의 선택이 우선합니다. 앱에서 모델이나 effort를 직접 바꾸면 그 세션에서는 해당 항목을 더 이상 자동으로 정하지 않습니다. 메시지에 effort를 적으면("effort high로") 그대로 따릅니다.

`claude -p` 실행, 예약 작업이나 알림이 보낸 메시지, 알 수 없는 모델로 도는 세션에는 관여하지 않습니다. 판정 호출이 실패하면 앱 설정대로 요청을 보냅니다.

## 설치

터미널의 Claude Code 세션에서:

```
/plugin install auto-tier --marketplace TRIDENT-KR/auto-tier
```

`Add marketplace?`에 `y`로 답하고 설치 범위를 고릅니다(user 권장). 셸에서는 `claude plugin install auto-tier --marketplace TRIDENT-KR/auto-tier`로도 설치할 수 있습니다.

데스크톱 앱에서는 입력창 옆 **+**를 누르고 **Plugins → Add marketplace**에 `TRIDENT-KR/auto-tier`를 입력한 뒤 **Add plugin**을 고릅니다.

설정 인터뷰는 다음 메시지를 보낼 때 열립니다. 설치한 세션에서 열리지 않으면 새 세션을 열거나 앱을 다시 시작하세요.

## 설정

설치 후 첫 메시지에서 짧은 인터뷰가 열립니다. 기본 세팅을 고르면 바로 적용되고, 직접 조절을 고르면 항목을 차례로 묻습니다.

| 항목 | 기본값 | 선택지 |
| --- | --- | --- |
| 자동으로 고를 것 | 모델과 effort | 모델과 effort, effort만, 모델만 |
| 고를 수 있는 모델 | Haiku, Sonnet, Opus, Fable | 원하는 조합. 요금제에 없는 모델은 빼 주세요 |
| effort 상한 | xhigh (Fable에서만) | xhigh (Fable에서만), high |
| 맡는 세션 | Opus나 Sonnet, medium으로 시작한 세션 | 그 세션, 또는 모든 새 세션 |
| 서브에이전트와 위임 규칙 | 켜짐 | 켜기, 끄기 |

기본값은 만든 사람이 실제로 매일 쓰는 구성입니다.

모든 질문은 **기타** 칸에 자유롭게 적을 수도 있습니다. 판정 모델이 그 내용을 읽어 위 항목에 반영하고, 항목으로 표현할 수 없는 내용(일을 나누는 방식 같은 작업 취향)은 짧은 메모로 남겨 메인 세션의 시스템 프롬프트에 붙입니다. 예: *"Fable은 빼고 effort는 high까지만, 코드 리뷰는 항상 fable-senior에게."*

마지막 질문은 이 저장소에 별을 눌러 줄지 묻습니다. **별 누르기**를 고르면 이 컴퓨터에 로그인된 `gh` 계정으로 한 번 누르고, `gh`를 쓸 수 없으면 링크만 보여 줍니다. 이 질문은 한 번만 합니다.

인터뷰 창을 닫으면 그 세션은 기본 세팅으로 돌고, 다음 세션에서 다시 묻습니다. 언제든 `/tier setup`으로 다시 설정할 수 있습니다.

## 명령

| 명령 | 동작 |
| --- | --- |
| `/tier` | 고른 모델과 effort, 판정 횟수, 앱 설정을 보여 줍니다 |
| `/tier off` | 이 세션의 자동 선택을 끕니다 |
| `/tier on` | 이 세션의 자동 effort를 다시 켭니다 |
| `/tier setup` | 설정 인터뷰를 다시 합니다 |

## 서브에이전트

플러그인에 서브에이전트 세 개가 들어 있습니다. 위임 규칙을 켜면 이들을 언제 쓰는지 적은 여섯 줄이 메인 세션의 시스템 프롬프트에 붙으므로 `CLAUDE.md`를 고칠 필요가 없습니다.

| 에이전트 | 모델, effort | 용도 |
| --- | --- | --- |
| `auto-tier:Explore` | Haiku, low | 읽기 전용 탐색: 파일 찾기, 로그 읽기, 요약 |
| `auto-tier:worker` | Sonnet, medium | 범위가 분명한 하위 작업, 테스트 실행 |
| `auto-tier:fable-senior` | Fable 5.2, xhigh | 어려운 판단에 대한 읽기 전용 자문 |

정의에 모델이 적힌 서브에이전트는 그 모델로 돕니다. 정의에 모델이 없는 `general-purpose` 서브에이전트는 auto-tier가 세션에 고른 모델을 물려받습니다.

## 데스크톱 앱과 CLI

판정 방식은 같습니다. 다른 점은 앱의 모델·effort 선택 칸을 맞추는 방식입니다.

- **데스크톱 앱.** 고른 모델이 모델 칸과 다르면 비어 있는 입력창에 `/model <id>`를 채워 둡니다. Enter를 누르면 칸이 바뀝니다. 요청 자체는 그 전부터 고른 모델로 나갑니다. 입력창 아래 상태 줄에 실제로 보낸 모델과 effort가 표시됩니다.
- **CLI.** 상태 줄만 갱신합니다. 터미널에서 보낸 `/model`과 `/effort`는 새 세션의 기본값까지 바꾸므로 입력창을 채우지 않습니다.

## 권장 설정

만든 사람은 `~/.claude/settings.json`에 아래 값도 함께 씁니다. 플러그인은 사용자의 설정 파일을 고치지 않으니, 필요하면 직접 합쳐 넣으세요.

```json
{
  "maxEffortLevel": "xhigh",
  "modelSettings": { "claude-opus-5-6": { "effortLevel": "medium", "autoCompactWindow": 400000 } },
  "env": { "ANTHROPIC_DEFAULT_FABLE_MODEL": "claude-fable-5-2" }
}
```

## 개인정보와 비용

- 판정 호출은 사용자 본인 계정으로 이뤄집니다. 메시지의 앞 3,000자와 끝 1,500자, 직전 대화의 짧은 발췌를 Haiku 5.5에 보냅니다.
- 다른 모델로 바꾸기 전에 그 모델을 쓸 수 있는지 1토큰짜리 호출로 확인합니다. 5.6 모델을 쓸 수 없는 계정이면 같은 등급의 5.5 모델을 씁니다.
- 설정 인터뷰의 기타 칸에 적은 글은 설정에 반영하기 위해 같은 방식으로 한 번 전달됩니다.
- 설정과 판정 기록은 Claude Code의 로컬 플러그인 저장소에만 남습니다. 다른 서비스로 보내는 것은 없고 telemetry도 수집하지 않습니다. API 키를 읽거나 저장하지 않습니다.
- `gh`는 별 누르기를 고른 경우에만 한 번 실행합니다.

## 다른 에이전트

Codex와 Antigravity는 지원하지 않습니다. 두 도구 모두 개별 요청의 모델을 바꿀 수 있는 hook이 없어서 auto-tier의 자동 선택을 그대로 옮길 수 없습니다.

`portable/`에는 실험용 대체물이 있습니다. 같은 기준으로 지금 모델이나 effort가 작업에 맞지 않을 때 알려 주는 `SKILL.md`와 `AGENTS.md`용 규칙 조각입니다. 스스로 무언가를 바꾸지는 못합니다.

| 에이전트 | `portable/skills/auto-tier-guide`를 복사할 곳 |
| --- | --- |
| Codex | `~/.agents/skills/` 또는 저장소의 `.agents/skills/` |
| Antigravity | `~/.gemini/config/skills/` 또는 작업 공간의 `.agents/skills/` |

## 제거

```
/plugin uninstall auto-tier
```

## 개발

```bash
node tests/mock-test.mjs hooks/register.js   # 엔진 없이 도는 mock 테스트
claude plugin validate .
claude --plugin-dir .                        # 작업본으로 세션 실행
```

`scripts/baseline_usage.py`와 `scripts/effort_stats.py`는 로컬 세션 기록에서 모델별 토큰 사용량을 집계합니다. 읽기 전용이며, 비용은 API 정가 환산치이고 구독 사용량과는 다릅니다.

Claude Code 2.1.336에서 확인했습니다. auto-tier는 hooks-module API에 의존하므로 Claude Code를 업데이트한 뒤에는 테스트를 다시 돌려 주세요.

## 감사의 말

판정 구조와 effort 지침 일부는 somegee의 [pilot](https://github.com/somegee/somegee-skills)과 HeyCubit의 [effortless](https://github.com/HeyCubit/effortless)를 바탕으로 했습니다. 두 프로젝트 모두 MIT 라이선스이며, 원본의 저작권 고지와 허가 문구는 [NOTICE](NOTICE)에 그대로 실었습니다.

## 라이선스

[MIT](LICENSE). auto-tier는 독립 프로젝트로, Anthropic과 제휴하거나 Anthropic의 보증을 받지 않았습니다. Claude는 Anthropic의 상표입니다.
