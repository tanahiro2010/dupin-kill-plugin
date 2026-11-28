import { identifyProcess, readCurrentUserId, sendSignal } from './provider.ts';
import { isProtectedProcess, isSameProcess } from './resolver.ts';
import type { ProcessTarget } from '../types.ts';

export type TerminationResult =
	| 'invalid-target'
	| 'protected-process'
	| 'not-owned'
	| 'already-exited'
	| 'identity-changed'
	| 'signal-failed'
	| 'terminated'
	| 'still-running'
	| 'force-terminated';

function isValidTarget(value: unknown): value is ProcessTarget {
	if (typeof value !== 'object' || value === null) return false;
	const target = value as Partial<ProcessTarget>;
	return (
		Number.isSafeInteger(target.pid) &&
		Number.isSafeInteger(target.uid) &&
		typeof target.name === 'string' &&
		typeof target.executablePath === 'string' &&
		typeof target.startedAt === 'number' &&
		Number.isFinite(target.startedAt)
	);
}

async function verifyTarget(value: unknown): Promise<TerminationResult | ProcessTarget> {
	if (!isValidTarget(value)) return 'invalid-target';
	if (isProtectedProcess(value)) return 'protected-process';

	const currentUid = await readCurrentUserId();
	if (currentUid === null || currentUid !== value.uid) return 'not-owned';

	const current = await identifyProcess(value.pid);
	if (!current) return 'already-exited';
	if (!isSameProcess(value, current)) return 'identity-changed';
	return value;
}

export async function terminateProcess(value: unknown): Promise<TerminationResult> {
	const verified = await verifyTarget(value);
	if (typeof verified === 'string') return verified;

	const sent = await sendSignal('terminate', verified.pid);
	if (!sent) return 'signal-failed';

	const current = await identifyProcess(verified.pid);
	if (!current) return 'terminated';
	return isSameProcess(verified, current) ? 'still-running' : 'identity-changed';
}

export async function forceTerminateProcess(value: unknown): Promise<TerminationResult> {
	const verified = await verifyTarget(value);
	if (typeof verified === 'string') return verified;

	const sent = await sendSignal('force-terminate', verified.pid);
	return sent ? 'force-terminated' : 'signal-failed';
}
