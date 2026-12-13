// Runs Claude through the Claude Code CLI (`claude -p`) so generation uses the owner's
// Claude subscription instead of an API key. Requires `claude` on PATH (or CLAUDE_BIN set
// to its full path) and a login (`claude` once, interactively).
import { execFile } from 'node:child_process';
import { SYSTEM, parseJSON } from './tree-prompt.mjs';

// Sonnet 5.5: same node quality as Opus in testing at a third of the latency (7-9 s vs 25 s per call).
const MODEL = process.env.MEDLEARN_MODEL || process.env.ROUNDS_MODEL || 'claude-sonnet-5-5';
// On Windows the native installer gives claude.exe, which is found on PATH as `claude`.
// Set CLAUDE_BIN in .env.local if it lives somewhere PATH does not reach.
const CLAUDE = process.env.CLAUDE_BIN || 'claude';

export function askClaude(prompt, { model = MODEL, timeoutMs = 180_000, system = SYSTEM } = {}) {
  return new Promise((resolve, reject) => {
    // The prompt goes in on stdin, not as an argument: Windows caps a command line at
    // about 32,000 characters, and quiz prompts can be longer than that.
    const args = ['-p', '--output-format', 'json', '--max-turns', '1', '--model', model,
      '--system-prompt', system, '--tools', '', '--no-session-persistence'];
    // Strip the variables that mark a nested Claude Code session, so the CLI runs standalone.
    const env = { ...process.env };
    for (const k of Object.keys(env)) if (k === 'CLAUDECODE' || k.startsWith('CLAUDE_CODE_')) delete env[k];
    const child = execFile(CLAUDE, args, { env, timeout: timeoutMs, maxBuffer: 10 * 1024 * 1024, windowsHide: true }, (err, stdout, stderr) => {
      if (err) {
        if (err.code === 'ENOENT') {
          return reject(new Error(`could not find the Claude Code CLI ("${CLAUDE}"). Install Claude Code, or set CLAUDE_BIN in .env.local to the full path of claude.exe.`));
        }
        return reject(new Error(`claude failed: ${err.message} ${String(stderr).slice(0, 300)}`));
      }
      let out;
      try { out = JSON.parse(stdout); } catch { return reject(new Error('claude returned non-JSON: ' + String(stdout).slice(0, 200))); }
      if (out.is_error || out.subtype === 'error') return reject(new Error('claude error: ' + (out.result || out.error || out.subtype)));
      try { resolve({ data: parseJSON(out.result), usage: out.usage, model: out.modelUsage ? Object.keys(out.modelUsage)[0] : model, ms: out.duration_api_ms }); }
      catch (e) { reject(new Error(`unparseable reply: ${e.message}: ${String(out.result).slice(0, 200)}`)); }
    });
    child.stdin.on('error', () => { /* reported through the callback above */ });
    child.stdin.end(prompt);
  });
}
