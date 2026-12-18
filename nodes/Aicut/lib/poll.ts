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
	intervalMs = POLL_INTERVAL_MS,
	capMs = POLL_CAP_MS,
): Promise<PolledJob> {
	let waited = 0;
	let job = await read();
	while (job.status === 'queued' || job.status === 'processing') {
		if (waited >= capMs) throw new WaitTimeoutError(jobId);
		await sleep(intervalMs);
		waited += intervalMs;
		job = await read();
	}
	return job;
}
