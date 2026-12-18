import { describe, expect, it } from 'vitest';
import {
	assertWithinCeiling,
	describeApiError,
	parseAdditionalFields,
	redact,
} from '../nodes/Aicut/lib/guards';
import { buildIdempotencyKey } from '../nodes/Aicut/lib/idempotency';
import { waitForJob, WaitTimeoutError, type PolledJob } from '../nodes/Aicut/lib/poll';

const base = {
	instanceId: 'inst',
	workflowId: 'wf1',
	executionId: '42',
	nodeId: 'node-a',
	runIndex: 0,
	itemIndex: 0,
};
const node = {
	name: 'aicut',
	id: 'n',
	type: 'x',
	typeVersion: 1,
	position: [0, 0],
	parameters: {},
} as never;
const KEY = 'ak_live_' + 'ab12'.repeat(16);

describe('idempotency key', () => {
	it('is n8n: plus 64 hex and stable', () => {
		const key = buildIdempotencyKey(base);
		expect(key).toMatch(/^n8n:[0-9a-f]{64}$/);
		expect(buildIdempotencyKey(base)).toBe(key);
	});
	it('differs per node, run, item, execution and workflow', () => {
		const keys = [
			base,
			{ ...base, nodeId: 'node-b' },
			{ ...base, runIndex: 1 },
			{ ...base, itemIndex: 1 },
			{ ...base, executionId: '43' },
			{ ...base, workflowId: 'wf2' },
		].map(buildIdempotencyKey);
		expect(new Set(keys).size).toBe(keys.length);
	});
	it('does not collide across the separator', () => {
		const a = buildIdempotencyKey({ ...base, workflowId: 'a', executionId: 'b|c' });
		const b = buildIdempotencyKey({ ...base, workflowId: 'a|b', executionId: 'c' });
		expect(a).not.toBe(b);
	});
});

describe('max tokens ceiling', () => {
	it('refuses above the credential ceiling', () => {
		expect(() => assertWithinCeiling(node, 101, 100)).toThrow(/above the 100/);
	});
	it('allows at or below', () => {
		expect(() => assertWithinCeiling(node, 100, 100)).not.toThrow();
		expect(() => assertWithinCeiling(node, 0, 100)).not.toThrow();
	});
	it('refuses a missing or zero ceiling and bad values', () => {
		expect(() => assertWithinCeiling(node, 1, 0)).toThrow();
		expect(() => assertWithinCeiling(node, 1, NaN)).toThrow();
		expect(() => assertWithinCeiling(node, -1, 100)).toThrow();
	});
});

describe('no key leaks', () => {
	it('redacts a key anywhere in text', () => {
		expect(redact(`bad ${KEY} here`)).not.toContain('ak_live_ab12');
	});
	it('api error text never carries the key, even if the API echoed it', () => {
		const text = describeApiError(400, { code: 'bad', message: `key ${KEY} wrong` });
		expect(text).not.toContain(KEY);
		expect(describeApiError(401, { message: KEY })).not.toContain('ak_live_');
	});
	it('402 names the shortfall', () => {
		expect(
			describeApiError(402, { code: 'insufficient_tokens', message: 'x', required: 5, balance: 2 }),
		).toContain('Needs 5 tokens, balance 2');
	});
});

describe('additional fields', () => {
	it('parses an object, rejects the rest', () => {
		expect(parseAdditionalFields(node, '{"a":1}')).toEqual({ a: 1 });
		expect(parseAdditionalFields(node, '')).toEqual({});
		expect(() => parseAdditionalFields(node, '[1]')).toThrow();
		expect(() => parseAdditionalFields(node, '{')).toThrow();
	});
});

describe('wait for completion', () => {
	const job = (status: PolledJob['status']): PolledJob => ({ status });
	it('polls until succeeded', async () => {
		const seq = [job('queued'), job('processing'), job('succeeded')];
		const sleeps: number[] = [];
		const result = await waitForJob(
			'j',
			async () => seq.shift() as PolledJob,
			async (ms) => void sleeps.push(ms),
		);
		expect(result.status).toBe('succeeded');
		expect(sleeps).toEqual([15_000, 15_000]);
	});
	it('gives up after the 30 minute cap', async () => {
		let sleeps = 0;
		await expect(
			waitForJob(
				'j',
				async () => job('processing'),
				async () => void sleeps++,
			),
		).rejects.toBeInstanceOf(WaitTimeoutError);
		expect(sleeps).toBe(120);
	});
});
