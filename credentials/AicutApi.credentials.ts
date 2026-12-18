import type {
	IAuthenticateGeneric,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class AicutApi implements ICredentialType {
	name = 'aicutApi';

	displayName = 'Aicut API';

	icon = { light: 'file:aicut.svg', dark: 'file:aicut.dark.svg' } as const;

	documentationUrl = 'https://github.com/aicut-pro/n8n-nodes-aicut#credentials';

	// The key may only be decrypted for this node (and its tool variant): the HTTP Request node,
	// and an AI Agent calling it as a tool, cannot send it to another host.
	supportedNodes = ['n8n-nodes-aicut.aicut', 'n8n-nodes-aicut.aicutTool'];

	restrictToSupportedNodes = true as const;

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			required: true,
			default: '',
			description: 'An aicut API key (starts with ak_live_)',
		},
		{
			displayName: 'Max Tokens per Call',
			name: 'spendLimit',
			type: 'number',
			required: true,
			default: 100,
			description:
				'The most tokens one generate call may spend. The node refuses a larger Max Tokens before sending anything; an AI Agent cannot change this.',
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
			baseURL: 'https://api.aicut.pro',
			url: '/v1/me',
		},
	};
}
