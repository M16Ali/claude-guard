#!/usr/bin/env node
import { writeFileSync, mkdirSync, existsSync, readdirSync, unlinkSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir, platform } from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const [, , subcommand, ...rest] = process.argv;
const PLATFORM = platform();

function slug(project, window) {
  return createHash('sha1').update(project + '::' + window).digest('hex').slice(0, 12);
}

function claudeBin() {
  const which = spawnSync(PLATFORM === 'win32' ? 'where' : 'which', ['claude'], { encoding: 'utf8' });
  const first = (which.stdout || '').trim().split(/\r?\n/)[0];
  return first || 'claude';
}

function notifyCmd(project, window) {
  const msg = `claude-guard: ${window} quota reset — resuming ${project}`;
  const notify = new URL('./notify.mjs', import.meta.url).pathname;
  return `node "${notify}" "${msg.replace(/"/g, '\\"')}"`;
}

function payloadShell(project, window) {
  const cb = claudeBin();
  return `${notifyCmd(project, window)}; cd "${project.replace(/"/g, '\\"')}" && "${cb}" --continue`;
}

const DARWIN_DIR = join(homedir(), 'Library', 'LaunchAgents');
const SYSTEMD_DIR = join(homedir(), '.config', 'systemd', 'user');
const WIN_TASK_PREFIX = 'claude-guard-';

function enqueueDarwin(project, resetsAt, window) {
  mkdirSync(DARWIN_DIR, { recursive: true });
  const label = `com.claude-guard.${slug(project, window)}`;
  const path = join(DARWIN_DIR, `${label}.plist`);
  const d = new Date(resetsAt * 1000);
  const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${label}</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/bash</string>
    <string>-lc</string>
    <string>${payloadShell(project, window)}; launchctl unload "${path}" 2>/dev/null; rm -f "${path}"</string>
  </array>
  <key>StartCalendarInterval</key>
  <dict>
    <key>Year</key><integer>${d.getFullYear()}</integer>
    <key>Month</key><integer>${d.getMonth() + 1}</integer>
    <key>Day</key><integer>${d.getDate()}</integer>
    <key>Hour</key><integer>${d.getHours()}</integer>
    <key>Minute</key><integer>${d.getMinutes()}</integer>
  </dict>
  <key>RunAtLoad</key><false/>
</dict>
</plist>
`;
  writeFileSync(path, plist);
  try { execFileSync('launchctl', ['unload', path], { stdio: 'ignore' }); } catch {}
  execFileSync('launchctl', ['load', path]);
  return label;
}

function enqueueLinux(project, resetsAt, window) {
  mkdirSync(SYSTEMD_DIR, { recursive: true });
  const name = `claude-guard-${slug(project, window)}`;
  const svc = join(SYSTEMD_DIR, `${name}.service`);
  const timer = join(SYSTEMD_DIR, `${name}.timer`);
  const cleanup = `systemctl --user disable --now ${name}.timer; rm -f "${svc}" "${timer}"`;
  writeFileSync(svc, `[Unit]
Description=claude-guard resume for ${project} (${window})

[Service]
Type=oneshot
ExecStart=/bin/bash -lc '${payloadShell(project, window).replace(/'/g, "'\\''")}; ${cleanup.replace(/'/g, "'\\''")}'
`);
  const d = new Date(resetsAt * 1000).toISOString().replace('T', ' ').slice(0, 19);
  writeFileSync(timer, `[Unit]
Description=claude-guard timer for ${project} (${window})

[Timer]
OnCalendar=${d}
Persistent=true
Unit=${name}.service

[Install]
WantedBy=timers.target
`);
  execFileSync('systemctl', ['--user', 'daemon-reload']);
  execFileSync('systemctl', ['--user', 'enable', '--now', `${name}.timer`]);
  return name;
}

function enqueueWindows(project, resetsAt, window) {
  const name = `${WIN_TASK_PREFIX}${slug(project, window)}`;
  const d = new Date(resetsAt * 1000);
  const pad = n => String(n).padStart(2, '0');
  const dateStr = `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())}`;
  const timeStr = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const cb = claudeBin();
  const cmd = `powershell -NoProfile -Command "${notifyCmd(project, window).replace(/"/g, '\\"')}; Set-Location '${project.replace(/'/g, "''")}'; & '${cb}' --continue; schtasks /Delete /TN '${name}' /F"`;
  execFileSync('schtasks', ['/Create', '/SC', 'ONCE', '/TN', name, '/TR', cmd, '/ST', timeStr, '/SD', dateStr, '/F']);
  return name;
}

function enqueue(project, resetsAt, window) {
  if (PLATFORM === 'darwin') return enqueueDarwin(project, resetsAt, window);
  if (PLATFORM === 'linux') return enqueueLinux(project, resetsAt, window);
  if (PLATFORM === 'win32') return enqueueWindows(project, resetsAt, window);
  throw new Error(`Unsupported platform: ${PLATFORM}`);
}

function enqueueRecurring(name, everyMinutes, command) {
  if (PLATFORM === 'darwin') {
    mkdirSync(DARWIN_DIR, { recursive: true });
    const label = `com.claude-guard.${name}`;
    const path = join(DARWIN_DIR, `${label}.plist`);
    if (existsSync(path)) {
      try { execFileSync('launchctl', ['unload', path], { stdio: 'ignore' }); } catch {}
    }
    const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${label}</string>
  <key>ProgramArguments</key>
  <array><string>/bin/bash</string><string>-lc</string><string>${command}</string></array>
  <key>StartInterval</key><integer>${everyMinutes * 60}</integer>
  <key>RunAtLoad</key><false/>
</dict>
</plist>
`;
    writeFileSync(path, plist);
    execFileSync('launchctl', ['load', path]);
    return label;
  }
  if (PLATFORM === 'linux') {
    mkdirSync(SYSTEMD_DIR, { recursive: true });
    const svc = join(SYSTEMD_DIR, `claude-guard-${name}.service`);
    const timer = join(SYSTEMD_DIR, `claude-guard-${name}.timer`);
    writeFileSync(svc, `[Unit]
Description=claude-guard recurring ${name}

[Service]
Type=oneshot
ExecStart=/bin/bash -lc '${command.replace(/'/g, "'\\''")}'
`);
    writeFileSync(timer, `[Unit]
Description=claude-guard timer ${name}

[Timer]
OnUnitActiveSec=${everyMinutes}min
OnBootSec=${everyMinutes}min

[Install]
WantedBy=timers.target
`);
    execFileSync('systemctl', ['--user', 'daemon-reload']);
    execFileSync('systemctl', ['--user', 'enable', '--now', `claude-guard-${name}.timer`]);
    return `claude-guard-${name}`;
  }
  if (PLATFORM === 'win32') {
    const taskName = `${WIN_TASK_PREFIX}${name}`;
    execFileSync('schtasks', ['/Create', '/SC', 'MINUTE', '/MO', String(everyMinutes), '/TN', taskName, '/TR', command, '/F']);
    return taskName;
  }
  throw new Error(`Unsupported platform for recurring scheduler: ${PLATFORM}`);
}

function removeAll() {
  if (PLATFORM === 'darwin' && existsSync(DARWIN_DIR)) {
    for (const f of readdirSync(DARWIN_DIR)) {
      if (f.startsWith('com.claude-guard.') && f.endsWith('.plist')) {
        const p = join(DARWIN_DIR, f);
        try { execFileSync('launchctl', ['unload', p], { stdio: 'ignore' }); } catch {}
        try { unlinkSync(p); } catch {}
      }
    }
  } else if (PLATFORM === 'linux' && existsSync(SYSTEMD_DIR)) {
    for (const f of readdirSync(SYSTEMD_DIR)) {
      if (f.startsWith('claude-guard-') && (f.endsWith('.timer') || f.endsWith('.service'))) {
        const p = join(SYSTEMD_DIR, f);
        if (f.endsWith('.timer')) {
          try { execFileSync('systemctl', ['--user', 'disable', '--now', f], { stdio: 'ignore' }); } catch {}
        }
        try { unlinkSync(p); } catch {}
      }
    }
    try { execFileSync('systemctl', ['--user', 'daemon-reload'], { stdio: 'ignore' }); } catch {}
  } else if (PLATFORM === 'win32') {
    const list = spawnSync('schtasks', ['/Query', '/FO', 'CSV', '/NH'], { encoding: 'utf8' });
    for (const line of (list.stdout || '').split(/\r?\n/)) {
      const m = line.match(/^"([^"]+)"/);
      if (m && m[1].startsWith(WIN_TASK_PREFIX)) {
        try { execFileSync('schtasks', ['/Delete', '/TN', m[1], '/F'], { stdio: 'ignore' }); } catch {}
      }
    }
  }
}

function list() {
  const results = [];
  if (PLATFORM === 'darwin' && existsSync(DARWIN_DIR)) {
    for (const f of readdirSync(DARWIN_DIR)) {
      if (f.startsWith('com.claude-guard.') && f.endsWith('.plist')) results.push(f);
    }
  } else if (PLATFORM === 'linux' && existsSync(SYSTEMD_DIR)) {
    for (const f of readdirSync(SYSTEMD_DIR)) {
      if (f.startsWith('claude-guard-') && f.endsWith('.timer')) results.push(f);
    }
  } else if (PLATFORM === 'win32') {
    const q = spawnSync('schtasks', ['/Query', '/FO', 'CSV', '/NH'], { encoding: 'utf8' });
    for (const line of (q.stdout || '').split(/\r?\n/)) {
      const m = line.match(/^"([^"]+)"/);
      if (m && m[1].startsWith(WIN_TASK_PREFIX)) results.push(m[1]);
    }
  }
  return results;
}

switch (subcommand) {
  case 'enqueue': {
    const [project, resetsAt, window] = rest;
    console.log(enqueue(project, Number(resetsAt), window));
    break;
  }
  case 'enqueue-recurring': {
    const [name, every, ...cmd] = rest;
    console.log(enqueueRecurring(name, Number(every), cmd.join(' ')));
    break;
  }
  case 'list':
    console.log(list().join('\n'));
    break;
  case 'remove-all':
    removeAll();
    break;
  default:
    process.stderr.write(`usage: scheduler.mjs (enqueue <project> <resetsAt> <window>|enqueue-recurring <name> <everyMin> <cmd>|list|remove-all)\n`);
    process.exit(1);
}
