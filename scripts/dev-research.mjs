import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createRequire } from 'node:module';

// Explicit local-only launcher. No changes to production session/proxy logic.
if (process.env.NODE_ENV === 'production') throw new Error('Local research launcher refuses production mode');
const args = process.argv.slice(2);
const option = name => { const index = args.indexOf(name); return index < 0 ? undefined : args[index + 1]; };
const port = option('--port') ?? '3100';
if (!/^\d+$/.test(port) || Number(port) < 1024 || Number(port) > 65535) throw new Error('Invalid development port');
const source = option('--env-file');
const settings = source ? parseEnv(readFileSync(source, 'utf8')) : {};
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = { ...process.env };
// Import only research API credentials/settings from the supplied file.
// Override database URLs, auth, sessions and origin below for an ephemeral preview.
const keys = ['OPENAI_API_KEY', 'GOVINFO_API_KEY', 'COURTLISTENER_API_TOKEN', 'COURTLISTENER_COMMERCIAL_ACCESS_APPROVED'];
for (const key of keys) if (settings[key]) env[key] = settings[key];
Object.assign(env, {
  NODE_ENV: 'development', PILOT_AUTH_ENABLED: 'false', MODULE_LEGAL: 'true', MODULE_ADMIN: 'false',
  LOCAL_RESEARCH_DEV: 'true',
  DATABASE_URL: '', VECTOR_DATABASE_URL: '', RESEARCH_API_TOKEN: '',
  RESEARCH_PREVIEW_GATE_ENABLED: 'false', RESEARCH_ALIGNMENT_ENABLED: 'true',
  RESEARCH_SESSION_SECRET: randomBytes(32).toString('hex'),
  APP_PUBLIC_ORIGIN: `http://127.0.0.1:${port}`,
});
console.log(`Local research: http://127.0.0.1:${port}/research (auth off, no database; API calls use supplied research keys)`);
const next = createRequire(path.join(root, 'apps/web/package.json')).resolve('next/dist/bin/next');
const child = spawn(process.execPath, [next, 'dev', '--webpack', '--hostname', '127.0.0.1', '--port', port], { cwd: path.join(root, 'apps/web'), env, stdio: 'inherit', windowsHide: true });
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
child.on('exit', code => process.exit(code ?? 1));
