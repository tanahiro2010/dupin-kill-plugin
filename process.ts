/** One process as macOS `ps` reports it. RSS is in KiB. */
export interface ProcessInfo {
	pid: number;
	ppid: number;
	uid: number;
	user: string;
	cpu: number;
	rss: number;
	elapsedMs: number;
	path: string;
	name: string;
}

export interface Listener {
	protocol: 'TCP' | 'UDP';
	port: number;
	pid: number;
	command: string;
	addresses: string[];
}

export interface ProcessTarget extends Record<string, string | number> {
	pid: number;
	uid: number;
	name: string;
	path: string;
	startedAt: number;
}

const PROCESS_LINE = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+([\d.,]+)\s+(\d+)\s+(\S+)\s+(.+)$/u;

export function parseElapsed(text: string): number {
	const [daysText, clock] = text.includes('-') ? text.split('-', 2) : ['0', text];
	const parts = clock.split(':').map(Number);
	while (parts.length < 3) parts.unshift(0);
	if (parts.length !== 3 || parts.some((part) => !Number.isFinite(part))) return 0;
	const [hours, minutes, seconds] = parts;
	return ((Number(daysText) * 24 + hours) * 60 * 60 + minutes * 60 + seconds) * 1000;
}

export function basename(path: string): string {
	const trimmed = path.trim().replace(/\/+$/u, '');
	return trimmed.slice(trimmed.lastIndexOf('/') + 1) || trimmed;
}

export function parseProcesses(stdout: string): ProcessInfo[] {
	const processes: ProcessInfo[] = [];
	for (const line of stdout.split('\n')) {
		const match = PROCESS_LINE.exec(line);
		if (!match) continue;
		const path = match[8].trim();
		const cpu = Number(match[5].replace(',', '.'));
		const rss = Number(match[6]);
		if (!Number.isSafeInteger(Number(match[1])) || !Number.isFinite(cpu) || !Number.isFinite(rss)) continue;
		processes.push({
			pid: Number(match[1]),
			ppid: Number(match[2]),
			uid: Number(match[3]),
			user: match[4],
			cpu,
			rss,
			elapsedMs: parseElapsed(match[7]),
			path,
			name: basename(path),
		});
	}
	return processes;
}

export function memory(rssKiB: number): string {
	if (rssKiB >= 1024 * 1024) return `${(rssKiB / (1024 * 1024)).toFixed(1)} GiB`;
	if (rssKiB >= 1024) return `${(rssKiB / 1024).toFixed(1)} MiB`;
	return `${Math.round(rssKiB)} KiB`;
}

export function isProtectedProcess(process: Pick<ProcessInfo, 'pid' | 'name' | 'path'>): boolean {
	const name = process.name.toLowerCase();
	return (
		process.pid <= 1 ||
		name === 'dupin' ||
		name === 'launchd' ||
		process.path.includes('/Dupin.app/')
	);
}

function isDupinProcess(process: Pick<ProcessInfo, 'name' | 'path'>): boolean {
	return process.name.toLowerCase() === 'dupin' || process.path.includes('/Dupin.app/');
}

/** Current-user UID is taken from Dupin's own process entry in the `ps` snapshot. */
export function ownUid(processes: readonly ProcessInfo[]): number | null {
	const dupinPids = new Set(processes.filter(isDupinProcess).map((p) => p.pid));
	const ps = processes.find((process) => process.path === '/bin/ps' && dupinPids.has(process.ppid));
	return ps?.uid ?? processes.find(isDupinProcess)?.uid ?? null;
}

export function stoppable(process: ProcessInfo, uid: number | null): boolean {
	return uid !== null && process.uid === uid && !isProtectedProcess(process);
}

export function sortByCpu(processes: readonly ProcessInfo[]): ProcessInfo[] {
	return [...processes].sort((a, b) => b.cpu - a.cpu || a.pid - b.pid);
}

export function sortByMemory(processes: readonly ProcessInfo[]): ProcessInfo[] {
	return [...processes].sort((a, b) => b.rss - a.rss || a.pid - b.pid);
}

export function startedAt(elapsedMs: number, observedAt = Date.now()): number {
	return observedAt - elapsedMs;
}

function endpoint(value: string): { address: string; port: number } | null {
	if (value.includes('->')) return null;
	const colon = value.lastIndexOf(':');
	if (colon < 0) return null;
	const port = Number(value.slice(colon + 1));
	if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
	return { address: value.slice(0, colon), port };
}

/** Parse machine-readable `lsof -F` records, preferring TCP when a PID owns both protocols. */
export function parseListeners(stdout: string, requestedPort: number): Listener[] {
	const byPid = new Map<number, Listener>();
	let pid = 0;
	let command = '';
	let protocol: string = '';
	for (const line of stdout.split('\n')) {
		const field = line[0];
		const value = line.slice(1);
		if (field === 'p') pid = Number(value);
		else if (field === 'c') command = value;
		else if (field === 'P') protocol = value;
		else if (field === 'n' && (protocol === 'TCP' || protocol === 'UDP')) {
			const found = endpoint(value);
			if (!found || found.port !== requestedPort || pid <= 1) continue;
			const current = byPid.get(pid);
			if (current && current.protocol === 'TCP' && protocol === 'UDP') continue;
			const listener = current?.protocol === protocol
				? current
				: { protocol, port: requestedPort, pid, command, addresses: [] } as Listener;
			if (!listener.addresses.includes(found.address)) listener.addresses.push(found.address);
			byPid.set(pid, listener);
		}
	}
	return [...byPid.values()].sort((a, b) => a.pid - b.pid);
}

export function parsePort(text: string): number | null {
	if (!/^\d+$/u.test(text)) return null;
	const port = Number(text);
	return Number.isSafeInteger(port) && port >= 1 && port <= 65535 ? port : null;
}
