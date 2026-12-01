import type { INodeProperties } from 'n8n-workflow';

const show = (operation: string[]) => ({ show: { resource: ['media'], operation } });

export const mediaOperations: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['media'] } },
		options: [
			{
				name: 'Add From URL',
				value: 'createFromUrl',
				description: 'Add an image or video from a public link (Dropbox and Google Drive links work too)',
				action: 'Add media from URL',
			},
			{
				name: 'Upload',
				value: 'upload',
				description: 'Upload an image or video file from a binary property',
				action: 'Upload media',
			},
		],
		default: 'upload',
	},
];

export const mediaFields: INodeProperties[] = [
	{
		displayName: 'Input Binary Field',
		name: 'binaryPropertyName',
		type: 'string',
		required: true,
		default: 'data',
		placeholder: 'e.g. data',
		hint: 'The name of the input binary field holding the file',
		description:
			'Images: JPG, PNG, WebP or GIF up to 5 MB. Videos: MP4 or MOV up to 1 GB, sent in parts.',
		displayOptions: show(['upload']),
	},
	{
		displayName: 'URL',
		name: 'url',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'e.g. https://example.com/image.png',
		description: 'A public https link to the image or video',
		displayOptions: show(['createFromUrl']),
	},
	{
		displayName: 'Additional Fields',
		name: 'additionalFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: show(['upload', 'createFromUrl']),
		options: [
			{
				displayName: 'Alt Text',
				name: 'alt',
				type: 'string',
				default: '',
				placeholder: 'e.g. A screenshot of the new dark mode',
				description: 'What the image or video shows, for people who cannot see it',
			},
		],
	},
];
