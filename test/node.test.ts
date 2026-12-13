/* eslint-disable @n8n/community-nodes/no-restricted-imports, @n8n/community-nodes/no-hardcoded-secrets -- tests run in Node, not in n8n: they start a local HTTP server and read files; idempotency keys here are test values, not secrets */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SocialMcpApi } from '../credentials/SocialMcpApi.credentials';
import { SocialMcp } from '../nodes/SocialMcp/SocialMcp.node';
import { VERSION } from '../nodes/SocialMcp/version';
import { fakeApi, post, send } from './fake-server';
import { loadContext, runNode, type HarnessOptions } from './harness';

let api: Awaited<ReturnType<typeof fakeApi>>;
let opts: HarnessOptions;

beforeEach(async () => {
	api = await fakeApi();
	opts = { baseUrl: api.url, executionId: '42' };
});
afterEach(() => api.close());

const created = (over: Record<string, unknown> = {}) => ({ status: 201, body: post(over) });

describe('package', () => {
	it('sends the version in package.json', () => {
		const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
		expect(VERSION).toBe(pkg.version);
		expect(pkg.dependencies ?? {}).toEqual({});
	});

	it('works as an AI agent tool and tests the credential against /me', () => {
		expect(new SocialMcp().description.usableAsTool).toBe(true);
		const cred = new SocialMcpApi();
		expect(cred.test.request.url).toBe('/me');
		expect(cred.properties.find((p) => p.name === 'apiKey')?.typeOptions?.password).toBe(true);
		expect(cred.properties.find((p) => p.name === 'baseUrl')?.default).toBe('https://getsocialmcp.com/api/v1');
	});
});

describe('post: create', () => {
	it('posts text now to networks, with the key and client headers', async () => {
		api.on('POST', '/api/v1/posts', created());
		const out = await runNode({ resource: 'post', operation: 'create', text: 'Shipped dark mode', networks: ['x', 'linkedin'] }, opts);
		expect(out[0].json.id).toBe('pst_1');
		const req = api.seen[0];
		expect(req.headers.authorization).toBe('Bearer smcp_test');
		expect(req.headers['x-socialmcp-client']).toBe(`n8n/${VERSION}`);
		expect(req.headers['user-agent']).toBe(`socialmcp-n8n/${VERSION}`);
		expect(req.json).toEqual({
			parts: [{ text: 'Shipped dark mode' }],
			networks: ['x', 'linkedin'],
			idempotencyKey: 'n8n-f00dfeed1234-42-node-1111-0-0',
		});
	});

	it('schedules a thread with media on chosen accounts, in the workflow timezone, with a network version', async () => {
		api.on('POST', '/api/v1/posts', created({ kind: 'thread' }));
		await runNode(
			{
				resource: 'post',
				operation: 'create',
				content: 'thread',
				parts: { part: [{ text: 'One', mediaIds: 'med_1, med_2' }, { text: 'Two', mediaIds: '' }] },
				postTo: 'accounts',
				accounts: ['acc_1'],
				when: 'schedule',
				scheduledAt: '2030-07-01T09:00:00',
				additionalFields: { overrides: { version: [{ network: 'linkedin', text: 'All in one', mediaIds: 'med_3' }] } },
			},
			{ ...opts, timezone: 'Europe/Paris' },
		);
		expect(api.seen[0].json).toMatchObject({
			parts: [{ text: 'One', mediaIds: ['med_1', 'med_2'] }, { text: 'Two' }],
			accounts: ['acc_1'],
			scheduledAt: '2030-07-01T07:00:00.000Z',
			overrides: { linkedin: [{ text: 'All in one', mediaIds: ['med_3'] }] },
		});
		expect(api.seen[0].json.networks).toBeUndefined();
	});

	it('publishes an X Article: the title and cover go on the part, beside the Markdown text', async () => {
		api.on('POST', '/api/v1/posts', created({ kind: 'article' }));
		const articleText = '## The problem\n\nOur CI took **22 minutes**.';
		const base = { resource: 'post', operation: 'create', content: 'article', articleText, networks: ['x'] };
		await runNode({ ...base, articleTitle: ' How we cut our build time in half ', additionalFields: { articleCover: 'med_cover', mediaIds: 'med_9' } }, opts);
		await runNode({ ...base, articleTitle: 'No cover' }, opts);
		expect(api.seen[0].json).toEqual({
			parts: [{ text: articleText, article: { title: 'How we cut our build time in half', cover: 'med_cover' } }],
			networks: ['x'],
			idempotencyKey: 'n8n-f00dfeed1234-42-node-1111-0-0',
		});
		expect(api.seen[1].json.parts).toEqual([{ text: articleText, article: { title: 'No cover' } }]);
	});

	it('refuses an X Article with no title or no text before calling the API', async () => {
		const base = { resource: 'post', operation: 'create', content: 'article', networks: ['x'] };
		await expect(runNode({ ...base, articleTitle: ' ', articleText: 'Body' }, opts)).rejects.toThrow(/'Title' is empty/);
		await expect(runNode({ ...base, articleTitle: 'A title', articleText: '' }, opts)).rejects.toThrow(/'Text' is empty/);
		expect(api.seen).toHaveLength(0);
	});

	it('adds thread parts from a list to the next posting slot on the default networks', async () => {
		api.on('POST', '/api/v1/posts', created());
		await runNode(
			{
				resource: 'post',
				operation: 'create',
				content: 'list',
				partsList: ['First', { text: 'Second', mediaIds: ['med_9'] }],
				postTo: 'default',
				when: 'next',
			},
			opts,
		);
		expect(api.seen[0].json).toEqual({
			parts: [{ text: 'First' }, { text: 'Second', mediaIds: ['med_9'] }],
			postingTime: 'next',
			idempotencyKey: 'n8n-f00dfeed1234-42-node-1111-0-0',
		});
	});

	it('reuses one idempotency key per item across a retry, and gives each item and run its own', async () => {
		api.on('POST', '/api/v1/posts', { status: 503, body: { error: { code: 'unavailable', message: 'Busy' } } }, 1);
		api.on('POST', '/api/v1/posts', created());
		await runNode({ resource: 'post', operation: 'create', text: 'Hi', networks: ['x'] }, { ...opts, runIndex: 3 }, [
			{ json: {} },
			{ json: {} },
		]);
		const keys = api.seen.map((s) => s.json.idempotencyKey);
		expect(keys).toEqual(['n8n-f00dfeed1234-42-node-1111-3-0', 'n8n-f00dfeed1234-42-node-1111-3-0', 'n8n-f00dfeed1234-42-node-1111-3-1']);
	});

	it('uses a given idempotency key, and a random one outside a saved execution', async () => {
		api.on('POST', '/api/v1/posts', created());
		await runNode({ resource: 'post', operation: 'create', text: 'Hi', networks: ['x'], additionalFields: { idempotencyKey: 'mine' } }, opts);
		await runNode({ resource: 'post', operation: 'create', text: 'Hi', networks: ['x'] }, { ...opts, executionId: undefined });
		expect(api.seen[0].json.idempotencyKey).toBe('mine');
		expect(api.seen[1].json.idempotencyKey).toMatch(/^n8n-[0-9a-f-]{36}$/);
	});

	it('gives the same workflow on another n8n instance its own keys, so restarted execution IDs never reuse a key', async () => {
		// Moving a workflow to a new n8n (export/import keeps node IDs) starts execution IDs at 1 again.
		api.on('POST', '/api/v1/posts', created());
		const params = { resource: 'post', operation: 'create', text: 'Hi', networks: ['x'] };
		await runNode(params, { ...opts, instanceId: 'aaaaaaaaaaaa0000000000000000000000000000000000000000000000000000' });
		await runNode(params, { ...opts, instanceId: 'bbbbbbbbbbbb0000000000000000000000000000000000000000000000000000' });
		const [a, b] = api.seen.map((s) => s.json.idempotencyKey as string);
		expect(a).not.toBe(b);
		expect(a.length).toBeLessThanOrEqual(100);
	});

	it('sends a mapped idempotency key that is a number as text', async () => {
		api.on('POST', '/api/v1/posts', created());
		await runNode({ resource: 'post', operation: 'create', text: 'Hi', networks: ['x'], additionalFields: { idempotencyKey: 12345 } }, opts);
		expect(api.seen[0].json.idempotencyKey).toBe('12345');
	});

	it('posts a text expression that gives a number', async () => {
		api.on('POST', '/api/v1/posts', created());
		await runNode({ resource: 'post', operation: 'create', text: 2026, networks: ['x'] }, opts);
		expect(api.seen[0].json.parts).toEqual([{ text: '2026' }]);
	});

	it('refuses an empty text from an expression that gives nothing', async () => {
		await expect(runNode({ resource: 'post', operation: 'create', text: null, networks: ['x'] }, opts)).rejects.toThrow(/'Text' is empty/);
		expect(api.seen).toHaveLength(0);
	});

	it('never posts the example parts when Thread From a List is left as it is', async () => {
		api.on('POST', '/api/v1/posts', created());
		const run = runNode({ resource: 'post', operation: 'create', content: 'list', networks: ['x'] }, opts);
		await expect(run).rejects.toThrow(/'Parts' needs a list/);
		expect(api.seen).toHaveLength(0);
	});

	it('never falls back to the default networks when chosen networks or accounts map to nothing', async () => {
		api.on('POST', '/api/v1/posts', created());
		for (const networks of [[], '', ' , ', null])
			await expect(runNode({ resource: 'post', operation: 'create', text: 'Hi', postTo: 'networks', networks }, opts)).rejects.toThrow(/Choose at least one network/);
		for (const accounts of [[], '', [''], null])
			await expect(runNode({ resource: 'post', operation: 'create', text: 'Hi', postTo: 'accounts', accounts }, opts)).rejects.toThrow(/Choose at least one account/);
		await expect(runNode({ resource: 'postingSlot', operation: 'getNext', accounts: [] }, opts)).rejects.toThrow(/Choose at least one account/);
		expect(api.seen).toHaveLength(0);
	});

	it('explains a post that is too long, and does not retry it', async () => {
		api.on('POST', '/api/v1/posts', {
			status: 422,
			body: { error: { code: 'too_long', message: 'Too long for X: 312 of 280 characters', details: { network: 'x', length: 312, limit: 280 } } },
		});
		const run = runNode({ resource: 'post', operation: 'create', text: 'x'.repeat(312), networks: ['x'] }, opts);
		await expect(run).rejects.toMatchObject({
			message: 'Too long for X: 312 of 280 characters',
			httpCode: '422',
			description: expect.stringContaining('too_long'),
		});
		expect(api.seen).toHaveLength(1);
	});

	it('never retries a posting limit (429), and continues on fail when asked', async () => {
		api.on('POST', '/api/v1/posts', { status: 429, body: { error: { code: 'daily_limit', message: 'Daily limit reached' } } });
		const out = await runNode({ resource: 'post', operation: 'create', text: 'Hi', networks: ['x'] }, { ...opts, continueOnFail: true });
		expect(out[0].json).toEqual({ error: 'Daily limit reached' });
		expect(api.seen).toHaveLength(1);
	});

	it('refuses an empty text before calling the API', async () => {
		await expect(runNode({ resource: 'post', operation: 'create', text: '  ', networks: ['x'] }, opts)).rejects.toThrow(/'Text' is empty/);
		expect(api.seen).toHaveLength(0);
	});
});

describe('post: other operations', () => {
	const target = {
		id: 't1',
		accountId: 'acc_1',
		network: 'x',
		account: 'me',
		status: 'failed',
		parts: [],
		url: null,
		partsPublished: 0,
		error: { code: 'x_down', message: 'X is down' },
		attempts: 3,
		nextAttemptAt: null,
		publishedAt: null,
	};

	it('gets a post, simplified or raw', async () => {
		api.on('GET', '/api/v1/posts/pst_1', { body: post({ targets: [target, { ...target, network: 'linkedin', url: 'https://l/1', error: null }] }) });
		const [simple] = await runNode({ resource: 'post', operation: 'get', postId: { __rl: true, mode: 'list', value: 'pst_1' } }, opts);
		expect(simple.json).toEqual({
			id: 'pst_1',
			status: 'scheduled',
			kind: 'post',
			parts: ['hello'],
			scheduledAt: '2030-01-01T09:00:00.000Z',
			publishedAt: null,
			updatedAt: '2029-12-01T09:00:00.000Z',
			networks: ['x', 'linkedin'],
			links: ['https://l/1'],
			failed: [{ network: 'x', account: 'me', code: 'x_down', message: 'X is down' }],
		});
		const [raw] = await runNode({ resource: 'post', operation: 'get', postId: { __rl: true, mode: 'id', value: 'pst_1' }, simplify: false }, opts);
		expect(raw.json.targets).toHaveLength(2);
	});

	it('gets all posts across pages with a status filter', async () => {
		api.on('GET', '/api/v1/posts', (req, res) =>
			send(res, 200, req.query.get('cursor') ? { posts: [post({ id: 'p3' })], nextCursor: null } : { posts: [post({ id: 'p1' }), post({ id: 'p2' })], nextCursor: 'c2' }),
		);
		const out = await runNode({ resource: 'post', operation: 'getAll', returnAll: true, filters: { status: ['scheduled', 'failed'] } }, opts);
		expect(out.map((o) => o.json.id)).toEqual(['p1', 'p2', 'p3']);
		expect(api.seen.map((s) => [s.query.get('status'), s.query.get('limit'), s.query.get('cursor')])).toEqual([
			['scheduled,failed', '500', null],
			['scheduled,failed', '500', 'c2'],
		]);
	});

	it('takes a status filter from an expression that gives text', async () => {
		api.on('GET', '/api/v1/posts', { body: { posts: [], nextCursor: null } });
		await runNode({ resource: 'post', operation: 'getAll', filters: { status: 'scheduled, failed' } }, opts);
		expect(api.seen[0].query.get('status')).toBe('scheduled,failed');
	});

	it('Updated Since lists posts changed since a time, read in the workflow timezone, on every page', async () => {
		api.on('GET', '/api/v1/posts', (req, res) =>
			send(res, 200, req.query.get('cursor')
				? { posts: [post({ id: 'p2', status: 'published', updatedAt: '2030-01-01T11:00:00.000Z' })], nextCursor: '' }
				: { posts: [post({ id: 'p1', status: 'failed', updatedAt: '2030-01-01T10:00:00.000Z' })], nextCursor: 'c2' }),
		);
		const out = await runNode(
			{ resource: 'post', operation: 'getAll', returnAll: true, filters: { updatedSince: '2030-01-01T10:00:00', status: ['published', 'failed'] } },
			{ ...opts, timezone: 'Europe/Berlin' },
		);
		expect(out.map((o) => [o.json.id, o.json.updatedAt])).toEqual([
			['p1', '2030-01-01T10:00:00.000Z'],
			['p2', '2030-01-01T11:00:00.000Z'],
		]);
		expect(api.seen.map((s) => s.query.get('updatedSince'))).toEqual(['2030-01-01T09:00:00.000Z', '2030-01-01T09:00:00.000Z']);
		expect(api.seen[1].query.get('cursor')).toBe('c2');
	});

	it('stops at the limit', async () => {
		api.on('GET', '/api/v1/posts', { body: { posts: [post({ id: 'p1' }), post({ id: 'p2' })], nextCursor: 'c2' } });
		const out = await runNode({ resource: 'post', operation: 'getAll', limit: 2, filters: { from: '2030-01-01T00:00:00Z' } }, opts);
		expect(out).toHaveLength(2);
		expect(api.seen).toHaveLength(1);
		expect(api.seen[0].query.get('limit')).toBe('2');
		expect(api.seen[0].query.get('from')).toBe('2030-01-01T00:00:00.000Z');
	});

	it('updates, cancels, retries and deletes', async () => {
		api.on('PATCH', '/api/v1/posts/pst_1', { body: post() });
		api.on('POST', '/api/v1/posts/pst_1/cancel', { body: post({ status: 'canceled' }) });
		api.on('POST', '/api/v1/posts/pst_1/retry', { body: post({ status: 'publishing' }) });
		api.on('DELETE', '/api/v1/posts/pst_1', { body: { deleted: true, deletedFrom: [], stillLive: [] } });
		const postId = { __rl: true, mode: 'id', value: 'pst_1' };

		await runNode({ resource: 'post', operation: 'update', postId, updateFields: { text: 'Edited', scheduledAt: '2030-02-01T10:00:00Z' } }, opts);
		await runNode({ resource: 'post', operation: 'update', postId, updateFields: { partsList: '["A","B"]', nextSlot: true } }, opts);
		const [canceled] = await runNode({ resource: 'post', operation: 'cancel', postId }, opts);
		await runNode({ resource: 'post', operation: 'retry', postId }, opts);
		const [deleted] = await runNode({ resource: 'post', operation: 'delete', postId, fromNetworks: true }, opts);
		await runNode({ resource: 'post', operation: 'delete', postId }, opts);

		expect(api.seen[0].json).toEqual({ text: 'Edited', scheduledAt: '2030-02-01T10:00:00.000Z' });
		expect(api.seen[1].json).toEqual({ parts: [{ text: 'A' }, { text: 'B' }], postingTime: 'next' });
		expect(canceled.json.status).toBe('canceled');
		expect(api.seen[3].path).toBe('/api/v1/posts/pst_1/retry');
		expect(deleted.json.deleted).toBe(true);
		expect(api.seen[4].query.get('fromNetworks')).toBe('true');
		expect(api.seen[5].query.has('fromNetworks')).toBe(false);
	});

	it("updates an X Article's title and cover with its text, and refuses a new title with no text", async () => {
		api.on('PATCH', '/api/v1/posts/pst_1', { body: post({ kind: 'article' }) });
		const postId = { __rl: true, mode: 'id', value: 'pst_1' };
		await runNode({ resource: 'post', operation: 'update', postId, updateFields: { text: '# Shorter', articleTitle: 'A new title', articleCover: 'med_2' } }, opts);
		expect(api.seen[0].json).toEqual({ parts: [{ text: '# Shorter', article: { title: 'A new title', cover: 'med_2' } }] });
		await expect(runNode({ resource: 'post', operation: 'update', postId, updateFields: { articleTitle: 'A new title' } }, opts)).rejects.toThrow(/needs the Article's 'Text'/);
		expect(api.seen).toHaveLength(1);
	});

	it('refuses an update with nothing to change', async () => {
		await expect(runNode({ resource: 'post', operation: 'update', postId: { __rl: true, mode: 'id', value: 'pst_1' } }, opts)).rejects.toThrow(/Nothing to update/);
	});

	it('maps a missing post to a readable 404', async () => {
		api.on('GET', '/api/v1/posts/nope', { status: 404, body: { error: { code: 'not_found', message: 'No such post' } } });
		await expect(runNode({ resource: 'post', operation: 'get', postId: { __rl: true, mode: 'id', value: 'nope' } }, opts)).rejects.toMatchObject({
			message: 'No such post',
			httpCode: '404',
		});
	});
});

describe('media', () => {
	const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

	it('uploads an image as multipart', async () => {
		api.on('POST', '/api/v1/media', { status: 201, body: { id: 'med_1', mime: 'image/png', size: png.length, alt: 'A dot' } });
		const [out] = await runNode({ resource: 'media', operation: 'upload', additionalFields: { alt: 'A dot' } }, opts, [
			{ json: {}, binary: { data: { data: png.toString('base64'), mimeType: 'image/png', fileName: 'dot.png' } } },
		]);
		expect(out.json.id).toBe('med_1');
		const req = api.seen[0];
		expect(req.headers['content-type']).toMatch(/^multipart\/form-data; boundary=/);
		expect(req.headers.authorization).toBe('Bearer smcp_test');
		const body = req.body.toString('latin1');
		expect(body).toContain('name="alt"\r\n\r\nA dot\r\n');
		expect(body).toContain('name="file"; filename="dot.png"\r\nContent-Type: image/png\r\n\r\n');
		expect(req.body.includes(png)).toBe(true);
	});

	const videoFlow = () => {
		api.on('POST', '/api/v1/uploads', (req, res) =>
			send(res, 201, { id: 'up_1', mediaId: 'med_v', size: req.json.size, partSize: 4, parts: Math.ceil(req.json.size / 4), uploadUrl: `${api.origin}/u/up_1`, expiresAt: 'z' }),
		);
		api.on('PUT', /^\/u\/up_1\/parts\/\d+$/, { body: {} });
		api.on('POST', '/u/up_1/complete', { body: { id: 'med_v', mime: 'video/mp4', size: 10, alt: null } });
	};
	const checkVideoFlow = () => {
		const [create, ...rest] = api.seen;
		expect(create.json).toEqual({ size: 10, alt: 'Demo' });
		const parts = rest.filter((s) => s.method === 'PUT');
		expect(parts.map((p) => [p.path, p.body.toString()])).toEqual([
			['/u/up_1/parts/1', '0123'],
			['/u/up_1/parts/2', '4567'],
			['/u/up_1/parts/3', '89'],
		]);
		for (const p of parts) {
			expect(p.headers.authorization).toBeUndefined();
			expect(p.headers['x-socialmcp-client']).toBeUndefined();
			expect(p.headers['content-type']).toBe('application/octet-stream');
		}
		expect(rest.at(-1)?.path).toBe('/u/up_1/complete');
		expect(rest.at(-1)?.headers.authorization).toBeUndefined();
	};

	it('uploads a video in parts from memory', async () => {
		videoFlow();
		const [out] = await runNode({ resource: 'media', operation: 'upload', additionalFields: { alt: 'Demo' } }, opts, [
			{ json: {}, binary: { data: { data: Buffer.from('0123456789').toString('base64'), mimeType: 'video/mp4', fileName: 'demo.mp4' } } },
		]);
		expect(out.json.id).toBe('med_v');
		checkVideoFlow();
	});

	it('streams a stored video in parts', async () => {
		videoFlow();
		const store = { 'filesystem-v2:abc': { data: Buffer.from('0123456789'), mimeType: 'video/quicktime', fileName: 'demo.mov' } };
		await runNode({ resource: 'media', operation: 'upload', binaryPropertyName: 'video', additionalFields: { alt: 'Demo' } }, { ...opts, store }, [
			{ json: {}, binary: { video: { id: 'filesystem-v2:abc', data: 'filesystem-v2', mimeType: 'video/quicktime', fileName: 'demo.mov' } } },
		]);
		checkVideoFlow();
	});

	it('retries a failed part', async () => {
		api.on('PUT', '/u/up_1/parts/2', { status: 502, body: {} }, 1);
		videoFlow();
		await runNode({ resource: 'media', operation: 'upload', additionalFields: { alt: 'Demo' } }, opts, [
			{ json: {}, binary: { data: { data: Buffer.from('0123456789').toString('base64'), mimeType: 'video/mp4', fileName: 'demo.mp4' } } },
		]);
		const puts = api.seen.filter((s) => s.method === 'PUT').map((s) => s.path);
		expect(puts).toEqual(['/u/up_1/parts/1', '/u/up_1/parts/2', '/u/up_1/parts/2', '/u/up_1/parts/3']);
		expect(api.seen.at(-1)?.path).toBe('/u/up_1/complete');
	});

	it('adds media from a URL', async () => {
		api.on('POST', '/api/v1/media', { status: 201, body: { id: 'med_u', mime: 'image/jpeg', size: 1, alt: null } });
		await runNode({ resource: 'media', operation: 'createFromUrl', url: ' https://example.com/a.jpg ' }, opts);
		expect(api.seen[0].json).toEqual({ url: 'https://example.com/a.jpg' });
	});
});

describe('accounts, networks and posting slots', () => {
	it('lists accounts and networks, all or up to a limit', async () => {
		api.on('GET', '/api/v1/accounts', { body: { accounts: [{ id: 'a1' }, { id: 'a2' }] } });
		api.on('GET', '/api/v1/networks', { body: { networks: [{ id: 'x' }, { id: 'linkedin' }] } });
		expect((await runNode({ resource: 'account', operation: 'getAll' }, opts)).map((o) => o.json.id)).toEqual(['a1', 'a2']);
		expect((await runNode({ resource: 'network', operation: 'getAll', returnAll: false, limit: 1 }, opts)).map((o) => o.json.id)).toEqual(['x']);
	});

	it('gets open and next posting slots', async () => {
		api.on('GET', '/api/v1/posting-times/open', { body: { open: [{ at: '2030-01-01T09:00:00Z', accountIds: ['a1'] }] } });
		api.on('GET', '/api/v1/posting-times/next', { body: { next: [{ at: '2030-01-02T09:00:00Z', accountIds: ['a1', 'a2'] }] } });
		const open = await runNode({ resource: 'postingSlot', operation: 'getOpen', from: '2030-01-01T00:00:00Z', to: '2030-01-08T00:00:00Z' }, opts);
		const next = await runNode({ resource: 'postingSlot', operation: 'getNext', accounts: ['a1', 'a2'], additionalFields: { units: 3 } }, opts);
		expect(open[0].json.accountIds).toEqual(['a1']);
		expect(next[0].json.at).toBe('2030-01-02T09:00:00Z');
		expect(api.seen[0].query.get('from')).toBe('2030-01-01T00:00:00.000Z');
		expect(api.seen[1].query.get('accounts')).toBe('a1,a2');
		expect(api.seen[1].query.get('units')).toBe('3');
	});
});

describe('dropdowns', () => {
	it('loads networks and accounts', async () => {
		api.on('GET', '/api/v1/networks', { body: { networks: [{ id: 'x', name: 'X' }, { id: 'linkedin', name: 'LinkedIn' }] } });
		api.on('GET', '/api/v1/accounts', {
			body: {
				accounts: [
					{ id: 'a1', network: 'x', username: 'ship', displayName: 'Ship It', status: 'active' },
					{ id: 'a2', network: 'linkedin', username: null, displayName: 'Jane', status: 'expired' },
				],
			},
		});
		const ctx = loadContext({}, opts);
		const node = new SocialMcp();
		expect(await node.methods.loadOptions.getNetworks.call(ctx)).toEqual([
			{ name: 'X', value: 'x' },
			{ name: 'LinkedIn', value: 'linkedin' },
		]);
		expect(await node.methods.loadOptions.getAccounts.call(ctx)).toEqual([
			{ name: 'X: @ship', value: 'a1', description: 'Ship It' },
			{ name: 'LinkedIn: Jane (expired)', value: 'a2', description: 'Jane' },
		]);
		expect(api.seen[0].headers['x-socialmcp-client']).toBe(`n8n/${VERSION}`);
	});

	it('searches posts with paging', async () => {
		api.on('GET', '/api/v1/posts', {
			body: { posts: [post({ id: 'p1', parts: [{ text: 'Dark mode is here' }] }), post({ id: 'p2', parts: [{ text: 'Pricing update' }] })], nextCursor: 'c2' },
		});
		const res = await new SocialMcp().methods.listSearch.searchPosts.call(loadContext({}, opts), 'dark');
		expect(res.results).toEqual([{ name: 'Dark mode is here · scheduled · 2030-01-01 09:00', value: 'p1' }]);
		expect(res.paginationToken).toBe('c2');
	});
});
