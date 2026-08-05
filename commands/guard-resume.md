---
description: Override the pause gate for the next prompt in this project.
---

Create the sentinel file `.claude/context/.guard-override` in the current project (empty file is fine). The next prompt's `UserPromptSubmit` gate will detect the sentinel, delete it, and allow the prompt through even if quota is over threshold.

Confirm to the user: "Gate overridden for the next prompt only. Subsequent prompts are gated again." Warn them that overriding will spill into extra credits if the quota is truly exhausted.
