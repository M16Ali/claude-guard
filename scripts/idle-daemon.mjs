#!/usr/bin/env node
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { homedir } from 'node:os';
import { spawnSync } from 'node:child_process';

const FORCE = process.argv.includes('--force');
const LOG_ONLY = process.argv.includes('--dry-run');

const registryPath = join(homedir(), '.claude', 'plugins', 'data', 'claude-guard', 'projects.json');
if (!existsSync(registryPath)) process.exit(0);

let projects = [];
try { projects = JSON.parse(readFileSync(registryPath, 'utf8')); } catch { process.exit(0); }

const num = (envKey, cfgKey, cfg, def) => Number(process.env[envKey] ?? cfg[cfgKey] ?? def);

function claudeIsRunningIn(project) {
  const r = spawnSync('pgrep', ['-af', 'claude'], { encoding: 'utf8' });
  if (r.status !== 0) return false;
  return (r.stdout || '').split('\n').some(line => line.includes(project));
}

function nextTask(queuePath) {
  if (!existsSync(queuePath)) return null;
  const lines = readFileSync(queuePath, 'utf8').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^-\s+\[\s\]\s+(.*)$/);
    if (m) return { index: i, task: m[1], all: lines };
  }
  return null;
}

function markDone(queuePath, next, resultPath) {
  next.all[next.index] = next.all[next.index].replace(/^- \[ \] /, `- [x] `) + ` → ${resultPath}`;
  writeFileSync(queuePath, next.all.join('\n'));
}

for (const project of projects) {
  const usagePath = join(project, '.claude', 'context', '.usage.json');
  const queuePath = join(project, '.claude', 'research-queue.md');
  if (!existsSync(queuePath)) continue;

  let usage = {};
  if (existsSync(usagePath)) {
    try { usage = JSON.parse(readFileSync(usagePath, 'utf8')); } catch {}
  }
  const cfgPath = join(project, '.claude', 'guard.json');
  let cfg = {};
  if (existsSync(cfgPath)) { try { cfg = JSON.parse(readFileSync(cfgPath, 'utf8')); } catch {} }
  const IDLE_5H = num('CLAUDE_GUARD_IDLE_5H', 'idle_5h', cfg, 40);
  const IDLE_7D = num('CLAUDE_GUARD_IDLE_7D', 'idle_7d', cfg, 60);

  const w5 = usage.rate_limits?.five_hour?.used_percentage;
  const w7 = usage.rate_limits?.seven_day?.used_percentage;
  const belowIdle = (typeof w5 !== 'number' || w5 < IDLE_5H) && (typeof w7 !== 'number' || w7 < IDLE_7D);

  if (!FORCE && !belowIdle) continue;
  if (claudeIsRunningIn(project)) continue;

  const next = nextTask(queuePath);
  if (!next) continue;

  const resultsDir = join(project, '.claude', 'research-results');
  mkdirSync(resultsDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const slug = next.task.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40).replace(/^-+|-+$/g, '');
  const resultPath = join(resultsDir, `${stamp}-${slug || 'task'}.md`);

  if (LOG_ONLY) {
    process.stdout.write(`[dry-run] ${project} :: ${next.task}\n`);
    continue;
  }

  const cbWhich = spawnSync('which', ['claude'], { encoding: 'utf8' });
  const claudeBin = (cbWhich.stdout || 'claude').trim().split('\n')[0] || 'claude';
  const child = spawnSync(claudeBin, ['-p', next.task, '--max-turns', '20'], {
    cwd: project,
    encoding: 'utf8',
    timeout: 10 * 60 * 1000
  });

  const body = `# ${next.task}\n\n_Ran ${new Date().toISOString()} in ${project}_\n\n---\n\n${child.stdout || ''}\n${child.stderr ? `\n<!-- stderr:\n${child.stderr}\n-->\n` : ''}`;
  writeFileSync(resultPath, body);
  markDone(queuePath, next, relative(project, resultPath));
}
