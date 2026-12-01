/* eslint-disable @n8n/community-nodes/no-restricted-globals -- tests run in Node, not in n8n: they read the live API key from the environment */
import type { IDataObject } from 'n8n-workflow';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SocialMcpTrigger } from '../nodes/SocialMcpTrigger/SocialMcpTrigger.node';
import { fakeApi, post, send } from './fake-server';
import { runPoll, type HarnessOptions } from './harness';

let api: Awaited<ReturnType<typeof fakeApi>>;
let opts: HarnessOptions;

beforeEach(async () => {
	api = await fakeApi();
	opts = { baseUrl: api.url };
});
afterEach(() => api.close());

const ids = (out: Awaited<ReturnType<typeof runPoll>>) => (out?.[0] ?? []).map((i) => i.json.id);

describe('SocialMCP Trigger', () => {
	it('is a polling trigger on the SocialMCP credential', () => {
		const d = new SocialMcpTrigger().description;
		expect(d.polling).toBe(true);
		expect(d.inputs).toEqual([]);
		expect(d.credentials).toEqual([{ name: 'socialMcpApi', required: true }]);
	});

	it('starts from activation: the first poll remembers now and asks for nothing', async () => {
		const state: IDataObject = {};
		const before = new Date().toISOString();
		expect(await runPoll({}, opts, state)).toBeNull();
		expect(api.seen).toHaveLength(0);
		expect(state.lastUpdatedAt! >= before).toBe(true);
	});

	it('asks for posts changed since the last poll, on every page, and moves on to the latest change', async () => {
		api.on('GET', '/api/v1/posts', (s, res) =>
			send(res, 200, s.query.get('cursor')
				? { posts: [post({ id: 'b', status: 'published', updatedAt: '2030-01-01T11:00:00.000Z' })], nextCursor: '' }
				: { posts: [post({ id: 'a', status: 'failed', updatedAt: '2030-01-01T10:00:00.000Z' })], nextCursor: 'c2' }),
		);
		const state: IDataObject = { lastUpdatedAt: '2030-01-01T09:00:00.000Z', seenIds: [] };
		const out = await runPoll({ statuses: ['published', 'failed'] }, opts, state);
		expect(ids(out)).toEqual(['a', 'b']);
		expect(out![0][0].json).toMatchObject({ status: 'failed', updatedAt: '2030-01-01T10:00:00.000Z' });
		expect(api.seen.map((s) => Object.fromEntries(s.query))).toEqual([
			{ status: 'published,failed', updatedSince: '2030-01-01T09:00:00.000Z', limit: '500' },
			{ status: 'published,failed', updatedSince: '2030-01-01T09:00:00.000Z', limit: '500', cursor: 'c2' },
		]);
		expect(state).toEqual({ lastUpdatedAt: '2030-01-01T11:00:00.000Z', seenIds: ['b'] });
	});

	it('never returns a post twice, but does return another post changed at the same moment', async () => {
		// updatedSince is "at or after": the last post seen comes back, with a new one at the same time.
		api.on('GET', '/api/v1/posts', {
			body: {
				posts: [
					post({ id: 'b', status: 'published', updatedAt: '2030-01-01T11:00:00.000Z' }),
					post({ id: 'c', status: 'missed', updatedAt: '2030-01-01T11:00:00.000Z' }),
				],
				nextCursor: null,
			},
		}, 1);
		api.on('GET', '/api/v1/posts', { body: { posts: [post({ id: 'b', updatedAt: '2030-01-01T11:00:00.000Z' }), post({ id: 'c', updatedAt: '2030-01-01T11:00:00.000Z' })], nextCursor: null } });
		const state: IDataObject = { lastUpdatedAt: '2030-01-01T11:00:00.000Z', seenIds: ['b'] };
		expect(ids(await runPoll({}, opts, state))).toEqual(['c']);
		expect(state).toEqual({ lastUpdatedAt: '2030-01-01T11:00:00.000Z', seenIds: ['b', 'c'] });
		expect(await runPoll({}, opts, state)).toBeNull();
		expect(api.seen[0].query.get('status')).toBe('published,partial,failed,missed');
	});

	it('when tested in the editor returns the latest matching post and remembers nothing', async () => {
		api.on('GET', '/api/v1/posts', { body: { posts: [post({ id: 'newest', status: 'published' })], nextCursor: 'more' } });
		const state: IDataObject = {};
		const out = await runPoll({ statuses: ['published'], simplify: false }, opts, state, 'manual');
		expect(ids(out)).toEqual(['newest']);
		expect(out![0][0].json.targets).toEqual([]); // raw, not simplified
		expect(Object.fromEntries(api.seen[0].query)).toEqual({ status: 'published', limit: '1' });
		expect(state).toEqual({});
	});

	it('watches every outcome, never every status, when an expression gives no statuses', async () => {
		api.on('GET', '/api/v1/posts', { body: { posts: [], nextCursor: null } });
		await runPoll({ statuses: '' }, opts, { lastUpdatedAt: '2030-01-01T00:00:00.000Z' });
		expect(api.seen[0].query.get('status')).toBe('published,partial,failed,missed');
	});
});

/**
 * Against a real SocialMCP API (SOCIALMCP_TEST_API_KEY / SOCIALMCP_TEST_BASE_URL, e.g. the local one).
 * Nothing publishes there, so it watches canceled posts: the request is the same as for outcomes.
 */
const key = process.env.SOCIALMCP_TEST_API_KEY;
describe.skipIf(!key)('SocialMCP Trigger, live API', () => {
	it('catches an earlier post that changes after a later post was already seen', async () => {
		const live: HarnessOptions = { baseUrl: process.env.SOCIALMCP_TEST_BASE_URL ?? 'http://localhost:8787/api/v1', apiKey: key };
		const call = async (method: string, path: string, body?: unknown) => {
			const res = await fetch(live.baseUrl + path, {
				method,
				headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
				body: body === undefined ? undefined : JSON.stringify(body),
			});
			return (await res.json()) as IDataObject;
		};
		const { accounts } = (await call('GET', '/accounts')) as { accounts: { id: string }[] };
		const at = (days: number) => new Date(Date.now() + days * 864e5).toISOString();
		const early = await call('POST', '/posts', { text: `n8n trigger test ${Date.now()}: early`, accounts: [accounts[0].id], scheduledAt: at(40) });
		const late = await call('POST', '/posts', { text: `n8n trigger test ${Date.now()}: late`, accounts: [accounts[0].id], scheduledAt: at(41) });
		try {
			const state: IDataObject = {};
			expect(await runPoll({ statuses: ['canceled'] }, live, state)).toBeNull(); // activation
			state.lastUpdatedAt = new Date(Date.parse(state.lastUpdatedAt as string) - 1000).toISOString(); // a server clock a little behind
			await call('POST', `/posts/${late.id}/cancel`);
			expect(ids(await runPoll({ statuses: ['canceled'] }, live, state))).toEqual([late.id]);
			await call('POST', `/posts/${early.id}/cancel`);
			const second = await runPoll({ statuses: ['canceled'] }, live, state);
			expect(ids(second)).toEqual([early.id]);
			expect(second![0][0].json.updatedAt).toBe(state.lastUpdatedAt);
			expect(await runPoll({ statuses: ['canceled'] }, live, state)).toBeNull();
		} finally {
			for (const p of [early, late]) await call('DELETE', `/posts/${p.id}`);
		}
	});
});
