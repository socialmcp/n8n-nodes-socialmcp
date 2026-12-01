/* eslint-disable @n8n/community-nodes/no-restricted-imports -- tests run in Node, not in n8n: they start a local HTTP server and read files */
import { Readable } from 'node:stream';
import type {
	IBinaryData,
	IDataObject,
	IExecuteFunctions,
	IHttpRequestOptions,
	ILoadOptionsFunctions,
	IPollFunctions,
	INode,
	INodeExecutionData,
} from 'n8n-workflow';
import { SocialMcpApi } from '../credentials/SocialMcpApi.credentials';
import { SocialMcp } from '../nodes/SocialMcp/SocialMcp.node';
import { SocialMcpTrigger } from '../nodes/SocialMcpTrigger/SocialMcpTrigger.node';

/**
 * A stand-in for n8n's execute and load-options contexts. It does what n8n does for this node:
 * resolves parameters with their defaults, applies the credential's `authenticate` headers, and sends
 * real HTTP requests (to a local fake API) with n8n's httpRequest options (qs, json,
 * returnFullResponse, ignoreHttpStatusErrors). Binary data can be inline (base64) or in a "binary
 * store" read by id, like n8n's filesystem mode.
 */
export interface HarnessOptions {
	baseUrl: string;
	apiKey?: string;
	timezone?: string;
	executionId?: string;
	/** n8n's instance id (a sha256 hex, different on every n8n installation). */
	instanceId?: string;
	runIndex?: number;
	continueOnFail?: boolean;
	/** Stored files for binary data with an id (filesystem mode). */
	store?: Record<string, { data: Buffer; mimeType: string; fileName: string }>;
}

const node: INode = {
	id: 'node-1111',
	name: 'SocialMCP',
	type: 'n8n-nodes-socialmcp.socialMcp',
	typeVersion: 1,
	position: [0, 0],
	parameters: {},
};

/** Defaults the node's own description gives each parameter, for the current resource and operation. */
function defaults(params: IDataObject, properties = new SocialMcp().description.properties): IDataObject {
	const out: IDataObject = {};
	for (const p of properties) {
		const show = p.displayOptions?.show ?? {};
		const visible = Object.entries(show).every(([k, values]) =>
			(values as unknown[]).includes(params[k] ?? out[k]),
		);
		if (visible && !(p.name in out)) out[p.name] = p.default as IDataObject[string];
	}
	return out;
}

async function httpRequest(options: IHttpRequestOptions): Promise<unknown> {
	const url = new URL(options.url);
	for (const [k, v] of Object.entries(options.qs ?? {}))
		if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
	const headers: Record<string, string> = {};
	for (const [k, v] of Object.entries(options.headers ?? {})) headers[k] = String(v);
	let body: BodyInit | undefined;
	if (Buffer.isBuffer(options.body)) body = options.body as unknown as BodyInit;
	else if (options.body !== undefined && options.json) {
		headers['Content-Type'] ??= 'application/json';
		body = JSON.stringify(options.body);
	}
	const res = await fetch(url, { method: options.method ?? 'GET', headers, body });
	const text = await res.text();
	let parsed: unknown = text;
	if (options.json && options.encoding !== 'text' && text) {
		try {
			parsed = JSON.parse(text);
		} catch {
			parsed = text;
		}
	}
	if (!res.ok && !options.ignoreHttpStatusErrors) throw new Error(`HTTP ${res.status}`);
	return options.returnFullResponse
		? { statusCode: res.status, headers: Object.fromEntries(res.headers), body: parsed }
		: parsed;
}

function contexts(params: IDataObject, items: INodeExecutionData[], opts: HarnessOptions) {
	const all = { ...defaults(params), ...params };
	const credentials = { apiKey: opts.apiKey ?? 'smcp_test', baseUrl: opts.baseUrl };
	const auth = new SocialMcpApi().authenticate.properties.headers ?? {};
	const store = opts.store ?? {};

	const helpers = {
		httpRequest,
		async httpRequestWithAuthentication(name: string, options: IHttpRequestOptions) {
			if (name !== 'socialMcpApi') throw new Error(`Unknown credential ${name}`);
			const headers: IDataObject = { ...options.headers };
			for (const [k, v] of Object.entries(auth))
				headers[k] = String(v).replace(/^=/, '').replace('{{$credentials.apiKey}}', credentials.apiKey);
			return httpRequest({ ...options, headers });
		},
		assertBinaryData(i: number, property: string): IBinaryData {
			const b = items[i].binary?.[property];
			if (!b) throw new Error(`No binary data in '${property}'`);
			return b;
		},
		async getBinaryDataBuffer(i: number, property: string): Promise<Buffer> {
			const b = items[i].binary![property];
			return b.id ? store[b.id].data : Buffer.from(b.data, 'base64');
		},
		async getBinaryMetadata(id: string) {
			const f = store[id];
			return { fileName: f.fileName, mimeType: f.mimeType, fileSize: f.data.length };
		},
		async getBinaryStream(id: string, chunkSize = 64 * 1024) {
			// Like n8n's filesystem store: a file stream that yields chunks of chunkSize, not parts.
			const data = store[id].data;
			const small = Math.max(1, Math.floor(chunkSize / 3));
			const chunks: Buffer[] = [];
			for (let o = 0; o < data.length; o += small) chunks.push(data.subarray(o, o + small));
			return Readable.from(chunks);
		},
	};

	const getNodeParameter = (name: string, _i: number, fallback?: unknown, options?: { extractValue?: boolean }) => {
		const value = name in all ? all[name] : fallback;
		if (value === undefined) throw new Error(`Could not get parameter '${name}'`);
		if (options?.extractValue && typeof value === 'object' && value && '__rl' in value)
			return (value as { value: unknown }).value;
		if (options?.extractValue && typeof value === 'object' && value && 'mode' in value)
			return (value as { value: unknown }).value;
		return value;
	};

	const base = {
		getNode: () => node,
		getNodeParameter,
		getCredentials: async () => credentials,
		getTimezone: () => opts.timezone ?? 'UTC',
		helpers,
	};
	const execute = {
		...base,
		getInputData: () => items,
		continueOnFail: () => opts.continueOnFail ?? false,
		getExecutionId: () => opts.executionId as string,
		getInstanceId: () => opts.instanceId ?? 'f00dfeed1234aaaabbbbccccddddeeeeffff0000111122223333444455556666',
		getWorkflowDataProxy: () => ({ $runIndex: opts.runIndex ?? 0 }),
	} as unknown as IExecuteFunctions;
	const load = { ...base, getCurrentNodeParameter: (n: string) => all[n] } as unknown as ILoadOptionsFunctions;
	return { execute, load };
}

/** Runs the node's execute() on `items` (one empty item by default) and returns the output items. */
export async function runNode(params: IDataObject, opts: HarnessOptions, items: INodeExecutionData[] = [{ json: {} }]) {
	const { execute } = contexts(params, items, opts);
	const [out] = await new SocialMcp().execute.call(execute);
	return out;
}

/**
 * Runs the SocialMCP Trigger's poll() like n8n does: parameters with their defaults (no item index),
 * the node's static data kept by the caller between polls, and the mode ('trigger' when the workflow is
 * active, 'manual' when testing in the editor).
 */
export async function runPoll(
	params: IDataObject,
	opts: HarnessOptions,
	staticData: IDataObject,
	mode: 'trigger' | 'manual' = 'trigger',
) {
	const all = { ...defaults(params, new SocialMcpTrigger().description.properties), ...params };
	const { execute } = contexts(all, [], opts);
	const poll = {
		getNode: () => ({ ...node, name: 'SocialMCP Trigger', type: 'n8n-nodes-socialmcp.socialMcpTrigger' }),
		getCredentials: execute.getCredentials,
		getTimezone: execute.getTimezone,
		helpers: { ...execute.helpers, returnJsonArray: (items: IDataObject[]) => items.map((json) => ({ json })) },
		getMode: () => mode,
		getWorkflowStaticData: (type: string) => {
			if (type !== 'node') throw new Error(`Unexpected static data ${type}`);
			return staticData;
		},
		getNodeParameter: (name: string, fallback?: unknown) => {
			const value = name in all ? all[name] : fallback;
			if (value === undefined) throw new Error(`Could not get parameter '${name}'`);
			return value;
		},
	} as unknown as IPollFunctions;
	return await new SocialMcpTrigger().poll.call(poll);
}

export function loadContext(params: IDataObject, opts: HarnessOptions) {
	return contexts(params, [{ json: {} }], opts).load;
}
