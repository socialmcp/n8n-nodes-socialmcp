import { NodeOperationError, type IDataObject, type INode } from 'n8n-workflow';

export interface Part extends IDataObject {
	text: string;
	mediaIds?: string[];
	article?: { title: string; cover?: string };
}

/** "med_1, med_2", ["med_1"] or nothing → a list of ids, or undefined when empty. */
export function toIdList(value: unknown): string[] | undefined {
	const list = Array.isArray(value) ? value.map(String) : typeof value === 'string' ? value.split(',') : [];
	const ids = list.map((s) => s.trim()).filter(Boolean);
	return ids.length ? ids : undefined;
}

export function part(text: unknown, mediaIds?: unknown): Part {
	const p: Part = { text: String(text ?? '') };
	const ids = toIdList(mediaIds);
	if (ids) p.mediaIds = ids;
	return p;
}

/**
 * An X Article as one part: the text is its body in Markdown. Its media is worked out by SocialMCP (the cover
 * and the images in the text), so no mediaIds are sent.
 */
export function articlePart(text: unknown, title: unknown, cover?: unknown): Part {
	const article: { title: string; cover?: string } = { title: String(title ?? '').trim() };
	const coverId = String(cover ?? '').trim();
	if (coverId) article.cover = coverId;
	return { text: String(text ?? ''), article };
}

/** Thread parts from a JSON string or an expression's value: texts, or { text, mediaIds } objects. */
export function partsFromList(node: INode, value: unknown, itemIndex: number, label: string): Part[] {
	let list = value;
	if (typeof list === 'string' && !list.trim()) list = [];
	else if (typeof list === 'string') {
		try {
			list = JSON.parse(list) as unknown;
		} catch {
			throw new NodeOperationError(node, `'${label}' is not valid JSON`, {
				itemIndex,
				description: 'Use a list like ["First part", "Second part"].',
			});
		}
	}
	if (!Array.isArray(list) || list.length === 0)
		throw new NodeOperationError(node, `'${label}' needs a list with at least one part`, {
			itemIndex,
			description: 'Use a list like ["First part", "Second part"].',
		});
	return list.map((p: unknown) =>
		typeof p === 'object' && p !== null
			? part((p as IDataObject).text, (p as IDataObject).mediaIds)
			: part(p),
	);
}

/**
 * A date from a dateTime parameter as an ISO 8601 string. Times without an offset are read in the
 * workflow timezone, as n8n shows them in the editor.
 */
export function toIso(node: INode, value: unknown, timezone: string, itemIndex: number, label: string): string {
	const asObject = value as { toISO?: () => string; toISOString?: () => string } | null;
	if (asObject && typeof asObject.toISO === 'function') return new Date(asObject.toISO()).toISOString();
	if (asObject && typeof asObject.toISOString === 'function') return asObject.toISOString();
	const s = String(value ?? '').trim();
	const local = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?)?$/.exec(s);
	if (local) {
		const [, y, mo, d, h = '0', mi = '0', sec = '0', ms = '0'] = local;
		const wall = Date.UTC(+y, +mo - 1, +d, +h, +mi, +sec, +ms.padEnd(3, '0'));
		// Find the instant whose wall-clock time in the timezone is `wall` (twice, for DST edges).
		let t = wall - offset(wall, timezone);
		t = wall - offset(t, timezone);
		return new Date(t).toISOString();
	}
	const t = Date.parse(s);
	if (!s || Number.isNaN(t))
		throw new NodeOperationError(node, `'${label}' is not a valid date and time`, {
			itemIndex,
			description: 'Use a date like 2026-12-24T09:00:00Z or pick one in the date picker.',
		});
	return new Date(t).toISOString();
}

function offset(at: number, timezone: string): number {
	try {
		const parts = new Intl.DateTimeFormat('en-US', {
			timeZone: timezone,
			hourCycle: 'h23',
			year: 'numeric',
			month: '2-digit',
			day: '2-digit',
			hour: '2-digit',
			minute: '2-digit',
			second: '2-digit',
		}).formatToParts(new Date(at));
		const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
		const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
		return asUtc - Math.floor(at / 1000) * 1000;
	} catch {
		return 0;
	}
}

/** A post with the fields most workflows need: ten at most, nested results flattened. */
export function simplifyPost(post: IDataObject): IDataObject {
	const targets = (post.targets as IDataObject[] | undefined) ?? [];
	return {
		id: post.id,
		status: post.status,
		kind: post.kind,
		parts: ((post.parts as IDataObject[] | undefined) ?? []).map((p) => p.text),
		scheduledAt: post.scheduledAt,
		publishedAt: post.publishedAt,
		updatedAt: post.updatedAt,
		networks: [...new Set(targets.map((t) => t.network))],
		links: targets.map((t) => t.url).filter(Boolean),
		failed: targets
			.filter((t) => t.error)
			.map((t) => ({ network: t.network, account: t.account, ...(t.error as IDataObject) })),
	};
}

/** Builds a multipart/form-data body by hand, so the node needs no form library. */
export function multipart(
	fields: Record<string, string>,
	file: { field: string; name: string; type: string; data: Buffer },
): { body: Buffer; contentType: string } {
	const boundary = `----socialmcp${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`;
	const quote = (s: string) => s.replace(/["\r\n]/g, '_');
	const chunks: Buffer[] = [];
	for (const [name, value] of Object.entries(fields))
		chunks.push(
			Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${quote(name)}"\r\n\r\n${value}\r\n`),
		);
	chunks.push(
		Buffer.from(
			`--${boundary}\r\nContent-Disposition: form-data; name="${quote(file.field)}"; filename="${quote(file.name)}"\r\nContent-Type: ${file.type || 'application/octet-stream'}\r\n\r\n`,
		),
		file.data,
		Buffer.from(`\r\n--${boundary}--\r\n`),
	);
	return { body: Buffer.concat(chunks), contentType: `multipart/form-data; boundary=${boundary}` };
}
