#!/usr/bin/env node
import { readFileSync, writeFileSync, existsSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { spawnSync } from 'node:child_process';

const PLUGIN_ROOT = process.env.CLAUDE_PLUGIN_ROOT || join(new URL('.', import.meta.url).pathname, '..');

const scheduler = join(PLUGIN_ROOT, 'scripts', 'scheduler.mjs');
spawnSync(process.execPath, [scheduler, 'remove-all'], { stdio: 'inherit' });

const settingsPath = join(homedir(), '.claude', 'settings.json');
if (existsSync(settingsPath)) {
  try {
    const settings = JSON.parse(readFileSync(settingsPath, 'utf8'));
    if (settings.statusLine?.command?.includes('statusline.mjs')) {
      const downstream = settings.env?.CLAUDE_GUARD_DOWNSTREAM_STATUSLINE;
      if (downstream) {
        settings.statusLine = { type: 'command', command: downstream };
        delete settings.env.CLAUDE_GUARD_DOWNSTREAM_STATUSLINE;
      } else {
        delete settings.statusLine;
      }
    }
    if (settings.env?.ECC_DISABLED_HOOKS === 'desktop-notify') delete settings.env.ECC_DISABLED_HOOKS;
    if (settings.env?.ECC_HOOK_PROFILE === 'standard') delete settings.env.ECC_HOOK_PROFILE;
    if (settings.env && Object.keys(settings.env).length === 0) delete settings.env;
    writeFileSync(settingsPath, JSON.stringify(settings, null, 2));
  } catch (e) {
    process.stderr.write(`Could not clean up ~/.claude/settings.json: ${e.message}\n`);
  }
}

const marker = join(homedir(), '.claude', 'plugins', 'data', 'claude-guard', 'bootstrap.done');
if (existsSync(marker)) { try { unlinkSync(marker); } catch {} }

process.stdout.write('claude-guard: uninstall cleanup complete.\n');
