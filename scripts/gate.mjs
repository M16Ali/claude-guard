#!/usr/bin/env node
import { readFileSync, existsSync, unlinkSync, appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const input = JSON.parse(readFileSync(0, 'utf8'));
const project = input.cwd || input.workspace?.current_dir || input.workspace?.project_dir;
if (!project) process.exit(0);

const usagePath = join(project, '.claude', 'context', '.usage.json');
if (!existsSync(usagePath)) process.exit(0);

const overridePath = join(project, '.claude', 'context', '.guard-override');
if (existsSync(overridePath)) {
  try { unlinkSync(overridePath); } catch {}
  process.exit(0);
}

let usage;
try { usage = JSON.parse(readFileSync(usagePath, 'utf8')); } catch { process.exit(0); }

const cfgPath = join(project, '.claude', 'guard.json');
let cfg = {};
if (existsSync(cfgPath)) { try { cfg = JSON.parse(readFileSync(cfgPath, 'utf8')); } catch {} }
const num = (envKey, cfgKey, def) => Number(process.env[envKey] ?? cfg[cfgKey] ?? def);
const TH_5H = num('CLAUDE_GUARD_TH_5H', 'th_5h', 90);
const TH_7D = num('CLAUDE_GUARD_TH_7D', 'th_7d', 90);

const w5 = usage.rate_limits?.five_hour;
const w7 = usage.rate_limits?.seven_day;
let breach = null;
if (typeof w5?.used_percentage === 'number' && w5.used_percentage > TH_5H) {
  breach = { window: '5-hour', pct: w5.used_percentage, resetsAt: w5.resets_at };
} else if (typeof w7?.used_percentage === 'number' && w7.used_percentage > TH_7D) {
  breach = { window: '7-day', pct: w7.used_percentage, resetsAt: w7.resets_at };
}
if (!breach) process.exit(0);

const prompt = input.prompt ?? '';
try {
  const openQ = join(project, '.claude', 'context', 'open-questions.md');
  mkdirSync(join(project, '.claude', 'context'), { recursive: true });
  const line = `- [paused ${new Date().toISOString()}] ${prompt.replace(/\n/g, ' ').slice(0, 200)}\n`;
  appendFileSync(openQ, line);
} catch {}

let scheduled = false;
let scheduleError = '';
if (breach.resetsAt) {
  const scheduler = new URL('./scheduler.mjs', import.meta.url).pathname;
  const r = spawnSync(process.execPath, [scheduler, 'enqueue', project, String(breach.resetsAt), breach.window], { encoding: 'utf8' });
  scheduled = r.status === 0;
  if (!scheduled) scheduleError = (r.stderr || r.error?.message || `exit ${r.status}`).toString().trim();
}

const when = breach.resetsAt ? new Date(breach.resetsAt * 1000).toLocaleString() : 'unknown';
process.stderr.write(`⏸  claude-guard paused this prompt.\n`);
process.stderr.write(`   ${breach.window} usage: ${breach.pct.toFixed(1)}%  ·  resets at ${when}\n`);
if (scheduled) {
  process.stderr.write(`   Auto-resume scheduled. Override once with /guard-resume.\n`);
} else if (breach.resetsAt) {
  process.stderr.write(`   Auto-resume scheduling FAILED: ${scheduleError}. Override with /guard-resume.\n`);
} else {
  process.stderr.write(`   No reset time in usage data — no auto-resume scheduled. Override with /guard-resume.\n`);
}
process.exit(2);
