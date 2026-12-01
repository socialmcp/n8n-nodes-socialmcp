import type { INodeProperties } from 'n8n-workflow';

const limitFields = (resource: string): INodeProperties[] => [
	{
		displayName: 'Return All',
		name: 'returnAll',
		type: 'boolean',
		default: true,
		description: 'Whether to return all results or only up to a given limit',
		displayOptions: { show: { resource: [resource], operation: ['getAll'] } },
	},
	{
		displayName: 'Limit',
		name: 'limit',
		type: 'number',
		typeOptions: { minValue: 1 },
		default: 50,
		description: 'Max number of results to return',
		displayOptions: { show: { resource: [resource], operation: ['getAll'], returnAll: [false] } },
	},
];

export const accountOperations: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['account'] } },
		options: [
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'List your connected social accounts',
				action: 'Get many accounts',
			},
		],
		default: 'getAll',
	},
];

export const accountFields: INodeProperties[] = limitFields('account');

export const networkOperations: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['network'] } },
		options: [
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'List the networks you can post to, with their length and image limits',
				action: 'Get many networks',
			},
		],
		default: 'getAll',
	},
];

export const networkFields: INodeProperties[] = limitFields('network');

export const postingSlotOperations: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['postingSlot'] } },
		options: [
			{
				name: 'Get Next',
				value: 'getNext',
				description: 'Where a new post would go in the queue on each account. Nothing is saved.',
				action: 'Get the next posting slots',
			},
			{
				name: 'Get Open',
				value: 'getOpen',
				description: 'Upcoming posting slots with no post yet, in a date range',
				action: 'Get open posting slots',
			},
		],
		default: 'getNext',
	},
];

export const postingSlotFields: INodeProperties[] = [
	{
		displayName: 'Account Names or IDs',
		name: 'accounts',
		type: 'multiOptions',
		typeOptions: { loadOptionsMethod: 'getAccounts' },
		required: true,
		default: [],
		description:
			'Choose from the list, or specify IDs using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
		displayOptions: { show: { resource: ['postingSlot'], operation: ['getNext'] } },
	},
	{
		displayName: 'Additional Fields',
		name: 'additionalFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: { show: { resource: ['postingSlot'], operation: ['getNext'] } },
		options: [
			{
				displayName: 'Thread Parts',
				name: 'units',
				type: 'number',
				typeOptions: { minValue: 1, maxValue: 25 },
				default: 1,
				description: 'Number of parts in the thread, on networks that take threads',
			},
		],
	},
	{
		displayName: 'From',
		name: 'from',
		type: 'dateTime',
		required: true,
		default: '',
		description: 'Start of the range',
		displayOptions: { show: { resource: ['postingSlot'], operation: ['getOpen'] } },
	},
	{
		displayName: 'To',
		name: 'to',
		type: 'dateTime',
		required: true,
		default: '',
		description: 'End of the range (up to about two months after the start)',
		displayOptions: { show: { resource: ['postingSlot'], operation: ['getOpen'] } },
	},
];
