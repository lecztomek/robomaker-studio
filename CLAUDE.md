# RoboMaker Studio

## Token budget & delegation

Goal: minimum total tokens (incl. cached). Main session stays on Opus (keeps prompt cache).

Delegate only when it saves tokens — a subagent starts cold, so tiny lookups (1–2 Grep/Read calls) are cheaper done directly in the main session.

| Task | Agent | Model |
|---|---|---|
| Find files/symbols, explore repo, read logs, simple mechanical tasks | `scout` | Haiku |
| Implement from clear spec, refactor, tests, code review | `builder` | Sonnet |
| Architecture, hard debugging, design trade-offs | `architect` | Opus |

Rules:
- Pass only necessary context: goal, exact files/paths, constraints, expected output format. Never paste whole files the agent can read itself.
- Require concise results (agents' prompts enforce length limits).
- One agent at a time by default; parallel only for truly independent, large tasks.
- Don't re-analyze what an agent already returned; don't ask two agents the same question.
- Main session: keep replies short, avoid re-reading files already in context.
