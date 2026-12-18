export const POLL_INTERVAL_MS = 15_000;
export const POLL_CAP_MS = 30 * 60_000;

export interface PolledJob {
	status: 'queued' | 'processing' | 'succeeded' | 'failed';
	[field: string]: unknown;
}

export class WaitTimeoutError extends Error {
	constructor(public readonly jobId: string) {
		super(
			`Job ${jobId} did not finish within 30 minutes. It keeps running: read it later with Get.`,
		);
	}
}

/** Polls every 15 s until the job is terminal; gives up (without cancelling) after 30 minutes. */
export async function waitForJob(
	jobId: string,
	read: () => Promise<PolledJob>,
	sleep: (ms: number) => Promise<void>,
	isTransient: (error: unknown) => boolean = () => false,
	intervalMs = POLL_INTERVAL_MS,
	capMs = POLL_CAP_MS,
): Promise<PolledJob> {
	let waited = 0;
	let job: PolledJob | undefined;
	for (;;) {
		try {
			job = await read();
		} catch (error) {
			// A 429, 5xx or network blip must not abandon a job that is still being paid for.
			// eslint-disable-next-line @n8n/community-nodes/require-node-api-error -- already a NodeOperationError from aicutRequest, wrapped with the job id by the caller
			if (!isTransient(error)) throw error;
		}
		if (job && job.status !== 'queued' && job.status !== 'processing') return job;
		if (waited >= capMs) throw new WaitTimeoutError(jobId);
		await sleep(intervalMs);
		waited += intervalMs;
	}
}
