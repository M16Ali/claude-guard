# claude-guard

Pre-emptively pause Claude Code sessions before they burn through the 5-hour
or 7-day Pro/Max rate limit, automatically resume when quota resets, and use
otherwise-wasted subscription capacity to grind through an idle-research
queue.

## Install

One command:

```
curl -fsSL https://raw.githubusercontent.com/M16Ali/claude-guard/main/install.sh | bash
```

Then start `claude` once. On first launch, claude-guard's `SessionStart`
bootstrap:

- auto-configures claude-hud's statusline (no manual `/claude-hud:setup` needed)
- wraps it so usage JSON is teed into `.claude/context/.usage.json`
- sets `ECC_DISABLED_HOOKS=desktop-notify` and `ECC_HOOK_PROFILE=standard`
  to keep coexistence with ECC clean
- registers the idle-research daemon (every 15 min)

If the HUD ever goes blank, the wrapper prints a yellow warning above a
compact fallback line telling you to run `/claude-hud:setup` — that's the
recovery command for any drift in claude-hud's setup format.

### Manual install (if you'd rather not pipe curl to bash)

```
claude plugin marketplace add jarrodwatts/claude-hud
claude plugin install claude-hud@claude-hud
claude plugin marketplace add affaan-m/ECC
claude plugin install ecc@ecc
claude plugin marketplace add m16ali/claude-guard
claude plugin install claude-guard@claude-guard
brew install --cask t3-code    # macOS remote-control app, optional
```

## Configuration

Environment variables (set in `~/.claude/settings.json` under `env`, or in your shell):

| Variable | Default | Meaning |
|---|---|---|
| `CLAUDE_GUARD_TH_5H` | `90` | Block prompts when 5-hour usage exceeds this %. |
| `CLAUDE_GUARD_TH_7D` | `90` | Block prompts when 7-day usage exceeds this %. |
| `CLAUDE_GUARD_IDLE_5H` | `40` | Idle daemon runs only when 5h usage is below this %. |
| `CLAUDE_GUARD_IDLE_7D` | `60` | Idle daemon runs only when 7d usage is below this %. |

Per-project overrides go in `<project>/.claude/guard.json` with the same keys
lowercased (`th_5h`, `th_7d`, `idle_5h`, `idle_7d`).

## How it works

1. **Statusline tee.** claude-guard installs a Node.js statusline script into
   your user settings that atomically writes each render's stdin JSON to
   `<project>/.claude/context/.usage.json`, then execs claude-hud so its
   rendering is unchanged.
2. **`UserPromptSubmit` gate.** Before every prompt, `gate.mjs` reads
   `.usage.json`. If either window exceeds its threshold, the gate exits
   with code 2 (blocks the prompt), prints a human-readable pause message,
   and schedules an OS entry to auto-resume when the triggering window resets.
   Missing data → fail-open (never blocks).
3. **Auto-resume.** A launchd (macOS) / systemd `--user` (Linux) /
   `schtasks` (Windows) one-shot entry fires at `resets_at`, posts a
   "quota reset — safe to resume" notification, and runs `claude --continue`
   in the paused project directory.
4. **Idle research.** A recurring OS entry ticks every 15 minutes. If both
   windows are below the idle thresholds and no `claude` process is running
   in the target project, the daemon pops the next task from
   `<project>/.claude/research-queue.md` and runs it, writing the answer to
   `<project>/.claude/research-results/`.

## Slash commands

- `/guard-status` — show current usage and any scheduled resumes.
- `/guard-queue <task>` — append a research task to the queue.
- `/guard-resume` — override the gate for the next prompt.

## Uninstall

```
/plugin uninstall claude-guard
```

Removal takes down all scheduled entries (recurring idle + any pending
one-shot resumes). To also remove the wrapper statusline block from
`~/.claude/settings.json`, run
`node "$(claude plugin show claude-guard --path)/scripts/uninstall.mjs"`
before uninstalling.
