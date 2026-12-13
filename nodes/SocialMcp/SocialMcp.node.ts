import { randomUUID } from 'crypto';
import {
	NodeApiError,
	NodeConnectionTypes,
	NodeOperationError,
	type IDataObject,
	type IExecuteFunctions,
	type ILoadOptionsFunctions,
	type INodeExecutionData,
	type INodeListSearchResult,
	type INodePropertyOptions,
	type INodeType,
	type INodeTypeDescription,
	type JsonObject,
} from 'n8n-workflow';
import { mediaFields, mediaOperations } from './descriptions/media';
import {
	accountFields,
	accountOperations,
	networkFields,
	networkOperations,
	postingSlotFields,
	postingSlotOperations,
} from './descriptions/other';
import { postFields, postOperations } from './descriptions/post';
import { articlePart, multipart, part, partsFromList, simplifyPost, toIdList, toIso, type Part } from './helpers';
import { apiRequest, type RequestArgs } from './transport';

const IMAGE_LIMIT = 5 * 1024 * 1024;
const PAGE_SIZE = 500;

export class SocialMcp implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'SocialMCP',
		name: 'socialMcp',
		icon: 'file:../../icons/socialmcp.svg',
		group: ['output'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description:
			'Post and schedule to X, LinkedIn and more, without your own developer app or API keys for each network',
		defaults: { name: 'SocialMCP' },
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'socialMcpApi', required: true }],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Account', value: 'account' },
					{ name: 'Media', value: 'media' },
					{ name: 'Network', value: 'network' },
					{ name: 'Post', value: 'post' },
					{ name: 'Posting Slot', value: 'postingSlot' },
				],
				default: 'post',
			},
			...postOperations,
			...postFields,
			...mediaOperations,
			...mediaFields,
			...accountOperations,
			...accountFields,
			...networkOperations,
			...networkFields,
			...postingSlotOperations,
			...postingSlotFields,
		],
	};

	methods = {
		loadOptions: {
			async getNetworks(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const { networks } = (await apiRequest.call(this, { method: 'GET', path: '/networks' })) as {
					networks: IDataObject[];
				};
				return networks.map((n) => ({ name: String(n.name), value: String(n.id) }));
			},

			async getAccounts(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const { accounts } = (await apiRequest.call(this, { method: 'GET', path: '/accounts' })) as {
					accounts: IDataObject[];
				};
				return accounts.map((a) => {
					const who = a.username ? `@${a.username}` : (a.displayName ?? a.id);
					const status = a.status === 'active' || a.status === 'expiring' ? '' : ` (${a.status})`;
					return {
						name: `${networkName(String(a.network))}: ${who}${status}`,
						value: String(a.id),
						description: a.displayName ? String(a.displayName) : undefined,
					};
				});
			},
		},

		listSearch: {
			async searchPosts(
				this: ILoadOptionsFunctions,
				filter?: string,
				paginationToken?: string,
			): Promise<INodeListSearchResult> {
				const page = (await apiRequest.call(this, {
					method: 'GET',
					path: '/posts',
					qs: { limit: 100, cursor: paginationToken },
				})) as { posts: IDataObject[]; nextCursor: string | null };
				const needle = filter?.toLowerCase().trim();
				const results = page.posts
					.map((p) => {
						const text = String((p.parts as IDataObject[])?.[0]?.text ?? '');
						const when = String(p.scheduledAt ?? '').slice(0, 16).replace('T', ' ');
						return {
							name: `${text.length > 60 ? `${text.slice(0, 57)}...` : text || '(no text)'} · ${p.status} · ${when}`,
							value: String(p.id),
							text,
						};
					})
					.filter((r) => !needle || r.text.toLowerCase().includes(needle) || r.value.toLowerCase().includes(needle))
					.map(({ name, value }) => ({ name, value }));
				return { results, paginationToken: page.nextCursor ?? undefined };
			},
		},
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const out: INodeExecutionData[] = [];

		for (let i = 0; i < items.length; i++) {
			try {
				const resource = this.getNodeParameter('resource', i) as string;
				const operation = this.getNodeParameter('operation', i) as string;
				const result = await run.call(this, resource, operation, i);
				const list = Array.isArray(result) ? result : [result];
				for (const json of list) out.push({ json, pairedItem: { item: i } });
			} catch (error) {
				if (this.continueOnFail()) {
					out.push({ json: { error: (error as Error).message }, pairedItem: { item: i } });
					continue;
				}
				// Both constructors hand back an error that is already theirs, keeping its message and HTTP details.
				if (error instanceof NodeApiError)
					throw new NodeApiError(this.getNode(), error as unknown as JsonObject, { itemIndex: i });
				throw new NodeOperationError(this.getNode(), error as Error, { itemIndex: i });
			}
		}
		return [out];
	}
}

const NETWORK_NAMES: Record<string, string> = {
	x: 'X',
	linkedin: 'LinkedIn',
	bluesky: 'Bluesky',
	facebook: 'Facebook',
	instagram: 'Instagram',
	threads: 'Threads',
	tiktok: 'TikTok',
};
const networkName = (id: string) => NETWORK_NAMES[id] ?? id;

type Result = IDataObject | IDataObject[];

async function run(this: IExecuteFunctions, resource: string, operation: string, i: number): Promise<Result> {
	const call = async <T = IDataObject>(args: RequestArgs) =>
		(await apiRequest.call(this, { ...args, itemIndex: i })) as T;
	const postPath = () => {
		const id = this.getNodeParameter('postId', i, '', { extractValue: true }) as string;
		if (!id) throw new NodeOperationError(this.getNode(), "Choose a 'Post'", { itemIndex: i });
		return `/posts/${encodeURIComponent(id)}`;
	};
	const date = (name: string, value: unknown) => toIso(this.getNode(), value, this.getTimezone(), i, name);

	if (resource === 'post') {
		switch (operation) {
			case 'create':
				return await call({ method: 'POST', path: '/posts', body: postCreateBody.call(this, i) });
			case 'get': {
				const post = await call({ method: 'GET', path: postPath() });
				return this.getNodeParameter('simplify', i, true) ? simplifyPost(post) : post;
			}
			case 'getAll': {
				const returnAll = this.getNodeParameter('returnAll', i, false) as boolean;
				const limit = returnAll ? Infinity : (this.getNodeParameter('limit', i, 50) as number);
				const filters = this.getNodeParameter('filters', i, {}) as IDataObject;
				const simplify = this.getNodeParameter('simplify', i, true) as boolean;
				const qs: IDataObject = {
					status: toIdList(filters.status)?.join(','),
					from: filters.from ? date('From', filters.from) : undefined,
					to: filters.to ? date('To', filters.to) : undefined,
					updatedSince: filters.updatedSince ? date('Updated Since', filters.updatedSince) : undefined,
				};
				const posts: IDataObject[] = [];
				let cursor: string | undefined;
				do {
					const page = await call<{ posts: IDataObject[]; nextCursor: string | null }>({
						method: 'GET',
						path: '/posts',
						qs: { ...qs, limit: Math.min(PAGE_SIZE, limit - posts.length), cursor },
					});
					posts.push(...page.posts);
					cursor = page.nextCursor ?? undefined;
				} while (cursor && posts.length < limit);
				return posts.slice(0, limit).map((p) => (simplify ? simplifyPost(p) : p));
			}
			case 'update': {
				const fields = this.getNodeParameter('updateFields', i, {}) as IDataObject;
				const body: IDataObject = {};
				if (fields.partsList !== undefined && fields.partsList !== '[]' && fields.partsList !== '')
					body.parts = partsFromList(this.getNode(), fields.partsList, i, 'Thread Parts');
				else if (String(fields.articleTitle ?? '').trim()) {
					// The API takes a new title and cover on the part, beside its text.
					if (!fields.text)
						throw new NodeOperationError(this.getNode(), "'Article Title' needs the Article's 'Text' too", {
							itemIndex: i,
							description: "Add 'Text' under 'Update Fields'. To change only the text, leave 'Article Title' out: the title and cover are kept.",
						});
					body.parts = [articlePart(fields.text, fields.articleTitle, fields.articleCover)];
				} else if (fields.text) {
					if (fields.mediaIds) body.parts = [part(fields.text, fields.mediaIds)];
					else body.text = fields.text;
				}
				if (fields.scheduledAt) body.scheduledAt = date('Scheduled At', fields.scheduledAt);
				if (fields.nextSlot) body.postingTime = 'next';
				if (!Object.keys(body).length)
					throw new NodeOperationError(this.getNode(), 'Nothing to update', {
						itemIndex: i,
						description: "Add at least one field under 'Update Fields'.",
					});
				return await call({ method: 'PATCH', path: postPath(), body });
			}
			case 'cancel':
				return await call({ method: 'POST', path: `${postPath()}/cancel` });
			case 'retry':
				return await call({ method: 'POST', path: `${postPath()}/retry` });
			case 'delete': {
				const fromNetworks = this.getNodeParameter('fromNetworks', i, false) as boolean;
				return await call({
					method: 'DELETE',
					path: postPath(),
					qs: fromNetworks ? { fromNetworks: 'true' } : undefined,
				});
			}
		}
	}

	if (resource === 'media') {
		const alt = ((this.getNodeParameter('additionalFields', i, {}) as IDataObject).alt as string) || undefined;
		if (operation === 'createFromUrl') {
			const url = (this.getNodeParameter('url', i) as string).trim();
			return await call({ method: 'POST', path: '/media', body: { url, alt } });
		}
		if (operation === 'upload') return await uploadMedia.call(this, i, alt);
	}

	if (resource === 'account' && operation === 'getAll') {
		const { accounts } = await call<{ accounts: IDataObject[] }>({ method: 'GET', path: '/accounts' });
		return limitList.call(this, accounts, i);
	}

	if (resource === 'network' && operation === 'getAll') {
		const { networks } = await call<{ networks: IDataObject[] }>({ method: 'GET', path: '/networks' });
		return limitList.call(this, networks, i);
	}

	if (resource === 'postingSlot') {
		if (operation === 'getOpen') {
			const { open } = await call<{ open: IDataObject[] }>({
				method: 'GET',
				path: '/posting-times/open',
				qs: { from: date('From', this.getNodeParameter('from', i)), to: date('To', this.getNodeParameter('to', i)) },
			});
			return open;
		}
		if (operation === 'getNext') {
			const accounts = toIdList(this.getNodeParameter('accounts', i));
			if (!accounts)
				throw new NodeOperationError(this.getNode(), "Choose at least one account in 'Account Names or IDs'", {
					itemIndex: i,
				});
			const units = (this.getNodeParameter('additionalFields', i, {}) as IDataObject).units as number | undefined;
			const { next } = await call<{ next: IDataObject[] }>({
				method: 'GET',
				path: '/posting-times/next',
				qs: { accounts: accounts.join(','), units },
			});
			return next;
		}
	}

	throw new NodeOperationError(this.getNode(), `The operation '${operation}' is not supported for '${resource}'`, {
		itemIndex: i,
	});
}

function limitList(this: IExecuteFunctions, list: IDataObject[], i: number): IDataObject[] {
	if (this.getNodeParameter('returnAll', i, true)) return list;
	return list.slice(0, this.getNodeParameter('limit', i, 50) as number);
}

function postCreateBody(this: IExecuteFunctions, i: number): IDataObject {
	const node = this.getNode();
	const content = this.getNodeParameter('content', i, 'text') as string;
	const extra = this.getNodeParameter('additionalFields', i, {}) as IDataObject;
	const body: IDataObject = {};

	if (content === 'thread') {
		const rows = (this.getNodeParameter('parts', i, {}) as { part?: IDataObject[] }).part ?? [];
		const parts = rows.map((r) => part(r.text, r.mediaIds)).filter((p) => p.text.trim() || p.mediaIds);
		if (!parts.length)
			throw new NodeOperationError(node, "Add at least one part with text in 'Thread Parts'", { itemIndex: i });
		body.parts = parts;
	} else if (content === 'list') {
		body.parts = partsFromList(node, this.getNodeParameter('partsList', i), i, 'Parts');
	} else if (content === 'article') {
		const title = String(this.getNodeParameter('articleTitle', i) ?? '');
		const text = String(this.getNodeParameter('articleText', i) ?? '');
		if (!title.trim())
			throw new NodeOperationError(node, "'Title' is empty", {
				itemIndex: i,
				description: 'Give the Article a title, or map it from an earlier step.',
			});
		if (!text.trim())
			throw new NodeOperationError(node, "'Text' is empty", {
				itemIndex: i,
				description: 'Write the Article in Markdown, or map it from an earlier step.',
			});
		body.parts = [articlePart(text, title, extra.articleCover)];
	} else {
		// An expression can give a number, or nothing at all.
		const text = String(this.getNodeParameter('text', i) ?? '');
		if (!text.trim() && !toIdList(extra.mediaIds))
			throw new NodeOperationError(node, "'Text' is empty", {
				itemIndex: i,
				description: 'Write what to post, or map it from an earlier step.',
			});
		body.parts = [part(text, extra.mediaIds)];
	}

	const postTo = this.getNodeParameter('postTo', i, 'networks') as string;
	if (postTo === 'networks') {
		const networks = toIdList(this.getNodeParameter('networks', i));
		if (!networks)
			throw new NodeOperationError(node, "Choose at least one network in 'Network Names or IDs'", { itemIndex: i });
		body.networks = networks;
	} else if (postTo === 'accounts') {
		const accounts = toIdList(this.getNodeParameter('accounts', i));
		if (!accounts)
			throw new NodeOperationError(node, "Choose at least one account in 'Account Names or IDs'", { itemIndex: i });
		body.accounts = accounts;
	}

	const when = this.getNodeParameter('when', i, 'now') as string;
	if (when === 'schedule')
		body.scheduledAt = toIso(node, this.getNodeParameter('scheduledAt', i), this.getTimezone(), i, 'Scheduled At');
	else if (when === 'next') body.postingTime = 'next';

	const versions = (extra.overrides as { version?: IDataObject[] } | undefined)?.version ?? [];
	if (versions.length) {
		const overrides: Record<string, Part[]> = {};
		for (const v of versions) {
			if (!v.network)
				throw new NodeOperationError(node, "Choose a network for each item in 'Network Versions'", { itemIndex: i });
			overrides[String(v.network)] = [part(v.text, v.mediaIds)];
		}
		body.overrides = overrides;
	}

	const ownKey = String(extra.idempotencyKey ?? '').trim();
	body.idempotencyKey = ownKey || idempotencyKey.call(this, i);
	return body;
}

/**
 * The same key for the same item in the same run of this node, so n8n's "Retry On Fail" (and our own
 * retries) return the first post instead of posting twice. A new execution gets a new key.
 *
 * Execution IDs are only unique within one n8n: a new installation starts at 1 again, and an imported
 * workflow keeps its node IDs. The start of the instance ID keeps those keys apart, so a moved workflow
 * never gets an old post back (or an idempotency_conflict error) instead of posting.
 */
function idempotencyKey(this: IExecuteFunctions, i: number): string {
	let executionId: string | undefined;
	let instance = '';
	let runIndex = 0;
	try {
		executionId = this.getExecutionId();
		instance = String(this.getInstanceId() ?? '').slice(0, 12);
		runIndex = Number(this.getWorkflowDataProxy(i).$runIndex) || 0;
	} catch {
		// Fall through to a random key.
	}
	if (!executionId) return `n8n-${randomUUID()}`;
	return `n8n-${instance ? `${instance}-` : ''}${executionId}-${this.getNode().id}-${runIndex}-${i}`.slice(0, 100);
}

async function uploadMedia(this: IExecuteFunctions, i: number, alt: string | undefined): Promise<IDataObject> {
	const property = this.getNodeParameter('binaryPropertyName', i) as string;
	const binary = this.helpers.assertBinaryData(i, property);
	const name = binary.fileName || `file.${binary.fileExtension ?? 'bin'}`;
	const type = binary.mimeType || '';
	const isVideo = type.startsWith('video/') || /\.(mp4|m4v|mov)$/i.test(name);

	let buffer: Buffer | undefined;
	let size: number;
	if (binary.id) size = (await this.helpers.getBinaryMetadata(binary.id)).fileSize;
	else {
		buffer = await this.helpers.getBinaryDataBuffer(i, property);
		size = buffer.length;
	}

	if (!isVideo && size <= IMAGE_LIMIT) {
		buffer ??= await this.helpers.getBinaryDataBuffer(i, property);
		const form = multipart(alt === undefined ? {} : { alt }, { field: 'file', name, type, data: buffer });
		return await apiRequest.call(this, {
			method: 'POST',
			path: '/media',
			body: form.body,
			headers: { 'Content-Type': form.contentType },
			itemIndex: i,
		});
	}

	const upload = (await apiRequest.call(this, {
		method: 'POST',
		path: '/uploads',
		body: { size, alt },
		itemIndex: i,
	})) as { uploadUrl: string; partSize: number; parts: number };
	const putPart = (n: number, data: Buffer) =>
		apiRequest.call(this, {
			method: 'PUT',
			path: '',
			url: `${upload.uploadUrl}/parts/${n}`,
			body: data,
			headers: { 'Content-Type': 'application/octet-stream' },
			itemIndex: i,
		});

	if (buffer) {
		for (let n = 1; n <= upload.parts; n++)
			await putPart(n, buffer.subarray((n - 1) * upload.partSize, n * upload.partSize));
	} else {
		// Stream the file from n8n's binary store, one part in memory at a time.
		const stream = await this.helpers.getBinaryStream(binary.id as string, upload.partSize);
		let pending: Buffer[] = [];
		let pendingSize = 0;
		let n = 1;
		for await (const chunk of stream) {
			pending.push(chunk as Buffer);
			pendingSize += (chunk as Buffer).length;
			while (pendingSize >= upload.partSize) {
				const all = Buffer.concat(pending);
				await putPart(n++, all.subarray(0, upload.partSize));
				pending = [all.subarray(upload.partSize)];
				pendingSize = all.length - upload.partSize;
			}
		}
		if (pendingSize > 0) await putPart(n++, Buffer.concat(pending));
	}
	return await apiRequest.call(this, {
		method: 'POST',
		path: '',
		url: `${upload.uploadUrl}/complete`,
		itemIndex: i,
	});
}
