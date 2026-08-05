#!/usr/bin/env node
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { execFileSync } from 'node:child_process';

const PLUGIN_ROOT = process.env.CLAUDE_PLUGIN_ROOT;
const PLUGIN_DATA = process.env.CLAUDE_PLUGIN_DATA || join(homedir(), '.claude', 'plugins', 'data', 'claude-guard');
mkdirSync(PLUGIN_DATA, { recursive: true });

const marker = join(PLUGIN_DATA, 'bootstrap.done');
if (existsSync(marker)) process.exit(0);

const settingsPath = join(homedir(), '.claude', 'settings.json');
let settings = {};
if (existsSync(settingsPath)) {
  try { settings = JSON.parse(readFileSync(settingsPath, 'utf8')); } catch { settings = {}; }
}

const wrapperCmd = `node "${PLUGIN_ROOT}/scripts/statusline.mjs"`;
const currentCmd = settings.statusLine?.command;
const isOurWrapper = typeof currentCmd === 'string' && currentCmd.includes('statusline.mjs') && currentCmd.includes('claude-guard');
const hasDownstream = typeof currentCmd === 'string' && currentCmd && !isOurWrapper;

if (!hasDownstream && !isOurWrapper) {
  process.stderr.write('claude-guard: no downstream statusline detected. Run /claude-hud:setup first, then start a new session so claude-guard can wrap it. Setup deferred.\n');
  settings.env = settings.env || {};
  if (!settings.env.ECC_DISABLED_HOOKS) settings.env.ECC_DISABLED_HOOKS = 'desktop-notify';
  if (!settings.env.ECC_HOOK_PROFILE) settings.env.ECC_HOOK_PROFILE = 'standard';
  writeFileSync(settingsPath, JSON.stringify(settings, null, 2));
  process.exit(0);
}

if (hasDownstream) {
  settings.env = settings.env || {};
  if (!settings.env.CLAUDE_GUARD_DOWNSTREAM_STATUSLINE) {
    settings.env.CLAUDE_GUARD_DOWNSTREAM_STATUSLINE = currentCmd;
  }
}
settings.statusLine = { type: 'command', command: wrapperCmd, padding: settings.statusLine?.padding ?? 0 };

settings.env = settings.env || {};
if (!settings.env.ECC_DISABLED_HOOKS) settings.env.ECC_DISABLED_HOOKS = 'desktop-notify';
if (!settings.env.ECC_HOOK_PROFILE) settings.env.ECC_HOOK_PROFILE = 'standard';

writeFileSync(settingsPath, JSON.stringify(settings, null, 2));

try {
  const scheduler = join(PLUGIN_ROOT, 'scripts', 'scheduler.mjs');
  const daemon = join(PLUGIN_ROOT, 'scripts', 'idle-daemon.mjs');
  execFileSync(process.execPath, [scheduler, 'enqueue-recurring', 'idle-daemon', '15', `${process.execPath} "${daemon}"`], { stdio: 'ignore' });
} catch (e) {
  process.stderr.write(`claude-guard: could not register idle daemon (${e.message}). Run manually: node ${PLUGIN_ROOT}/scripts/scheduler.mjs enqueue-recurring idle-daemon 15 '${process.execPath} ${PLUGIN_ROOT}/scripts/idle-daemon.mjs'\n`);
}

writeFileSync(marker, new Date().toISOString());

process.stdout.write(JSON.stringify({
  hookSpecificOutput: {
    hookEventName: 'SessionStart',
    additionalContext: 'claude-guard bootstrapped: wrapper statusline installed to ~/.claude/settings.json, idle daemon scheduled every 15 min. Companion plugins to install if you have not: /plugin install claude-hud and /plugin install ecc@ecc.'
  }
}) + '\n');
