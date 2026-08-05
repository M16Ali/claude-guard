---
description: Show current 5-hour and 7-day quota, thresholds, and any scheduled resumes.
---

Read the JSON file at `.claude/context/.usage.json` in the current project. Extract:

- `rate_limits.five_hour.used_percentage` and `resets_at`
- `rate_limits.seven_day.used_percentage` and `resets_at`

Then run `node "${CLAUDE_PLUGIN_ROOT}/scripts/scheduler.mjs" list` to see any pending resume entries.

Also read `.claude/guard.json` if it exists (or fall back to env vars `CLAUDE_GUARD_TH_5H` / `CLAUDE_GUARD_TH_7D`, default 90) to show the configured thresholds.

Present a compact markdown table:

| Window | Used | Threshold | Resets at |
|---|---|---|---|

Then list any scheduled resume entries with human-readable timestamps. If `.usage.json` is missing, say so and explain that the wrapper statusline will populate it after the first API response.
