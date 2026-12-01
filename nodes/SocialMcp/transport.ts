import {
	NodeApiError,
	sleep,
	type IDataObject,
	type IExecuteFunctions,
	type IHttpRequestMethods,
	type IHttpRequestOptions,
	type ILoadOptionsFunctions,
	type IPollFunctions,
	type JsonObject,
} from 'n8n-workflow';
import { VERSION } from './version';

export const CREDENTIAL = 'socialMcpApi';
export const DEFAULT_BASE_URL = 'https://getsocialmcp.com/api/v1';

type Context = IExecuteFunctions | ILoadOptionsFunctions | IPollFunctions;

interface FullResponse {
	statusCode: number;
	headers: Record<string, string | string[] | undefined>;
	body: unknown;
}

export interface RequestArgs {
	method: IHttpRequestMethods;
	path: string;
	qs?: IDataObject;
	body?: IDataObject | Buffer;
	headers?: IDataObject;
	/** A full upload link: sent without the API key (the link is the permission). */
	url?: string;
	itemIndex?: number;
}

/** Statuses worth sending again: the request never reached SocialMCP or it was briefly unavailable. 429 is a posting limit, never retried. */
const RETRY_STATUSES = new Set([408, 500, 502, 503, 504]);
const MAX_RETRIES = 2;

export async function getBaseUrl(this: Context): Promise<string> {
	const credentials = await this.getCredentials(CREDENTIAL);
	const base = typeof credentials.baseUrl === 'string' && credentials.baseUrl.trim() ? credentials.baseUrl : DEFAULT_BASE_URL;
	return base.trim().replace(/\/+$/, '');
}

/**
 * Calls the SocialMCP API with the node's credential. Retries network failures and 5xx responses a
 * couple of times (create calls carry an idempotency key, so a retry never posts twice) and turns
 * error bodies (`{ error: { code, message, details } }`) into readable n8n errors.
 */
export async function apiRequest(this: Context, args: RequestArgs): Promise<IDataObject> {
	const headers: IDataObject = { Accept: 'application/json', ...args.headers };
	let url = args.url;
	if (!url) {
		headers['User-Agent'] = `socialmcp-n8n/${VERSION}`;
		headers['X-SocialMCP-Client'] = `n8n/${VERSION}`;
		url = (await getBaseUrl.call(this)) + args.path;
	}
	const options: IHttpRequestOptions = {
		method: args.method,
		url,
		headers,
		qs: args.qs,
		body: args.body,
		json: !Buffer.isBuffer(args.body),
		returnFullResponse: true,
		ignoreHttpStatusErrors: true,
	};
	if (Buffer.isBuffer(args.body)) options.encoding = 'text';

	for (let attempt = 0; ; attempt++) {
		let response: FullResponse;
		try {
			response = (
				args.url
					? await this.helpers.httpRequest(options)
					: await this.helpers.httpRequestWithAuthentication.call(this, CREDENTIAL, options)
			) as FullResponse;
		} catch (error) {
			if (attempt < MAX_RETRIES) {
				await sleep(backoff(attempt));
				continue;
			}
			throw new NodeApiError(this.getNode(), error as JsonObject, {
				message: `Could not reach SocialMCP: ${(error as Error).message}`,
				description: 'Check your internet connection and the Base URL in the SocialMCP credential, then try again.',
				itemIndex: args.itemIndex,
			});
		}
		const body = parseBody(response.body);
		if (response.statusCode < 400) return body as IDataObject;
		if (attempt < MAX_RETRIES && RETRY_STATUSES.has(response.statusCode)) {
			await sleep(retryAfter(response.headers) ?? backoff(attempt));
			continue;
		}
		throw apiError.call(this, response.statusCode, body, args.itemIndex);
	}
}

function parseBody(body: unknown): unknown {
	if (Buffer.isBuffer(body)) body = body.toString('utf8');
	if (typeof body !== 'string') return body;
	if (!body) return {};
	try {
		return JSON.parse(body) as unknown;
	} catch {
		return body;
	}
}

const HINTS: Record<number, string> = {
	401: 'Check the API key in the SocialMCP credential. You can create a new key at https://getsocialmcp.com/app/settings?section=developers',
	403: 'This API key is not allowed to do that. Some actions need the SocialMCP dashboard.',
	404: 'Check the ID. It may have been deleted.',
	409: 'The post or account is not in a state that allows this right now (for example, it is being published, or the account needs reconnecting in SocialMCP).',
	413: 'The file is larger than SocialMCP accepts (images up to 5 MB, videos up to 1 GB).',
	415: 'Use a JPG, PNG, WebP or GIF image, or an MP4 or MOV video.',
	422: 'Change the input so it fits the network, then run the node again.',
	429: 'A posting limit was reached (the daily limit, or another post on that account too close in time). Pick a later time or the next posting slot.',
};

function apiError(this: Context, status: number, body: unknown, itemIndex?: number): NodeApiError {
	const err = (body as { error?: { code?: string; message?: string; details?: unknown } } | undefined)?.error;
	const code = err?.code ?? 'unknown';
	const message = err?.message ?? (typeof body === 'string' && body ? body : `SocialMCP answered with HTTP ${status}`);
	const details = err?.details === undefined ? '' : ` Details: ${JSON.stringify(err.details)}`;
	const hint = HINTS[status] ?? (status >= 500 ? 'SocialMCP is briefly unavailable. Try again in a minute.' : '');
	return new NodeApiError(
		this.getNode(),
		{ code, message, status, details: (err?.details ?? null) as JsonObject } as JsonObject,
		{
			message,
			description: `${hint} (code: ${code})${details}`.trim(),
			httpCode: String(status),
			itemIndex,
		},
	);
}

function backoff(attempt: number): number {
	return Math.min(500 * 2 ** attempt, 8000) * (0.75 + Math.random() * 0.25);
}

function retryAfter(headers: FullResponse['headers']): number | undefined {
	const raw = headers?.['retry-after'];
	const value = Array.isArray(raw) ? raw[0] : raw;
	if (!value) return undefined;
	const seconds = Number(value);
	const ms = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(value) - Date.now();
	return Number.isFinite(ms) ? Math.min(Math.max(ms, 0), 60_000) : undefined;
}
