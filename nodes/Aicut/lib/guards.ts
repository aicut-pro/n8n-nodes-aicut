import { NodeOperationError, type IDataObject, type INode } from 'n8n-workflow';

/** Everything an error or an output item may say stays free of key material. */
const KEY_PATTERN = /ak_live_[A-Za-z0-9]+/g;

export function redact(text: string): string {
	return text.replace(KEY_PATTERN, 'ak_live_[redacted]');
}

/**
 * The credential's "Max tokens per call" is the ceiling an AI Agent cannot change: the node refuses
 * any larger `max_tokens` before a request is made. 0 or empty ceiling means the credential is
 * misconfigured, never "unlimited".
 */
export function assertWithinCeiling(node: INode, maxTokens: number, ceiling: number): void {
	if (!Number.isFinite(maxTokens) || maxTokens < 0) {
		throw new NodeOperationError(node, 'Max Tokens must be a number of tokens, 0 or more.');
	}
	if (!Number.isFinite(ceiling) || ceiling <= 0) {
		throw new NodeOperationError(
			node,
			'Set "Max tokens per call" on the aicut credential to a number above 0.',
		);
	}
	if (maxTokens > ceiling) {
		throw new NodeOperationError(
			node,
			`Max Tokens ${String(maxTokens)} is above the ${String(ceiling)} allowed by the credential. Nothing was sent.`,
		);
	}
}

/** Parses "Additional Fields (JSON)"; must be an object, never an array or scalar. */
const UNSUPPORTED_FIELDS = ['prompts', 'count'];

export function parseAdditionalFields(node: INode, raw: unknown): IDataObject {
	if (raw === undefined || raw === null || raw === '') return {};
	let value: unknown = raw;
	if (typeof raw === 'string') {
		try {
			value = JSON.parse(raw);
		} catch {
			throw new NodeOperationError(node, 'Additional Fields (JSON) is not valid JSON.');
		}
	}
	if (typeof value !== 'object' || value === null || Array.isArray(value)) {
		throw new NodeOperationError(node, 'Additional Fields (JSON) must be a JSON object.');
	}
	for (const field of UNSUPPORTED_FIELDS) {
		if (field in value) {
			throw new NodeOperationError(
				node,
				`"${field}" is not supported: one item makes one job. Use more input items instead.`,
			);
		}
	}
	return value as IDataObject;
}

export interface ApiErrorBody {
	code?: string;
	message?: string;
	required?: number;
	balance?: number;
	estimated_tokens?: number;
	max_tokens?: number;
}

/** One readable, key-free line for an API refusal. Never includes request options or headers. */
export function describeApiError(status: number, body: unknown): string {
	const parsed: ApiErrorBody = typeof body === 'object' && body !== null ? body : {};
	const code = typeof parsed.code === 'string' ? parsed.code : 'error';
	const message = typeof parsed.message === 'string' ? parsed.message : 'The request failed.';
	let extra = '';
	if (status === 402 && typeof parsed.required === 'number') {
		extra = ` Needs ${String(parsed.required)} tokens, balance ${String(parsed.balance ?? 0)}.`;
	}
	if (status === 401) {
		return 'aicut rejected the API key (401). Check the credential; the key may be revoked.';
	}
	return redact(`aicut ${String(status)} ${code}: ${message}${extra}`);
}
