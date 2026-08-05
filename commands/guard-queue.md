---
description: Append a research task to the idle-agent queue for this project.
argument-hint: "<task description>"
---

Append the user's task ("$ARGUMENTS") as a new checkbox line to `.claude/research-queue.md` in the current project. Create the file if it doesn't exist, with this header:

```
# Idle research queue

The claude-guard idle daemon pops the top unchecked item when 5h/7d usage is
below the safe thresholds and writes results to `.claude/research-results/`.
```

Then list the current queue (unchecked items only) so the user can see what's pending.
