import {
	NodeConnectionTypes,
	type IDataObject,
	type INodeExecutionData,
	type INodeType,
	type INodeTypeDescription,
	type IPollFunctions,
} from 'n8n-workflow';
import { simplifyPost, toIdList } from '../SocialMcp/helpers';
import { apiRequest } from '../SocialMcp/transport';

const PAGE_SIZE = 500;
/** The outcomes the trigger offers. An expression that gives none watches them all, never every status. */
const OUTCOMES = ['published', 'partial', 'failed', 'missed'];

/** What the trigger remembers between polls (n8n's static data for this node). */
interface PollState {
	/** The updatedAt of the most recently changed post seen so far: the next poll asks for changes since. */
	lastUpdatedAt?: string;
	/** Posts already returned with exactly that updatedAt (updatedSince includes it, so they come back once more). */
	seenIds?: string[];
}

interface PostPage {
	posts: IDataObject[];
	nextCursor: string | null;
}

export class SocialMcpTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'SocialMCP Trigger',
		name: 'socialMcpTrigger',
		icon: 'file:../../icons/socialmcp.svg',
		group: ['trigger'],
		version: 1,
		subtitle: '={{"On " + $parameter["statuses"].join(", ")}}',
		description: 'Starts the workflow when a post goes live, partly goes live, fails or is missed',
		defaults: { name: 'SocialMCP Trigger' },
		polling: true,
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'socialMcpApi', required: true }],
		properties: [
			{
				displayName: 'Trigger On',
				name: 'statuses',
				type: 'multiOptions',
				required: true,
				default: ['published', 'partial', 'failed', 'missed'],
				options: [
					{ name: 'Failed', value: 'failed', description: 'Did not go out, after SocialMCP retried' },
					{ name: 'Missed', value: 'missed', description: 'Its time passed without it going out' },
					{ name: 'Partly Published', value: 'partial', description: 'Went out on some networks, not all' },
					{ name: 'Published', value: 'published', description: 'Went out on every network' },
				],
				description:
					'Which outcomes start the workflow. A post that fails or finishes late, after later posts, is still caught.',
			},
			{
				displayName: 'Simplify',
				name: 'simplify',
				type: 'boolean',
				default: true,
				description: 'Whether to return a simplified version of the response instead of the raw data',
			},
		],
	};

	async poll(this: IPollFunctions): Promise<INodeExecutionData[][] | null> {
		const statuses = (toIdList(this.getNodeParameter('statuses', [])) ?? OUTCOMES).join(',');
		const simplify = this.getNodeParameter('simplify', true) as boolean;
		const out = (posts: IDataObject[]) =>
			posts.length ? [this.helpers.returnJsonArray(posts.map((p) => (simplify ? simplifyPost(p) : p)))] : null;

		// Testing the node in the editor: the latest matching post, so the next nodes can be set up. Nothing is remembered.
		if (this.getMode() === 'manual') {
			const page = (await apiRequest.call(this, { method: 'GET', path: '/posts', qs: { status: statuses, limit: 1 } })) as unknown as PostPage;
			return out(page.posts ?? []);
		}

		const state = this.getWorkflowStaticData('node') as PollState;
		// First poll after the workflow is activated: start from now, like n8n's other polling triggers.
		if (!state.lastUpdatedAt) {
			state.lastUpdatedAt = new Date().toISOString();
			state.seenIds = [];
			return null;
		}

		// Everything that changed since the last poll, least recently changed first, every page.
		const since = state.lastUpdatedAt;
		const seen = new Set(state.seenIds ?? []);
		const posts: IDataObject[] = [];
		let cursor: string | undefined;
		do {
			const page = (await apiRequest.call(this, {
				method: 'GET',
				path: '/posts',
				qs: { status: statuses, updatedSince: since, limit: PAGE_SIZE, cursor },
			})) as unknown as PostPage;
			for (const p of page.posts ?? []) if (!(p.updatedAt === since && seen.has(p.id as string))) posts.push(p);
			cursor = page.nextCursor || undefined;
		} while (cursor);

		if (posts.length) {
			const last = posts.reduce((a, p) => ((p.updatedAt as string) > a ? (p.updatedAt as string) : a), since);
			const atLast = posts.filter((p) => p.updatedAt === last).map((p) => p.id as string);
			state.seenIds = last === since ? [...seen, ...atLast] : atLast;
			state.lastUpdatedAt = last;
		}
		return out(posts);
	}
}
