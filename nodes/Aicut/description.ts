import type { INodeProperties } from 'n8n-workflow';

const MEDIA = ['video', 'image', 'audio'];
const show = (resource: string[], operation?: string[]) => ({
	show: operation ? { resource, operation } : { resource },
});

export const descriptionProperties: INodeProperties[] = [
	{
		displayName: 'Resource',
		name: 'resource',
		type: 'options',
		noDataExpression: true,
		options: [
			{ name: 'Account', value: 'account' },
			{ name: 'Audio', value: 'audio' },
			{ name: 'Image', value: 'image' },
			{ name: 'Model', value: 'model' },
			{ name: 'Video', value: 'video' },
		],
		default: 'image',
	},
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: show(MEDIA),
		options: [
			{
				name: 'Estimate Cost',
				value: 'estimate',
				action: 'Estimate the token cost',
				description: 'Price a generation without creating it or spending tokens',
			},
			{
				name: 'Generate',
				value: 'generate',
				action: 'Generate',
				description: 'Create a video, image or audio (spends tokens, up to Max Tokens)',
			},
			{ name: 'Get', value: 'get', action: 'Get a job', description: 'Read a job by its ID' },
			{
				name: 'Wait for Completion',
				value: 'wait',
				action: 'Wait for a job to finish',
				description: 'Poll a job every 15 seconds, up to 30 minutes',
			},
		],
		default: 'generate',
	},
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: show(['account']),
		options: [
			{
				name: 'Get Balance',
				value: 'balance',
				action: 'Get the token balance',
				description: 'Read your token balance and tier',
			},
		],
		default: 'balance',
	},
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: show(['model']),
		options: [
			{
				name: 'List Models',
				value: 'list',
				action: 'List models',
				description: 'List the models with their parameters and prices',
			},
		],
		default: 'list',
	},
	{
		displayName: 'Model Name or ID',
		name: 'model',
		type: 'options',
		required: true,
		typeOptions: { loadOptionsMethod: 'getModels', loadOptionsDependsOn: ['resource'] },
		displayOptions: show(MEDIA, ['generate', 'estimate']),
		default: '',
		description:
			'The model to use. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
	},
	{
		displayName: 'Prompt',
		name: 'prompt',
		type: 'string',
		typeOptions: { rows: 4 },
		required: true,
		displayOptions: show(MEDIA, ['generate', 'estimate']),
		default: '',
		description: 'What to create',
	},
	{
		displayName: 'Max Tokens',
		name: 'maxTokens',
		type: 'number',
		typeOptions: { minValue: 0 },
		required: true,
		displayOptions: show(MEDIA, ['generate']),
		default: 50,
		description:
			'The most tokens this call may spend. Refused above the credential "Max Tokens per Call"; the API answers 409 if the price is higher.',
	},
	{
		displayName: 'Wait for Completion',
		name: 'waitForCompletion',
		type: 'boolean',
		displayOptions: show(MEDIA, ['generate']),
		default: true,
		description:
			'Whether to poll every 15 seconds until the job is done (30 minutes at most) and return the finished job',
	},
	{
		displayName: 'Additional Fields (JSON)',
		name: 'additionalFields',
		type: 'json',
		displayOptions: show(MEDIA, ['generate', 'estimate']),
		default: '{}',
		description:
			'Other fields of the model, as published by List Models (for example aspect_ratio, resolution, duration; for speech models also voice, see GET /v1/voices). The Prompt field is sent as text to audio models that take text, not prompt. count and prompts are not supported. Model, Prompt and Max Tokens above win over the same keys here.',
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add Option',
		displayOptions: show(MEDIA, ['generate']),
		default: {},
		options: [
			{
				displayName: 'Idempotency Key',
				name: 'idempotencyKey',
				type: 'string',
				default: '',
				description:
					'Override the automatic key. By default every item of every run gets its own key, so a retried item replays the same job instead of buying a second one.',
			},
		],
	},
	{
		displayName: 'Job ID',
		name: 'jobId',
		type: 'string',
		required: true,
		displayOptions: show(MEDIA, ['get', 'wait']),
		default: '',
	},
	{
		displayName: 'Search',
		name: 'query',
		type: 'string',
		displayOptions: show(['model']),
		default: '',
		description: 'Narrow the list by words, for example "veo" or "cheap"',
	},
	{
		displayName: 'Type',
		name: 'modelType',
		type: 'options',
		displayOptions: show(['model']),
		options: [
			{ name: 'All', value: '' },
			{ name: 'Audio', value: 'audio' },
			{ name: 'Image', value: 'image' },
			{ name: 'Video', value: 'video' },
		],
		default: '',
	},
];
