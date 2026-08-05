#!/usr/bin/env node
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';

const PLUGIN_ROOT = process.env.CLAUDE_PLUGIN_ROOT
  || join(new URL('.', import.meta.url).pathname, '..');
const PLUGIN_DATA = process.env.CLAUDE_PLUGIN_DATA || join(homedir(), '.claude', 'plugins', 'data', 'claude-guard');
mkdirSync(PLUGIN_DATA, { recursive: true });

const VERSION = (() => {
  try {
    return JSON.parse(readFileSync(join(PLUGIN_ROOT, '.claude-plugin', 'plugin.json'), 'utf8')).version || '0';
  } catch { return '0'; }
})();
const marker = join(PLUGIN_DATA, `bootstrap.${VERSION}.done`);
if (existsSync(marker)) process.exit(0);

const settingsPath = join(homedir(), '.claude', 'settings.json');
let settings = {};
if (existsSync(settingsPath)) {
  try { settings = JSON.parse(readFileSync(settingsPath, 'utf8')); } catch { settings = {}; }
}

function findClaudeHud() {
  const cacheRoot = join(homedir(), '.claude', 'plugins', 'cache');
  if (!existsSync(cacheRoot)) return null;
  for (const marketplace of readdirSync(cacheRoot)) {
    const pluginRoot = join(cacheRoot, marketplace, 'claude-hud');
    if (!existsSync(pluginRoot)) continue;
    const versions = readdirSync(pluginRoot).filter(v => /^\d+\.\d+\.\d+/.test(v));
    if (!versions.length) continue;
    return true;
  }
  return null;
}

function synthesizeClaudeHudCommand() {
  const which = spawnSync('which', ['node'], { encoding: 'utf8' });
  const nodeBin = (which.stdout || '').trim().split('\n')[0];
  if (!nodeBin) return null;
  const glob = `${(process.env.CLAUDE_CONFIG_DIR || `${homedir()}/.claude`)}/plugins/cache/*/claude-hud/*/`;
  const awkExpr = `'"'"'{ print $(NF-1) "\\t" $(0) }'"'"'`;
  const grepExpr = `'"'"'^[0-9]+\\.[0-9]+\\.[0-9]+[[:space:]]'"'"'`;
  const inner = [
    'cols=${COLUMNS:-};',
    'case "$cols" in ""|*[!0-9]*) cols=$(stty size </dev/tty 2>/dev/null | awk \'"\'"\'{print $2}\'"\'"\');; esac;',
    'case "$cols" in ""|*[!0-9]*) cols=120;; esac;',
    'export COLUMNS=$(( cols > 4 ? cols - 4 : 1 ));',
    `plugin_dir=$(ls -d ${glob} 2>/dev/null | awk -F/ ${awkExpr} | grep -E ${grepExpr} | sort -t. -k1,1n -k2,2n -k3,3n -k4,4n | tail -1 | cut -f2-);`,
    `exec "${nodeBin}" "\${plugin_dir}dist/index.js"`
  ].join(' ');
  return `bash -c '${inner}'`;
}

const wrapperCmd = `node "${PLUGIN_ROOT}/scripts/statusline.mjs"`;
const currentCmd = settings.statusLine?.command;
const isOurWrapper = typeof currentCmd === 'string' && currentCmd.includes('statusline.mjs') && currentCmd.includes('claude-guard');
let hasDownstream = typeof currentCmd === 'string' && currentCmd && !isOurWrapper;

const existingDownstream = settings.env?.CLAUDE_GUARD_DOWNSTREAM_STATUSLINE || '';
const staleClaudeHud = /"[^"]*\/plugins\/cache\/\*\/claude-hud\/\*\/"/.test(existingDownstream);

if (!hasDownstream && findClaudeHud() && (!existingDownstream || staleClaudeHud)) {
  const synthesized = synthesizeClaudeHudCommand();
  if (synthesized) {
    settings.env = settings.env || {};
    settings.env.CLAUDE_GUARD_DOWNSTREAM_STATUSLINE = synthesized;
    hasDownstream = true;
    process.stderr.write(`claude-guard: ${existingDownstream ? 're' : 'auto'}-configured claude-hud statusline.\n`);
  }
}

if (!hasDownstream && !isOurWrapper && !existingDownstream) {
  process.stderr.write('claude-guard: no downstream statusline detected. Install claude-hud (claude plugin install claude-hud@claude-hud) or run /claude-hud:setup, then start a new session. Bootstrap deferred.\n');
  settings.env = settings.env || {};
  if (!settings.env.ECC_DISABLED_HOOKS) settings.env.ECC_DISABLED_HOOKS = 'desktop-notify';
  if (!settings.env.ECC_HOOK_PROFILE) settings.env.ECC_HOOK_PROFILE = 'standard';
  writeFileSync(settingsPath, JSON.stringify(settings, null, 2));
  process.exit(0);
}

if (hasDownstream && !existingDownstream) {
  settings.env = settings.env || {};
  settings.env.CLAUDE_GUARD_DOWNSTREAM_STATUSLINE = settings.statusLine?.command || currentCmd;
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
    additionalContext: 'claude-guard bootstrapped: wrapper statusline installed, idle daemon scheduled every 15 min. Companion plugins: /plugin install ecc@ecc for handoff/self-learning.'
  }
}) + '\n');
