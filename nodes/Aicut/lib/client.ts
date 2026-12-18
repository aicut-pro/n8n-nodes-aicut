import type {
	IDataObject,
	IExecuteFunctions,
	IHttpRequestMethods,
	ILoadOptionsFunctions,
} from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';
import { describeApiError, redact } from './guards';

export const API_HOST = 'https://api.aicut.pro';

type Context = IExecuteFunctions | ILoadOptionsFunctions;

export interface ApiRequest {
	method: IHttpRequestMethods;
	path: string;
	body?: IDataObject;
	qs?: IDataObject;
	idempotencyKey?: string;
}

/**
 * One request to the fixed aicut host with the credential's Bearer header. A refusal or a network
 * failure is rethrown as a plain Error carrying only the API's code and message, so no request
 * option, header or key can reach a workflow's error output.
 */
export async function aicutRequest<T>(ctx: Context, request: ApiRequest): Promise<T> {
	let response: { statusCode: number; body: unknown };
	try {
		response = (await ctx.helpers.httpRequestWithAuthentication.call(ctx, 'aicutApi', {
			method: request.method,
			url: `${API_HOST}${request.path}`,
			body: request.body,
			qs: request.qs,
			headers: request.idempotencyKey ? { 'Idempotency-Key': request.idempotencyKey } : undefined,
			json: true,
			returnFullResponse: true,
			ignoreHttpStatusErrors: true,
		})) as { statusCode: number; body: unknown };
	} catch (error) {
		const reason = error instanceof Error ? error.message : 'unknown error';
		throw new NodeOperationError(
			ctx.getNode(),
			redact(`Could not reach aicut: ${reason.split('\n')[0]}`),
		);
	}
	if (response.statusCode >= 400) {
		throw new NodeOperationError(
			ctx.getNode(),
			describeApiError(response.statusCode, response.body),
		);
	}
	return response.body as T;
}
