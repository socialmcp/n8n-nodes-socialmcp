#!/usr/bin/env node
// End-to-end check in a real n8n: loads the built node as a custom extension, imports a SocialMCP
// credential and workflows, and runs them headlessly against a real SocialMCP API.
//
//   npm run build
//   SOCIALMCP_TEST_API_KEY=... SOCIALMCP_TEST_BASE_URL=http://localhost:8787/api/v1 node test/e2e/run.mjs
//
// Needs n8n installed in .n8n-e2e (npm install n8n --prefix .n8n-e2e) and Node 24 (n8n 2.x needs it). Schedules a post a month out and
// deletes it again: nothing is published.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const work = join(root, '.n8n-e2e');
const n8n = join(work, 'node_modules/.bin/n8n');
const key = process.env.SOCIALMCP_TEST_API_KEY;
const baseUrl = process.env.SOCIALMCP_TEST_BASE_URL ?? 'http://localhost:8787/api/v1';
if (!key) throw new Error('Set SOCIALMCP_TEST_API_KEY');
if (!existsSync(n8n)) throw new Error(`n8n is not installed in ${work}`);
if (!existsSync(join(root, 'dist/nodes/SocialMcp/SocialMcp.node.js'))) throw new Error('Run npm run build first');

// A fresh n8n home each run, with the package installed where n8n looks for community packages.
const home = join(work, 'home');
rmSync(home, { recursive: true, force: true });
const pkgDir = join(home, '.n8n/nodes/node_modules/n8n-nodes-socialmcp');
mkdirSync(pkgDir, { recursive: true });
cpSync(join(root, 'dist'), join(pkgDir, 'dist'), { recursive: true });
cpSync(join(root, 'package.json'), join(pkgDir, 'package.json'));
writeFileSync(
	join(home, '.n8n/nodes/package.json'),
	JSON.stringify({ name: 'installed-nodes', private: true, dependencies: { 'n8n-nodes-socialmcp': '0.1.0' } }),
);

const env = {
	...process.env,
	N8N_USER_FOLDER: home,
	N8N_ENCRYPTION_KEY: 'e2e-only-not-a-secret',
	N8N_DIAGNOSTICS_ENABLED: 'false',
	N8N_VERSION_NOTIFICATIONS_ENABLED: 'false',
	N8N_PERSONALIZATION_ENABLED: 'false',
	N8N_COMMUNITY_PACKAGES_ENABLED: 'true',
	N8N_RUNNERS_ENABLED: 'false',
	N8N_PYTHON_RUNNER_ENABLED: 'false',
	N8N_CUSTOM_EXTENSIONS: process.env.N8N_CUSTOM_EXTENSIONS ?? '',
	GENERIC_TIMEZONE: 'Europe/Paris',
};
const cli = (...args) => execFileSync(n8n, args, { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64e6 });

const credential = [
	{
		id: 'smcpE2eCred00001',
		name: 'SocialMCP API',
		type: 'socialMcpApi',
		data: { apiKey: key, baseUrl },
	},
];
const credFile = join(home, 'credentials.json');
writeFileSync(credFile, JSON.stringify(credential));
cli('import:credentials', `--input=${credFile}`);
rmSync(credFile);

const results = {};
for (const [id, file] of [
	['smcpE2eWorkflow1', join(root, 'examples/schedule-and-cancel.json')],
	['smcpE2eWorkflow2', join(root, 'test/e2e/media.json')],
]) {
	const wf = JSON.parse(readFileSync(file, 'utf8'));
	wf.id = id;
	wf.active = false;
	for (const node of wf.nodes)
		if (node.credentials?.socialMcpApi) node.credentials.socialMcpApi = { id: credential[0].id, name: credential[0].name };
	const wfFile = join(home, `${id}.json`);
	writeFileSync(wfFile, JSON.stringify(wf));
	cli('import:workflow', `--input=${wfFile}`);
	const raw = cli('execute', `--id=${id}`);
	const start = raw.search(/^\{$/m);
	if (start === -1) throw new Error(`No execution result from n8n:\n${raw}`);
	results[wf.name] = JSON.parse(raw.slice(start));
}

const runData = (r) => r.data?.resultData?.runData ?? r.resultData?.runData ?? r.runData ?? {};
let failed = false;
for (const [name, r] of Object.entries(results)) {
	console.log(`\n== ${name}`);
	const error = r.data?.resultData?.error ?? r.resultData?.error;
	if (error) {
		failed = true;
		console.log('  workflow error:', error.message, error.description ?? '');
	}
	for (const [nodeName, runs] of Object.entries(runData(r))) {
		const items = runs[0]?.data?.main?.[0] ?? [];
		if (runs[0]?.error) failed = true;
		console.log(`  ${nodeName}: ${runs[0]?.error ? `ERROR ${runs[0].error.message}` : `${items.length} item(s)`}`);
		for (const it of items.slice(0, 3)) console.log('    ', JSON.stringify(it.json).slice(0, 300));
	}
}
process.exitCode = failed ? 1 : 0;
