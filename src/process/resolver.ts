import type { PortListener, ProcessInfo, ProcessTarget } from '../types.ts';

export function sortByCpu(processes: readonly ProcessInfo[]): ProcessInfo[] {
	return [...processes].sort((a, b) => b.cpuPercent - a.cpuPercent || a.pid - b.pid);
}

export function topCpuProcesses(processes: readonly ProcessInfo[], limit: number): ProcessInfo[] {
	return sortByCpu(processes).slice(0, Math.max(0, limit));
}

/** Matches process basenames without case sensitivity and ranks matches by CPU usage. */
export function findProcessesByName(
	processes: readonly ProcessInfo[],
	query: string,
	limit: number,
	excludedPids: ReadonlySet<number> = new Set(),
): ProcessInfo[] {
	const needle = query.trim().toLowerCase();
	if (!needle || limit <= 0) return [];

	return topCpuProcesses(
		processes.filter((process) =>
			!excludedPids.has(process.pid) && process.name.toLowerCase().includes(needle)),
		limit,
	);
}

export function sortByMemory(processes: readonly ProcessInfo[]): ProcessInfo[] {
	return [...processes].sort((a, b) => b.rssKiB - a.rssKiB || a.pid - b.pid);
}

function isDupinProcess(process: ProcessInfo): boolean {
	return process.name.toLowerCase() === 'dupin' || process.executablePath.includes('/Dupin.app/');
}

export function isProtectedProcess(target: Pick<ProcessTarget, 'pid' | 'name' | 'executablePath'>): boolean {
	const name = target.name.toLowerCase();
	return target.pid <= 1 || name === 'launchd' || name === 'dupin' || target.executablePath.includes('/Dupin.app/');
}

export function currentUserIdFromProcesses(processes: readonly ProcessInfo[]): number | null {
	const dupinPids = new Set(processes.filter(isDupinProcess).map((process) => process.pid));
	const extensionPs = processes.find((process) => process.executablePath === '/bin/ps' && dupinPids.has(process.parentPid));
	return extensionPs?.uid ?? processes.find(isDupinProcess)?.uid ?? null;
}

export function canTerminate(process: ProcessInfo, currentUid: number | null): boolean {
	if (currentUid === null || process.uid !== currentUid) return false;
	return !isProtectedProcess({
		pid: process.pid,
		name: process.name,
		executablePath: process.executablePath,
	});
}

export function toProcessTarget(process: ProcessInfo): ProcessTarget {
	return {
		pid: process.pid,
		uid: process.uid,
		name: process.name,
		executablePath: process.executablePath,
		startedAt: process.startedAt,
	};
}

export function findProcessByPid(processes: readonly ProcessInfo[], pid: number): ProcessInfo | undefined {
	return processes.find((process) => process.pid === pid);
}

export function joinListenersToProcesses(
	listeners: readonly PortListener[],
	processes: readonly ProcessInfo[],
): Array<{ listener: PortListener; process: ProcessInfo }> {
	const processByPid = new Map(processes.map((process) => [process.pid, process]));
	return listeners.flatMap((listener) => {
		const process = processByPid.get(listener.pid);
		return process ? [{ listener, process }] : [];
	});
}

/** `etime` is rounded to seconds, so allow for rounding in both observations. */
export function isSameProcess(target: ProcessTarget, current: {
	uid: number;
	executablePath: string;
	startedAt: number;
}): boolean {
	return (
		current.uid === target.uid &&
		current.executablePath === target.executablePath &&
		Math.abs(current.startedAt - target.startedAt) <= 2100
	);
}
