import { describe, expect, it, vi } from 'vitest';

vi.mock('n8n-workflow', async (original) => ({
	...(await original<typeof import('n8n-workflow')>()),
	sleep: async () => {},
}));
import type { IExecuteFunctions } from 'n8n-workflow';
import { Aicut } from '../nodes/Aicut/Aicut.node';

const KEY = 'ak_live_' + 'cd34'.repeat(16);

interface Sent {
	method: string;
	url: string;
	headers?: Record<string, string>;
	body?: Record<string, unknown>;
}

interface Setup {
	items: number;
	params: Record<string, unknown>;
	ceiling?: number;
	nodeId?: string;
	runIndex?: number;
	respond?: (sent: Sent) => { statusCode: number; body: unknown };
	continueOnFail?: boolean;
}

function makeContext(setup: Setup) {
	const sent: Sent[] = [];
	const respond =
		setup.respond ??
		((s: Sent) =>
			s.method === 'POST'
				? { statusCode: 200, body: { id: 'job1', status: 'queued', estimated_tokens: 3 } }
				: { statusCode: 200, body: { id: 'job1', status: 'succeeded', url: 'https://x/y.png' } });
	const ctx = {
		getInputData: () => Array.from({ length: setup.items }, () => ({ json: {} })),
		getNode: () => ({
			id: setup.nodeId ?? 'n1',
			name: 'aicut',
			type: 'aicut',
			typeVersion: 1,
			position: [0, 0],
			parameters: {},
		}),
		getWorkflowDataProxy: () => ({ $runIndex: setup.runIndex ?? 0 }),
		getInstanceId: () => 'inst',
		getWorkflow: () => ({ id: 'wf' }),
		getExecutionId: () => 'ex1',
		continueOnFail: () => setup.continueOnFail ?? false,
		getCredentials: async () => ({ apiKey: KEY, spendLimit: setup.ceiling ?? 100 }),
		getNodeParameter: (name: string, _i: number, fallback?: unknown) =>
			name in setup.params ? setup.params[name] : fallback,
		helpers: {
			httpRequestWithAuthentication: async (_cred: string, options: Sent) => {
				sent.push(options);
				return respond(options);
			},
		},
	};
	return { ctx: ctx as unknown as IExecuteFunctions, sent };
}

const generate = {
	resource: 'image',
	operation: 'generate',
	model: 'm1',
	prompt: 'a cat',
	maxTokens: 50,
	waitForCompletion: false,
	additionalFields: '{"aspect_ratio":"1:1","max_tokens":9999,"estimate_only":true}',
};

export const makeCtx = makeContext;
const run = (ctx: IExecuteFunctions) => new Aicut().execute.call(ctx);

describe('Aicut node', () => {
	it('gives two items and two runs distinct idempotency keys; two nodes too', async () => {
		const keys: string[] = [];
		for (const [nodeId, runIndex] of [
			['n1', 0],
			['n1', 1],
			['n2', 0],
		] as const) {
			const { ctx, sent } = makeContext({ items: 2, params: generate, nodeId, runIndex });
			await run(ctx);
			keys.push(
				...sent.filter((s) => s.method === 'POST').map((s) => s.headers!['Idempotency-Key']),
			);
		}
		expect(keys).toHaveLength(6);
		expect(new Set(keys).size).toBe(6);
		keys.forEach((k) => expect(k).toMatch(/^n8n:[0-9a-f]{64}$/));
	});

	it('sends the explicit max_tokens and no estimate_only on Generate, fixed host', async () => {
		const { ctx, sent } = makeContext({ items: 1, params: generate });
		await run(ctx);
		expect(sent[0].url).toBe('https://api.aicut.pro/v1/images');
		expect(sent[0].body).toEqual({
			aspect_ratio: '1:1',
			model: 'm1',
			prompt: 'a cat',
			max_tokens: 50,
		});
	});

	it('refuses max tokens above the credential ceiling and sends nothing', async () => {
		const { ctx, sent } = makeContext({
			items: 1,
			params: { ...generate, maxTokens: 500 },
			ceiling: 100,
		});
		await expect(run(ctx)).rejects.toThrow(/above the 100/);
		expect(sent).toHaveLength(0);
	});

	it('Estimate Cost sends estimate_only and no max_tokens', async () => {
		const { ctx, sent } = makeContext({ items: 1, params: { ...generate, operation: 'estimate' } });
		await run(ctx);
		expect(sent[0].body).toMatchObject({ estimate_only: true });
		expect(sent[0].body).not.toHaveProperty('max_tokens');
	});

	it('an API refusal that echoes the key never reaches the error', async () => {
		const { ctx } = makeContext({
			items: 1,
			params: generate,
			respond: () => ({ statusCode: 400, body: { code: 'bad', message: `nope ${KEY}` } }),
		});
		const error = await run(ctx).catch((e: Error) => e);
		expect(String((error as Error).message)).not.toContain(KEY);
		expect(JSON.stringify(error, Object.getOwnPropertyNames(error))).not.toContain('ak_live_cd34');
	});

	it('continueOnFail output carries no key; a failed job is an error', async () => {
		const { ctx } = makeContext({
			items: 1,
			params: { ...generate, waitForCompletion: true },
			continueOnFail: true,
			respond: (s) =>
				s.method === 'POST'
					? { statusCode: 200, body: { id: 'j', status: 'queued' } }
					: {
							statusCode: 200,
							body: { id: 'j', status: 'failed', error: { message: `boom ${KEY}` } },
						},
		});
		const [out] = await run(ctx);
		expect(JSON.stringify(out)).not.toContain('ak_live_cd34');
		expect(JSON.stringify(out)).toContain('failed');
	});

	it('Get Balance returns only balance and tier', async () => {
		const { ctx, sent } = makeContext({
			items: 1,
			params: { resource: 'account', operation: 'balance' },
			respond: () => ({
				statusCode: 200,
				body: { id: 'u', email: 'a@b.c', tier: 'paid', balance: 12 },
			}),
		});
		const [out] = await run(ctx);
		expect(sent[0].url).toBe('https://api.aicut.pro/v1/me');
		expect(out[0].json).toEqual({ balance: 12, tier: 'paid' });
	});
});

describe('review fixes', () => {
	const models = (parameters: string[]) => ({
		statusCode: 200,
		body: { models: [{ id: 'm1', parameters: parameters.map((name) => ({ name })) }] },
	});
	const audioRespond = (parameters: string[]) => (s: Sent) =>
		s.url.endsWith('/v1/models')
			? models(parameters)
			: { statusCode: 200, body: { id: 'a1', status: 'queued' } };
	const audio = {
		...generate,
		resource: 'audio',
		additionalFields: '{"voice":"v1","prompt":"stray","text":"stray"}',
	};

	it('audio sends the Prompt field as text when the model has no prompt parameter', async () => {
		const { ctx, sent } = makeContext({
			items: 1,
			params: audio,
			respond: audioRespond(['text', 'voice']),
		});
		await run(ctx);
		const post = sent.find((x) => x.method === 'POST')!;
		expect(post.url).toBe('https://api.aicut.pro/v1/audio');
		expect(post.body).toMatchObject({ text: 'a cat', voice: 'v1', model: 'm1' });
		expect(post.body).not.toHaveProperty('prompt');
	});

	it('audio sends prompt when the model publishes prompt', async () => {
		const { ctx, sent } = makeContext({
			items: 1,
			params: audio,
			respond: audioRespond(['prompt', 'duration']),
		});
		await run(ctx);
		const post = sent.find((x) => x.method === 'POST')!;
		expect(post.body).toMatchObject({ prompt: 'a cat' });
		expect(post.body).not.toHaveProperty('text');
	});

	it('audio estimate uses the same field rule', async () => {
		const { ctx, sent } = makeContext({
			items: 1,
			params: { ...audio, operation: 'estimate' },
			respond: audioRespond(['text']),
		});
		await run(ctx);
		expect(sent.find((x) => x.method === 'POST')!.body).toMatchObject({
			text: 'a cat',
			estimate_only: true,
		});
	});

	it('image and video always send prompt and never look the model up', async () => {
		const { ctx, sent } = makeContext({ items: 1, params: generate });
		await run(ctx);
		expect(sent.filter((x) => x.url.endsWith('/v1/models'))).toHaveLength(0);
		expect(sent[0].body).toHaveProperty('prompt', 'a cat');
	});

	const postKey = async (params: Record<string, unknown>) => {
		const { ctx, sent } = makeContext({ items: 1, params });
		await run(ctx);
		return sent.find((x) => x.method === 'POST')!.headers!['Idempotency-Key'];
	};

	it('a changed prompt or field changes the key; field order does not', async () => {
		const a = await postKey(generate);
		expect(await postKey(generate)).toBe(a);
		expect(await postKey({ ...generate, prompt: 'a dog' })).not.toBe(a);
		expect(await postKey({ ...generate, maxTokens: 40 })).not.toBe(a);
		const f1 = await postKey({ ...generate, additionalFields: '{"a":1,"b":2}' });
		const f2 = await postKey({ ...generate, additionalFields: '{"b":2,"a":1}' });
		expect(f1).toBe(f2);
		expect(await postKey({ ...generate, additionalFields: '{"a":1,"b":3}' })).not.toBe(f1);
	});

	it('an override key gets the item index appended', async () => {
		const { ctx, sent } = makeContext({
			items: 2,
			params: { ...generate, 'options.idempotencyKey': 'mine' },
		});
		await run(ctx);
		const keys = sent.filter((x) => x.method === 'POST').map((x) => x.headers!['Idempotency-Key']);
		expect(keys).toEqual(['mine:0', 'mine:1']);
	});

	it('refuses prompts and count with a clear message and sends nothing', async () => {
		for (const field of ['{"count":2}', '{"prompts":["a"]}']) {
			const { ctx, sent } = makeContext({
				items: 1,
				params: { ...generate, additionalFields: field },
			});
			await expect(run(ctx)).rejects.toThrow(/not supported: one item makes one job/);
			expect(sent).toHaveLength(0);
		}
	});

	it('does not follow redirects', async () => {
		const { ctx, sent } = makeContext({
			items: 1,
			params: { resource: 'account', operation: 'balance' },
		});
		await run(ctx);
		expect((sent[0] as unknown as { disableFollowRedirect: boolean }).disableFollowRedirect).toBe(
			true,
		);
	});

	it('a redirect answer is an error, not a result', async () => {
		const { ctx } = makeContext({
			items: 1,
			params: { resource: 'account', operation: 'balance' },
			respond: () => ({ statusCode: 302, body: '' }),
		});
		await expect(run(ctx)).rejects.toThrow(/302/);
	});

	it('the credential only works for the aicut node and its tool variant', async () => {
		const { AicutApi } = await import('../credentials/AicutApi.credentials');
		const credential = new AicutApi();
		expect(credential.restrictToSupportedNodes).toBe(true);
		expect(credential.supportedNodes).toEqual([
			'n8n-nodes-aicut.aicut',
			'n8n-nodes-aicut.aicutTool',
		]);
	});

	it('wait survives transient poll failures and keeps polling', async () => {
		let polls = 0;
		const { ctx } = makeContext({
			items: 1,
			params: { ...generate, waitForCompletion: true },
			respond: (s) => {
				if (s.method === 'POST') return { statusCode: 200, body: { id: 'j9', status: 'queued' } };
				polls++;
				if (polls === 1) return { statusCode: 503, body: { code: 'unavailable', message: 'busy' } };
				if (polls === 2)
					return { statusCode: 429, body: { code: 'rate_limited', message: 'slow down' } };
				return { statusCode: 200, body: { id: 'j9', status: 'succeeded', url: 'https://x' } };
			},
		});
		const [out] = await run(ctx);
		expect(out[0].json).toMatchObject({ id: 'j9', status: 'succeeded' });
		expect(polls).toBe(3);
	});

	it('a permanent poll error stops the wait and names the job id in error and item', async () => {
		const respond = (s: Sent) =>
			s.method === 'POST'
				? { statusCode: 200, body: { id: 'j7', status: 'queued' } }
				: { statusCode: 404, body: { code: 'not_found', message: 'Job not found.' } };
		const params = { ...generate, waitForCompletion: true };
		const failing = makeContext({ items: 1, params, respond });
		await expect(run(failing.ctx)).rejects.toThrow(/j7/);
		const soft = makeContext({ items: 1, params, respond, continueOnFail: true });
		const [out] = await run(soft.ctx);
		expect(out[0].json).toMatchObject({ job_id: 'j7' });
		expect(String((out[0].json as { error: string }).error)).toContain('j7');
	});
});
