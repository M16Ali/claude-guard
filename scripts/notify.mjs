#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { platform } from 'node:os';

const message = process.argv.slice(2).join(' ');
if (!message) process.exit(0);

const p = platform();
if (p === 'darwin') {
  const script = `display notification "${message.replace(/"/g, '\\"')}" with title "claude-guard"`;
  spawnSync('osascript', ['-e', script], { stdio: 'ignore' });
} else if (p === 'linux') {
  spawnSync('notify-send', ['claude-guard', message], { stdio: 'ignore' });
} else if (p === 'win32') {
  const ps = `New-BurntToastNotification -Text "claude-guard","${message.replace(/"/g, '`"')}"`;
  const r = spawnSync('powershell', ['-NoProfile', '-Command', ps], { stdio: 'ignore' });
  if (r.status !== 0) spawnSync('msg', ['*', `claude-guard: ${message}`], { stdio: 'ignore' });
}
