import type {
	IAuthenticateGeneric,
	Icon,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class SocialMcpApi implements ICredentialType {
	name = 'socialMcpApi';

	displayName = 'SocialMCP API';

	icon: Icon = 'file:../icons/socialmcp.svg';

	documentationUrl = 'https://getsocialmcp.com/docs/api';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			required: true,
			default: '',
			placeholder: 'e.g. smcp_...',
			description:
				'Create a key in SocialMCP under Settings → Developers: https://getsocialmcp.com/app/settings?section=developers',
		},
		{
			displayName: 'Base URL',
			name: 'baseUrl',
			type: 'string',
			default: 'https://getsocialmcp.com/api/v1',
			description: 'Leave as it is unless SocialMCP support gave you another address',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bearer {{$credentials.apiKey}}',
			},
		},
	};

	test: ICredentialTestRequest = {
		request: {
			baseURL: '={{$credentials.baseUrl || "https://getsocialmcp.com/api/v1"}}',
			url: '/me',
			method: 'GET',
		},
	};
}
