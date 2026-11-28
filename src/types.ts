/** Process data returned by the macOS process table. RSS is measured in KiB. */
export interface ProcessInfo {
	pid: number;
	parentPid: number;
	uid: number;
	user: string;
	cpuPercent: number;
	rssKiB: number;
	name: string;
	executablePath: string;
	startedAt: number;
}

/** A process that owns a socket on the searched port. */
export interface PortListener {
	protocol: 'TCP' | 'UDP';
	port: number;
	pid: number;
	command: string;
	addresses: string[];
}

/** Stable identity data carried from a result to a confirmed action. */
export interface ProcessTarget extends Record<string, string | number> {
	pid: number;
	uid: number;
	name: string;
	executablePath: string;
	startedAt: number;
}

export interface IdentifiedProcess {
	uid: number;
	executablePath: string;
	startedAt: number;
}

export type ParsedCommand =
	| { type: 'list' }
	| { type: 'cpu' }
	| { type: 'memory' }
	| { type: 'port'; port: number }
	| { type: 'pid'; pid: number }
	| { type: 'name'; query: string }
	| { type: 'invalid'; title: string; message: string };
