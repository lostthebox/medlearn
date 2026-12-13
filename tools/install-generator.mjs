#!/usr/bin/env node
// Picks the right installer for this computer: a scheduled task on Windows,
// a LaunchAgent on macOS.   node tools/install-generator.mjs [uninstall]
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const mode = process.argv[2] === 'uninstall' ? 'uninstall' : 'install';

let r;
if (process.platform === 'win32') {
  r = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File',
    path.join(here, 'install-generator.ps1'), mode], { stdio: 'inherit' });
} else if (process.platform === 'darwin') {
  r = spawnSync('sh', [path.join(here, 'install-generator.sh'), ...(mode === 'uninstall' ? ['uninstall'] : [])], { stdio: 'inherit' });
} else {
  console.error('No installer for this system yet: run "npm run generator" in a terminal instead.');
  process.exit(1);
}
process.exit(r.status ?? 1);
