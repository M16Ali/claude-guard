#!/usr/bin/env node
import { readFileSync, writeFileSync, renameSync, mkdirSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { homedir } from 'node:os';

const stdin = readFileSync(0, 'utf8');
let payload = null;
try { payload = JSON.parse(stdin); } catch { /* keep rendering, skip write */ }

if (payload) {
  const project = payload.workspace?.project_dir || payload.workspace?.current_dir || payload.cwd;
  if (project) {
    try {
      const ctxDir = join(project, '.claude', 'context');
      mkdirSync(ctxDir, { recursive: true });
      const tmp = join(ctxDir, '.usage.json.tmp');
      const dest = join(ctxDir, '.usage.json');
      writeFileSync(tmp, stdin);
      renameSync(tmp, dest);

      const registryDir = join(homedir(), '.claude', 'plugins', 'data', 'claude-guard');
      mkdirSync(registryDir, { recursive: true });
      const registryPath = join(registryDir, 'projects.json');
      let list = [];
      if (existsSync(registryPath)) {
        try { list = JSON.parse(readFileSync(registryPath, 'utf8')); } catch { list = []; }
      }
      if (!list.includes(project)) {
        list.push(project);
        writeFileSync(registryPath, JSON.stringify(list, null, 2));
      }
    } catch { /* fail-silent on write */ }
  }
}

function fallbackLine() {
  const model = payload?.model?.display_name ?? '';
  const ctx = payload?.context_window?.used_percentage;
  const w5 = payload?.rate_limits?.five_hour?.used_percentage;
  const w7 = payload?.rate_limits?.seven_day?.used_percentage;
  const parts = [];
  if (model) parts.push(`[${model}]`);
  if (typeof ctx === 'number') parts.push(`ctx ${Math.round(ctx)}%`);
  if (typeof w5 === 'number') parts.push(`5h ${Math.round(w5)}%`);
  if (typeof w7 === 'number') parts.push(`7d ${Math.round(w7)}%`);
  return parts.join(' · ');
}

const YELLOW = '\x1b[33m';
const RESET = '\x1b[0m';
function warn(msg) {
  process.stdout.write(`${YELLOW}⚠ claude-guard: ${msg}${RESET}\n`);
}

const downstream = process.env.CLAUDE_GUARD_DOWNSTREAM_STATUSLINE || '';

if (!downstream) {
  warn('HUD not set up. Run /claude-hud:setup to install claude-hud.');
  process.stdout.write(fallbackLine() + '\n');
  process.exit(0);
}

const res = spawnSync(downstream, {
  input: stdin,
  stdio: ['pipe', 'pipe', 'pipe'],
  shell: true,
  encoding: 'utf8'
});

if (res.error) {
  warn(`HUD failed to launch (${res.error.code || res.error.message}). Run /claude-hud:setup to reconfigure.`);
  process.stdout.write(fallbackLine() + '\n');
  process.exit(0);
}

const out = (res.stdout || '').replace(/\n$/, '');
if (res.status !== 0 || out.trim() === '') {
  warn(`HUD returned ${res.status === 0 ? 'no output' : `exit ${res.status}`}. Re-run /claude-hud:setup.`);
  process.stdout.write(fallbackLine() + '\n');
  process.exit(0);
}

process.stdout.write(out + '\n');
