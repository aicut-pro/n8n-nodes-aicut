import {
	NodeConnectionTypes,
	NodeOperationError,
	sleep,
	type IDataObject,
	type IExecuteFunctions,
	type INode,
	type ILoadOptionsFunctions,
	type INodeExecutionData,
	type INodePropertyOptions,
	type INodeType,
	type INodeTypeDescription,
} from 'n8n-workflow';
import { aicutRequest, isTransient } from './lib/client';
import { assertWithinCeiling, parseAdditionalFields, redact } from './lib/guards';
import { buildIdempotencyKey, canonicalHash, overrideKey } from './lib/idempotency';
import { waitForJob, type PolledJob } from './lib/poll';
import { descriptionProperties } from './description';

const MEDIA_PATHS: Record<string, string> = {
	video: '/v1/videos',
	image: '/v1/images',
	audio: '/v1/audio',
};

interface ModelsPage {
	models: { id: string }[];
}

interface Job extends PolledJob {
	id: string;
	error?: { message?: string | null };
}

async function finish(node: INode, read: () => Promise<Job>, id: string): Promise<Job> {
	let job: Job;
	try {
		job = (await waitForJob(id, read, sleep, isTransient)) as Job;
	} catch (error) {
		const message = error instanceof Error ? error.message : 'wait failed';
		throw new NodeOperationError(node, message.includes(id) ? message : `${message} (job ${id})`);
	}
	if (job.status === 'failed') {
		throw new NodeOperationError(
			node,
			`Job ${id} failed: ${job.error?.message ?? 'no reason given'}`,
		);
	}
	return job;
}

/** Audio models take their text as `text` unless the model publishes a `prompt` parameter. */
async function audioTextField(ctx: IExecuteFunctions, model: string): Promise<'prompt' | 'text'> {
	const page = await aicutRequest<{ models: { parameters?: { name: string }[] }[] }>(ctx, {
		method: 'GET',
		path: '/v1/models',
		qs: { model, type: 'audio' },
	});
	const names = page.models[0]?.parameters?.map((parameter) => parameter.name) ?? [];
	return names.includes('prompt') ? 'prompt' : 'text';
}

export class Aicut implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'aicut',
		name: 'aicut',
		icon: { light: 'file:aicut.svg', dark: 'file:aicut.dark.svg' },
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Generate AI video, images and audio with aicut',
		defaults: { name: 'aicut' },
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'aicutApi', required: true }],
		properties: descriptionProperties,
	};

	methods = {
		loadOptions: {
			async getModels(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const resource = this.getCurrentNodeParameter('resource') as string;
				const page = await aicutRequest<ModelsPage>(this, {
					method: 'GET',
					path: '/v1/models',
					qs: { type: resource },
				});
				return page.models.map((model) => ({ name: model.id, value: model.id }));
			},
		},
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const out: INodeExecutionData[] = [];
		const node = this.getNode();

		for (let itemIndex = 0; itemIndex < items.length; itemIndex++) {
			let jobId: string | undefined;
			try {
				const resource = this.getNodeParameter('resource', itemIndex) as string;
				const operation = this.getNodeParameter('operation', itemIndex) as string;
				let result: IDataObject;

				if (resource === 'account') {
					const me = await aicutRequest<IDataObject>(this, { method: 'GET', path: '/v1/me' });
					result = { balance: me.balance as number, tier: me.tier as string };
				} else if (resource === 'model') {
					const query = this.getNodeParameter('query', itemIndex, '') as string;
					const type = this.getNodeParameter('modelType', itemIndex, '') as string;
					const qs: IDataObject = {};
					if (query) qs.q = query;
					if (type) qs.type = type;
					result = (await aicutRequest<IDataObject>(this, {
						method: 'GET',
						path: '/v1/models',
						qs,
					})) as IDataObject;
				} else {
					const base = MEDIA_PATHS[resource];
					if (operation === 'get' || operation === 'wait') {
						const rawId = this.getNodeParameter('jobId', itemIndex) as string;
						jobId = rawId;
						const id = encodeURIComponent(rawId);
						const read = () => aicutRequest<Job>(this, { method: 'GET', path: `${base}/${id}` });
						const job = operation === 'wait' ? await finish(node, read, id) : await read();
						result = job as unknown as IDataObject;
					} else {
						const model = this.getNodeParameter('model', itemIndex) as string;
						const textField = resource === 'audio' ? await audioTextField(this, model) : 'prompt';
						const body = parseAdditionalFields(
							node,
							this.getNodeParameter('additionalFields', itemIndex, '{}'),
						);
						delete body.prompt;
						delete body.text;
						body.model = model;
						body[textField] = this.getNodeParameter('prompt', itemIndex) as string;
						if (operation === 'estimate') {
							delete body.max_tokens;
							body.estimate_only = true;
							result = await aicutRequest<IDataObject>(this, {
								method: 'POST',
								path: base,
								body,
							});
						} else {
							const maxTokens = this.getNodeParameter('maxTokens', itemIndex) as number;
							const credentials = await this.getCredentials('aicutApi');
							assertWithinCeiling(node, maxTokens, Number(credentials.spendLimit));
							delete body.estimate_only;
							body.max_tokens = maxTokens;
							const override = this.getNodeParameter(
								'options.idempotencyKey',
								itemIndex,
								'',
							) as string;
							const idempotencyKey = override
								? overrideKey(override, itemIndex)
								: buildIdempotencyKey({
										instanceId: this.getInstanceId(),
										workflowId: this.getWorkflow().id ?? '',
										executionId: this.getExecutionId(),
										nodeId: node.id,
										runIndex: this.getWorkflowDataProxy(itemIndex).$runIndex,
										itemIndex,
										bodyHash: canonicalHash(body),
									});
							const created = await aicutRequest<Job>(this, {
								method: 'POST',
								path: base,
								body,
								idempotencyKey,
							});
							jobId = created.id;
							const wait = this.getNodeParameter('waitForCompletion', itemIndex, true) as boolean;
							result = (wait
								? await finish(
										node,
										() => aicutRequest<Job>(this, { method: 'GET', path: `${base}/${created.id}` }),
										created.id,
									)
								: created) as unknown as IDataObject;
						}
					}
				}
				out.push({ json: result, pairedItem: { item: itemIndex } });
			} catch (error) {
				const message = redact(error instanceof Error ? error.message : 'aicut request failed');
				if (this.continueOnFail()) {
					out.push({
						json: { error: message, ...(jobId && { job_id: jobId }) },
						pairedItem: { item: itemIndex },
					});
					continue;
				}
				throw new NodeOperationError(node, message, { itemIndex });
			}
		}
		return [out];
	}
}
