import { describe, expect, it } from 'vitest';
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
		getExecuteData: () => ({ runIndex: setup.runIndex ?? 0 }),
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
