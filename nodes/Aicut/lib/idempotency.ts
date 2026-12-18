import { createHash } from 'crypto';

export interface KeyParts {
	instanceId: string;
	workflowId: string;
	executionId: string;
	nodeId: string;
	runIndex: number;
	itemIndex: number;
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
	]);
	return `n8n:${createHash('sha256').update(raw, 'utf8').digest('hex')}`;
}
