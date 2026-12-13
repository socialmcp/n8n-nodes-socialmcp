import type { INodeProperties } from 'n8n-workflow';

const show = (operation: string[]) => ({ show: { resource: ['post'], operation } });

export const POST_STATUSES = [
	{ name: 'Canceled', value: 'canceled' },
	{ name: 'Failed', value: 'failed' },
	{ name: 'Missed', value: 'missed' },
	{ name: 'Partial', value: 'partial', description: 'Went out on some networks, not all' },
	{ name: 'Published', value: 'published' },
	{ name: 'Publishing', value: 'publishing' },
	{ name: 'Scheduled', value: 'scheduled' },
];

const postId = (operations: string[]): INodeProperties => ({
	displayName: 'Post',
	name: 'postId',
	type: 'resourceLocator',
	default: { mode: 'list', value: '' },
	required: true,
	description: 'The post to use',
	displayOptions: show(operations),
	modes: [
		{
			displayName: 'From List',
			name: 'list',
			type: 'list',
			typeOptions: { searchListMethod: 'searchPosts', searchable: true },
		},
		{
			displayName: 'ID',
			name: 'id',
			type: 'string',
			placeholder: 'e.g. pst_abc123',
		},
	],
});

const mediaIdsField: INodeProperties = {
	displayName: 'Media IDs',
	name: 'mediaIds',
	type: 'string',
	default: '',
	placeholder: 'e.g. med_abc123, med_def456',
	description:
		'Images (or one video) to attach, as IDs from the Media resource, separated by commas',
};

export const postOperations: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['post'] } },
		options: [
			{
				name: 'Cancel',
				value: 'cancel',
				description: 'Cancel what has not gone out yet',
				action: 'Cancel a post',
			},
			{
				name: 'Create',
				value: 'create',
				description: 'Post now, schedule, or add to your posting slots',
				action: 'Create a post',
			},
			{
				name: 'Delete',
				value: 'delete',
				description: 'Remove a post from SocialMCP, and optionally from the networks',
				action: 'Delete a post',
			},
			{
				name: 'Get',
				value: 'get',
				description: 'Get a post and its result on each network',
				action: 'Get a post',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'List posts, newest first',
				action: 'Get many posts',
			},
			{
				name: 'Retry',
				value: 'retry',
				description: 'Post now on the networks where it failed or was missed',
				action: 'Retry a post',
			},
			{
				name: 'Update',
				value: 'update',
				description: 'Edit or reschedule a post that has not gone out',
				action: 'Update a post',
			},
		],
		default: 'create',
	},
];

export const postFields: INodeProperties[] = [
	// ----- create -----
	{
		displayName: 'Content',
		name: 'content',
		type: 'options',
		noDataExpression: true,
		displayOptions: show(['create']),
		options: [
			{ name: 'Single Post', value: 'text', description: 'One post with one text' },
			{
				name: 'Thread',
				value: 'thread',
				description: 'Several parts posted as a chain on networks that take threads',
			},
			{
				name: 'Thread From a List',
				value: 'list',
				description: 'Thread parts from an expression, such as the output of an AI step',
			},
			{
				name: 'X Article',
				value: 'article',
				description:
					'A long-form post on X with a title, written in Markdown. For X accounts with X Premium.',
			},
		],
		default: 'text',
	},
	{
		displayName: 'Title',
		name: 'articleTitle',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'e.g. How we cut our build time in half',
		description: "The Article's title, up to 300 characters",
		displayOptions: { show: { resource: ['post'], operation: ['create'], content: ['article'] } },
	},
	{
		displayName: 'Text',
		name: 'articleText',
		type: 'string',
		typeOptions: { rows: 10 },
		required: true,
		default: '',
		placeholder: 'e.g. ## The problem',
		description:
			'The Article in Markdown: # and ## headings, **bold**, *italic*, links, lists, > quotes, code blocks and tables. An uploaded image goes on its own line as ![description](media ID).',
		displayOptions: { show: { resource: ['post'], operation: ['create'], content: ['article'] } },
	},
	{
		displayName: 'Text',
		name: 'text',
		type: 'string',
		typeOptions: { rows: 4 },
		required: true,
		default: '',
		placeholder: 'e.g. Shipped dark mode today',
		description: 'What to post. SocialMCP checks the length for every network before accepting it.',
		displayOptions: { show: { resource: ['post'], operation: ['create'], content: ['text'] } },
	},
	{
		displayName: 'Thread Parts',
		name: 'parts',
		type: 'fixedCollection',
		typeOptions: { multipleValues: true, sortable: true },
		required: true,
		default: { part: [{ text: '' }] },
		placeholder: 'Add Part',
		description: 'One item per post in the thread. Networks without threads get the parts as one post.',
		displayOptions: { show: { resource: ['post'], operation: ['create'], content: ['thread'] } },
		options: [
			{
				displayName: 'Part',
				name: 'part',
				values: [
					{
						displayName: 'Text',
						name: 'text',
						type: 'string',
						typeOptions: { rows: 3 },
						default: '',
					},
					mediaIdsField,
				],
			},
		],
	},
	{
		displayName: 'Parts',
		name: 'partsList',
		type: 'json',
		required: true,
		default: '',
		placeholder: 'e.g. {{ $json.parts }} or ["First part", "Second part"]',
		description:
			'A list of texts, or of objects like {"text": "...", "mediaIds": ["med_..."]}. Up to 25 parts.',
		displayOptions: { show: { resource: ['post'], operation: ['create'], content: ['list'] } },
	},
	{
		displayName: 'Post To',
		name: 'postTo',
		type: 'options',
		noDataExpression: true,
		displayOptions: show(['create']),
		options: [
			{
				name: 'Networks',
				value: 'networks',
				description: 'Every connected account on the networks you pick',
			},
			{ name: 'Accounts', value: 'accounts', description: 'The connected accounts you pick' },
			{
				name: 'Default Networks',
				value: 'default',
				description: 'The default networks in your SocialMCP settings',
			},
		],
		default: 'networks',
	},
	{
		displayName: 'Network Names or IDs',
		name: 'networks',
		type: 'multiOptions',
		typeOptions: { loadOptionsMethod: 'getNetworks' },
		required: true,
		default: [],
		description:
			'Choose from the list, or specify IDs using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
		displayOptions: { show: { resource: ['post'], operation: ['create'], postTo: ['networks'] } },
	},
	{
		displayName: 'Account Names or IDs',
		name: 'accounts',
		type: 'multiOptions',
		typeOptions: { loadOptionsMethod: 'getAccounts' },
		required: true,
		default: [],
		description:
			'Choose from the list, or specify IDs using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
		displayOptions: { show: { resource: ['post'], operation: ['create'], postTo: ['accounts'] } },
	},
	{
		displayName: 'When',
		name: 'when',
		type: 'options',
		noDataExpression: true,
		displayOptions: show(['create']),
		options: [
			{ name: 'Post Now', value: 'now' },
			{ name: 'Schedule', value: 'schedule', description: 'At a date and time you choose' },
			{
				name: 'Next Posting Slot',
				value: 'next',
				description: 'Add to the queue: the next open posting slot of each account',
			},
		],
		default: 'now',
	},
	{
		displayName: 'Scheduled At',
		name: 'scheduledAt',
		type: 'dateTime',
		required: true,
		default: '',
		description: 'When to post. Times without a timezone use the workflow timezone.',
		displayOptions: { show: { resource: ['post'], operation: ['create'], when: ['schedule'] } },
	},
	{
		displayName: 'Additional Fields',
		name: 'additionalFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: show(['create']),
		options: [
			{
				displayName: 'Article Cover Media ID',
				name: 'articleCover',
				type: 'string',
				default: '',
				placeholder: 'e.g. med_abc123',
				description: "The cover image of an X Article, as an ID from the Media resource. Used when 'Content' is X Article.",
			},
			{
				...mediaIdsField,
				description:
					'Images (or one video) to attach to a single post, as IDs from the Media resource, separated by commas',
			},
			{
				displayName: 'Idempotency Key',
				name: 'idempotencyKey',
				type: 'string',
				default: '',
				description:
					"Sending the same key again returns the first post (even if it was canceled or failed) instead of posting again. Leave empty and the node makes one per item and execution, so 'Retry On Fail' never posts twice; retrying a failed execution from the Executions list is a new execution, so posts made before the failure go out again. To guard against that, map an ID unique to each post here, such as an RSS item's guid. Up to 100 characters.",
			},
			{
				displayName: 'Network Versions',
				name: 'overrides',
				type: 'fixedCollection',
				typeOptions: { multipleValues: true },
				default: {},
				placeholder: 'Add Network Version',
				description: "A network's own text instead of the main one",
				options: [
					{
						displayName: 'Version',
						name: 'version',
						values: [
							{
								displayName: 'Network Name or ID',
								name: 'network',
								type: 'options',
								typeOptions: { loadOptionsMethod: 'getNetworks' },
								default: '',
								description:
									'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
							},
							{
								displayName: 'Text',
								name: 'text',
								type: 'string',
								typeOptions: { rows: 3 },
								default: '',
							},
							mediaIdsField,
						],
					},
				],
			},
		],
	},

	// ----- get, update, cancel, retry, delete -----
	postId(['get', 'update', 'cancel', 'retry', 'delete']),
	{
		displayName: 'Also Delete From Networks',
		name: 'fromNetworks',
		type: 'boolean',
		default: false,
		description:
			'Whether to also delete what already went out on X, LinkedIn and the other networks (every part of a thread). Off: it only leaves SocialMCP.',
		displayOptions: show(['delete']),
	},

	// ----- update -----
	{
		displayName: 'Update Fields',
		name: 'updateFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: show(['update']),
		options: [
			{
				displayName: 'Article Cover Media ID',
				name: 'articleCover',
				type: 'string',
				default: '',
				placeholder: 'e.g. med_abc123',
				description: "A new cover image for an X Article, as an ID from the Media resource. Sent with 'Article Title' and 'Text'.",
			},
			{
				displayName: 'Article Title',
				name: 'articleTitle',
				type: 'string',
				default: '',
				description:
					"A new title for an X Article. Sent with the new 'Text'; new text alone keeps the title and cover.",
			},
			{
				...mediaIdsField,
				description: "Media to attach with the new 'Text', separated by commas",
			},
			{
				displayName: 'Move to Next Posting Slot',
				name: 'nextSlot',
				type: 'boolean',
				default: false,
				description: 'Whether to move the post to the next posting slot open on all its accounts',
			},
			{
				displayName: 'Scheduled At',
				name: 'scheduledAt',
				type: 'dateTime',
				default: '',
				description: 'Move the post to this time',
			},
			{
				displayName: 'Text',
				name: 'text',
				type: 'string',
				typeOptions: { rows: 4 },
				default: '',
				description: 'New text for a single post, or for an X Article (in Markdown)',
			},
			{
				displayName: 'Thread Parts',
				name: 'partsList',
				type: 'json',
				default: '[]',
				description:
					'New thread parts: a list of texts, or of objects like {"text": "...", "mediaIds": ["med_..."]}',
			},
		],
	},

	// ----- get many -----
	{
		displayName: 'Return All',
		name: 'returnAll',
		type: 'boolean',
		default: false,
		description: 'Whether to return all results or only up to a given limit',
		displayOptions: show(['getAll']),
	},
	{
		displayName: 'Limit',
		name: 'limit',
		type: 'number',
		typeOptions: { minValue: 1 },
		default: 50,
		description: 'Max number of results to return',
		displayOptions: { show: { resource: ['post'], operation: ['getAll'], returnAll: [false] } },
	},
	{
		displayName: 'Filters',
		name: 'filters',
		type: 'collection',
		placeholder: 'Add Filter',
		default: {},
		displayOptions: show(['getAll']),
		options: [
			{
				displayName: 'Status',
				name: 'status',
				type: 'multiOptions',
				options: POST_STATUSES,
				default: [],
			},
			{
				displayName: 'From',
				name: 'from',
				type: 'dateTime',
				default: '',
				description: 'Posts scheduled at or after this time. With a range, the earliest come first.',
			},
			{
				displayName: 'To',
				name: 'to',
				type: 'dateTime',
				default: '',
				description: 'Posts scheduled before this time',
			},
			{
				displayName: 'Updated Since',
				name: 'updatedSince',
				type: 'dateTime',
				default: '',
				description:
					'Posts that changed at or after this time: published, failed, edited or moved. The least recently changed come first. Use the Updated At of the last post you handled to catch everything since.',
			},
		],
	},
	{
		displayName: 'Simplify',
		name: 'simplify',
		type: 'boolean',
		default: true,
		description:
			'Whether to return a simplified version of the response instead of the raw data',
		displayOptions: show(['get', 'getAll']),
	},
];
