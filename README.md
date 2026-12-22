# auto-tier

Automatic model and reasoning-effort selection for Claude Code.

[한국어](README.ko.md)

Claude Code runs every message on the same model at the same effort unless you change them by hand.

Have you ever wondered whether keeping effort pinned at xhigh or max is actually efficient? Or whether Opus would handle most of your work just as well as Fable?

The honest answer is that it depends on the message. Renaming one function does not need xhigh; a race condition that only shows up now and then does. But re-picking the model and effort before every message is tedious enough that nobody does it, so the setting stays wherever it was last left. You either overpay on routine work or underpower the hard work and pay again in retries.

auto-tier makes that call on every message, just before the request goes out. Hard work gets a stronger model and more effort; routine work gets less. The judgment runs on Haiku and costs about $0.0002 per message, roughly one ten-thousandth of what an average message costs on the author's machine. Next to the price of the wrong tier in either direction, that is noise.

| Task | Prompt | auto-tier sends it on |
| --- | --- | --- |
| Wrapping up | `Review comments are addressed. Squash merge and delete the branch.` | session model, low effort |
| Simple rename | `Rename getUserInfo to fetchUserProfile, including every call site.` | session model, low or medium |
| Reproducible bug fix | `Paging to the next page of the order list shows the same order twice. Write a test that reproduces it first, then fix it.` | session model, high effort |
| Architecture design | `I want to rebuild sync so the app works offline. Compare two designs, including conflict handling and DB migrations.` (first message) | Fable for the session, high effort |

*Illustrative examples; the actual choice comes from a judge model reading your message.*

### Three weeks of real use

From the author's own machine, 613 judged messages:

- **81% never needed high effort.** 34% went out at low, 47% at medium, 19% at high or above.
- **The judge is cheap and quick.** About $0.14 of Haiku for all 616 judge calls, with a median of 1.6 seconds.
- **It stays out of the way.** The author changed its choice mid-session 5 times.
- **Cost per message fell about 18%** compared with the two weeks before installing. The work differed between the two periods, so read this as a signal rather than a benchmark.

| | |
| --- | --- |
| Works with | Claude Code desktop app and CLI. Developed and tested mainly in the desktop app. |
| Not supported | Codex, Antigravity (see [Other agents](#other-agents)) |
| License | MIT |

## How it works

auto-tier is a Claude Code plugin built on the hooks-module API. A small judge model (Haiku 5.5) reads each message you send and decides two things.

- **Model, once per session.** On the first message it picks Haiku, Sonnet, Opus or Fable, starting from Opus at medium effort. The model then stays fixed, because switching models mid-conversation rereads the whole context without the prompt cache.
- **Effort, every message.** From the second message on, it re-picks the effort (low, medium, high) for that request only. Effort changes keep the cache intact on the 5.x models.

When a task is not going well it escalates in a fixed order: first it tells the model to build a way to verify the result (a test, a build or a script), then it raises effort one step, and only then moves up one model. A model upgrade happens at most once per session, and only while the conversation is under 150K tokens.

Your own choices take precedence. If you change the model or effort in the app, auto-tier stops managing that setting for the session. An effort named in your message ("use high effort") is followed as written.

auto-tier does not act on `claude -p` runs, on prompts sent by scheduled tasks or notifications, or on sessions running a model it does not recognize. If a judge call fails, the request goes out with your app settings.

## Install

From a Claude Code session in the terminal:

```
/plugin install auto-tier --marketplace TRIDENT-KR/auto-tier
```

Confirm `Add marketplace?` with `y` and choose a scope (user is recommended). From a shell, `claude plugin install auto-tier --marketplace TRIDENT-KR/auto-tier` does the same.

In the desktop app, click **+** next to the prompt box, then **Plugins → Add marketplace**, enter `TRIDENT-KR/auto-tier`, and choose **Add plugin**.

The setup interview opens on your next message. If it does not appear in the session you installed from, start a new session or restart the app.

## Setup

The first message after installation opens a short interview. Choosing the default setup applies it immediately; choosing to adjust walks through each setting.

| Setting | Default | Options |
| --- | --- | --- |
| Automatic selection | Model and effort | Model and effort, effort only, model only |
| Models it may choose | Haiku, Sonnet, Opus, Fable | Any subset; leave out models your plan does not include |
| Highest effort | xhigh, on Fable only | xhigh (Fable only), high |
| Sessions it manages | Sessions that start on Opus or Sonnet at medium | That, or every new session |
| Subagents and delegation rules | On | On, off |

The default is the configuration the author uses day to day.

Every question also accepts free text under **Other**. A judge call reads it and maps it onto the settings above; anything the settings cannot express, such as how you like work divided, is kept as a short note in the main session's system prompt. For example: *"No Fable, effort up to high, and always send reviews to fable-senior."*

The last question asks whether you would like to star this repository. **Star it** stars it once with the `gh` account signed in on your machine; if `gh` is unavailable, you get the link instead. The question is asked only once.

Closing the interview runs that session on the default setup and asks again next session. Run `/tier setup` at any time to redo it.

## Commands

| Command | Effect |
| --- | --- |
| `/tier` | Show the chosen model and effort, the number of judgments, and the app settings |
| `/tier off` | Stop automatic selection for this session |
| `/tier on` | Turn automatic effort back on for this session |
| `/tier setup` | Run the setup interview again |

## Subagents

The plugin ships three subagents. With delegation rules on, six lines describing when to use them are added to the main session's system prompt, so `CLAUDE.md` needs no changes.

| Agent | Model, effort | Use |
| --- | --- | --- |
| `auto-tier:Explore` | Haiku, low | Read-only search: finding files, reading logs, summarizing |
| `auto-tier:worker` | Sonnet, medium | Clearly scoped subtasks and test runs |
| `auto-tier:fable-senior` | Fable 5.2, xhigh | Read-only second opinions on hard decisions |

Subagents that name a model in their definition run on that model. A `general-purpose` subagent, which names none, inherits the model auto-tier chose for the session.

## Desktop app and CLI

Both run the same logic. They differ in how the app's own model and effort pickers are kept in sync.

- **Desktop app.** When the chosen model differs from the picker, auto-tier fills `/model <id>` into an empty prompt box; pressing Enter updates the picker. The request itself already uses the chosen model. The status line under the prompt shows the model and effort actually sent.
- **CLI.** auto-tier only updates the status line. In the terminal, `/model` and `/effort` also change the default for new sessions, so it never fills them in.

## Recommended settings

The author also uses the following in `~/.claude/settings.json`. The plugin does not modify your settings; merge these yourself if you want them.

```json
{
  "maxEffortLevel": "xhigh",
  "modelSettings": { "claude-opus-5-6": { "effortLevel": "medium", "autoCompactWindow": 400000 } },
  "env": { "ANTHROPIC_DEFAULT_FABLE_MODEL": "claude-fable-5-2" }
}
```

## Privacy and cost

- Judge calls run on your own account. Each sends the first 3,000 and last 1,500 characters of your message, plus a short excerpt of the previous exchange, to Haiku 5.5.
- Before switching to a model, a one-token call checks that your account can use it. If a 5.6 model is not available to your account, the 5.5 model of the same tier is used instead.
- Free text entered in the setup interview is sent once, the same way, to be mapped onto settings.
- Settings and the judgment log stay in Claude Code's local plugin store. Nothing is sent to any other service, and the plugin collects no telemetry. It never reads or stores API keys.
- `gh` runs only if you choose to star the repository, and only once.

## Other agents

Codex and Antigravity are not supported. Neither exposes a hook that can change the model of an individual request, so the automatic part of auto-tier cannot be reproduced there.

`portable/` holds an experimental stand-in: a `SKILL.md` that applies the same criteria and tells you when the current model or effort looks wrong for the task, and a rules snippet for `AGENTS.md`. It cannot switch anything itself.

| Agent | Copy `portable/skills/auto-tier-guide` to |
| --- | --- |
| Codex | `~/.agents/skills/` or a repository's `.agents/skills/` |
| Antigravity | `~/.gemini/config/skills/` or a workspace's `.agents/skills/` |

## Uninstall

```
/plugin uninstall auto-tier
```

## Development

```bash
node tests/mock-test.mjs hooks/register.js   # mock tests, no engine needed
claude plugin validate .
claude --plugin-dir .                        # run a session on the working copy
```

`scripts/baseline_usage.py` and `scripts/effort_stats.py` summarize token usage by model from local session logs. They are read-only, and their costs are API list-price estimates, not subscription usage.

Tested on Claude Code 2.1.336. auto-tier depends on the hooks-module API, so re-run the tests after upgrading Claude Code.

## Acknowledgements

The judging structure and parts of the effort guidelines are adapted from [pilot](https://github.com/somegee/somegee-skills) by somegee and [effortless](https://github.com/HeyCubit/effortless) by HeyCubit, both MIT-licensed. Their copyright and permission notices are reproduced in [NOTICE](NOTICE).

## License

[MIT](LICENSE). auto-tier is an independent project, not affiliated with or endorsed by Anthropic. Claude is a trademark of Anthropic.
