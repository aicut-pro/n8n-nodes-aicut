import { createHash } from 'crypto';

export interface KeyParts {
	instanceId: string;
	workflowId: string;
	executionId: string;
	nodeId: string;
	runIndex: number;
	itemIndex: number;
	/** `canonicalHash` of the request body: a changed prompt is a different purchase. */
	bodyHash: string;
}

/**
 * One Idempotency-Key per (instance, workflow, execution, node, run, item): a retry of the same
 * item inside the same execution replays the same job, any other item or run is a new purchase.
 */
export function buildIdempotencyKey(parts: KeyParts): string {
	const raw = JSON.stringify([
		parts.instanceId,
		parts.workflowId,
		parts.executionId,
		parts.nodeId,
		parts.runIndex,
		parts.itemIndex,
		parts.bodyHash,
	]);
	return `n8n:${createHash('sha256').update(raw, 'utf8').digest('hex')}`;
}

const canonical = (value: unknown): unknown => {
	if (Array.isArray(value)) return value.map(canonical);
	if (typeof value === 'object' && value !== null) {
		return Object.fromEntries(
			Object.entries(value)
				.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
				.map(([key, inner]) => [key, canonical(inner)]),
		);
	}
	return value;
};

/** sha256 of the request body with keys sorted at every level. */
export function canonicalHash(body: Record<string, unknown>): string {
	return createHash('sha256')
		.update(JSON.stringify(canonical(body)), 'utf8')
		.digest('hex');
}

/** A user-chosen key stays per item: the same override on item 0 and 1 would replay one job. */
export const overrideKey = (override: string, itemIndex: number): string =>
	`${override}:${String(itemIndex)}`;
