import type { PortListener, ProcessInfo } from '../types.ts';

const PROCESS_LINE = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+([\d.,]+)\s+(\d+)\s+(\S+)\s+(.+)$/u;

export function parseElapsedTime(text: string): number {
	const [daysText, clock] = text.includes('-') ? text.split('-', 2) : ['0', text];
	const parts = clock.split(':').map(Number);
	while (parts.length < 3) parts.unshift(0);
	if (parts.length !== 3 || parts.some((part) => !Number.isFinite(part))) return 0;

	const [hours, minutes, seconds] = parts;
	return ((Number(daysText) * 24 + hours) * 60 * 60 + minutes * 60 + seconds) * 1000;
}

function basename(path: string): string {
	const trimmed = path.trim().replace(/\/+$/u, '');
	return trimmed.slice(trimmed.lastIndexOf('/') + 1) || trimmed;
}

export function parseProcessList(stdout: string, observedAt = Date.now()): ProcessInfo[] {
	const processes: ProcessInfo[] = [];

	for (const line of stdout.split('\n')) {
		const match = PROCESS_LINE.exec(line);
		if (!match) continue;

		const executablePath = match[8].trim();
		const cpuPercent = Number(match[5].replace(',', '.'));
		const rssKiB = Number(match[6]);
		const pid = Number(match[1]);
		if (!Number.isSafeInteger(pid) || !Number.isFinite(cpuPercent) || !Number.isFinite(rssKiB)) continue;

		const elapsedMs = parseElapsedTime(match[7]);
		processes.push({
			pid,
			parentPid: Number(match[2]),
			uid: Number(match[3]),
			user: match[4],
			cpuPercent,
			rssKiB,
			name: basename(executablePath),
			executablePath,
			startedAt: observedAt - elapsedMs,
		});
	}

	return processes;
}

function parseSocketAddress(value: string): { address: string; port: number } | null {
	if (value.includes('->')) return null;
	const colon = value.lastIndexOf(':');
	if (colon < 0) return null;

	const port = Number(value.slice(colon + 1));
	if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
	return { address: value.slice(0, colon), port };
}

/** Parses lsof's field output and keeps one protocol row per PID, preferring TCP. */
export function parsePortListeners(stdout: string, requestedPort: number): PortListener[] {
	const listenersByPid = new Map<number, PortListener>();
	let pid = 0;
	let command = '';
	let protocol = '';

	for (const line of stdout.split('\n')) {
		const field = line[0];
		const value = line.slice(1);
		if (field === 'p') pid = Number(value);
		else if (field === 'c') command = value;
		else if (field === 'P') protocol = value;
		else if (field === 'n') {
			if (protocol !== 'TCP' && protocol !== 'UDP') continue;
			const socket = parseSocketAddress(value);
			if (!socket || socket.port !== requestedPort || pid <= 1) continue;

			const existing = listenersByPid.get(pid);
			if (existing?.protocol === 'TCP' && protocol === 'UDP') continue;
			const listener: PortListener = existing?.protocol === protocol
				? existing
				: { protocol, port: requestedPort, pid, command, addresses: [] };
			if (!listener.addresses.includes(socket.address)) listener.addresses.push(socket.address);
			listenersByPid.set(pid, listener);
		}
	}

	return [...listenersByPid.values()].sort((a, b) => a.pid - b.pid);
}
