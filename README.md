# claude-guard

Pre-emptively pause Claude Code sessions before they burn through the 5-hour
or 7-day Pro/Max rate limit, automatically resume when quota resets, and use
otherwise-wasted subscription capacity to grind through an idle-research
queue.

## Install (in this order)

The order matters — claude-guard needs claude-hud's statusline already
installed so it can wrap it. Skipping ahead will make claude-guard's
`SessionStart` bootstrap defer until a downstream statusline exists.

1. **claude-hud** (rate-limit + context statusline)

    ```
    claude plugin marketplace add jarrodwatts/claude-hud
    claude plugin install claude-hud@claude-hud
    ```

    Then start a session and run `/claude-hud:setup` — this writes
    claude-hud's statusline command to `~/.claude/settings.json`.

2. **ECC** (session-handoff + continuous learning)

    ```
    claude plugin marketplace add affaan-m/ECC
    claude plugin install ecc@ecc
    ```

3. **claude-guard** (this plugin)

    Once published to a marketplace, `/plugin install claude-guard`.
    For now, load in place with `claude --plugin-dir <path-to-this-dir>`.

4. **T3 Code** (remote control from phone/other machines — optional)

    Native desktop app, not a Claude Code plugin:

    ```
    brew install --cask t3-code           # macOS
    winget install T3Tools.T3Code         # Windows
    yay -S t3code-bin                     # Arch
    npx t3@latest                         # try without installing
    ```

After the first `claude` session with claude-guard enabled and a downstream
statusline present, the `SessionStart` bootstrap:

- moves your existing statusline into `env.CLAUDE_GUARD_DOWNSTREAM_STATUSLINE`
- installs claude-guard's wrapper as the top-level statusline (which
  tees usage JSON to `.usage.json` then execs the downstream)
- sets `ECC_DISABLED_HOOKS=desktop-notify` and `ECC_HOOK_PROFILE=standard`
  to keep coexistence clean.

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
