import { exec, items as catalogue } from 'dupin';
import type {
	Action,
	Actions,
	CatalogueItem,
	ItemsContext,
	ItemsResult,
	SearchContext,
	Views,
} from 'dupin';
import {
	isProtectedProcess,
	memory,
	ownUid,
	parseElapsed,
	parseListeners,
	parsePort,
	parseProcesses,
	startedAt,
	sortByCpu,
	sortByMemory,
	stoppable,
} from './process.ts';
import type { ProcessInfo, ProcessTarget } from './process.ts';

const TTL_SECONDS = 1;
const PAGE_SIZE = 400;

function asTarget(process: ProcessInfo): ProcessTarget {
	return {
		pid: process.pid,
		uid: process.uid,
		name: process.name,
		path: process.path,
		startedAt: startedAt(process.elapsedMs),
	};
}

function row(process: ProcessInfo, uid: number | null, now: number): CatalogueItem {
	const actions: Action[] = [
		{ title: 'Copy PID', copy: String(process.pid) },
	];
	if (process.path.startsWith('/')) actions.push({ title: 'Copy Executable Path', copy: process.path });
	if (stoppable(process, uid)) {
		actions.push({
			title: 'Terminate Process',
			run: 'terminate',
			data: asTarget(process),
			confirm: `Terminate ${process.name} (${process.pid})?`,
		});
	}
	return {
		id: String(process.pid),
		title: process.name,
		subtitle: `PID ${process.pid} · ${process.user}`,
		keywords: [process.user],
		...(process.path.startsWith('/') ? { file: process.path } : {}),
		accessories: [
			{ text: `${process.cpu.toFixed(1)}%` },
			{ text: memory(process.rss) },
			{ freshness: now },
		],
		detail: {
			metadata: [
				{ label: 'PID', text: String(process.pid) },
				{ label: 'User', text: process.user },
				{ label: 'Executable', text: process.path.slice(0, 512) },
			],
		},
		actions,
	};
}

async function processSnapshot(): Promise<ProcessInfo[]> {
	const result = await exec.run('processes');
	if (result.code !== 0 || result.timedOut) {
		throw new Error(result.timedOut ? 'Process listing timed out' : `ps failed (${result.code ?? 'signal'})`);
	}
	return parseProcesses(result.stdout ?? '');
}

function noResult(title: string, subtitle: string): CatalogueItem {
	return { id: `message-${title.toLowerCase().replace(/[^a-z0-9]+/gu, '-')}`, title, subtitle };
}

function processRows(processes: readonly ProcessInfo[], uid: number | null, limit: number): CatalogueItem[] {
	const now = Date.now();
	return processes.slice(0, limit).map((process) => row(process, uid, now));
}

/** The default catalogue is refreshed while visible and is ordered by current CPU use. */
export async function items(ctx: ItemsContext): Promise<ItemsResult> {
	const processes = sortByCpu(await processSnapshot());
	const start = ctx.reason === 'more' ? Number(ctx.cursor ?? 0) : 0;
	const end = Math.min(start + PAGE_SIZE, processes.length);
	const uid = ownUid(processes);
	const rows = processRows(processes.slice(start, end), uid, PAGE_SIZE);
	const answer = {
		ttl: TTL_SECONDS,
		cursor: String(end),
		more: end < processes.length,
	};
	return ctx.reason === 'more'
		? { type: 'update', append: rows, ...answer }
		: { items: rows, ...answer };
}

/** Special modes are computed from a fresh snapshot; ordinary name matching uses Dupin's catalogue. */
export async function search(query: string, ctx: SearchContext): Promise<CatalogueItem[]> {
	const input = query.trim();
	if (!input) return [];
	const parts = input.split(/\s+/u);
	const mode = parts[0].toLowerCase();

	if (mode === 'cpu' || mode === 'memory') {
		if (parts.length !== 1) return [noResult('Invalid search', `Use “${mode}” without extra arguments.`)];
		const processes = await processSnapshot();
		const ordered = mode === 'cpu' ? sortByCpu(processes) : sortByMemory(processes);
		return processRows(ordered, ownUid(processes), ctx.limit);
	}

	if (mode === 'port') {
		if (parts.length !== 2) return [noResult('Invalid port', 'Use a port number from 1 to 65535.')];
		const port = parsePort(parts[1]);
		if (port === null) return [noResult('Invalid port', 'Use a port number from 1 to 65535.')];
		const sockets = await exec.run('sockets', { port });
		if (sockets.code !== 0 && sockets.code !== 1) {
			throw new Error(sockets.timedOut ? 'Port search timed out' : `lsof failed (${sockets.code ?? 'signal'})`);
		}
		const listeners = parseListeners(sockets.stdout ?? '', port);
		if (listeners.length === 0) return [noResult('Port is not in use', `No TCP or UDP process was found on port ${port}.`)];
		const processes = await processSnapshot();
		const byPid = new Map(processes.map((process) => [process.pid, process]));
		const uid = ownUid(processes);
		const now = Date.now();
		return listeners
			.map((listener): CatalogueItem | null => {
				const process = byPid.get(listener.pid);
				if (!process) return null;
				const target = asTarget(process);
				const actions: Action[] = [
					...(listener.protocol === 'TCP' ? [{ title: 'Open in Browser', open: `http://localhost:${port}` } as Action] : []),
					{ title: 'Copy PID', copy: String(process.pid) },
					{ title: 'Copy Port', copy: String(port) },
					...(process.path.startsWith('/') ? [{ title: 'Copy Executable Path', copy: process.path } as Action] : []),
				];
				if (stoppable(process, uid)) {
					actions.push({
						title: 'Terminate Process',
						run: 'terminate',
						data: target,
						confirm: `Terminate ${process.name} (${process.pid}) using ${listener.protocol} port ${port}?`,
					});
				}
				return {
					id: `port-${listener.pid}`,
					title: `${process.name} — ${listener.protocol} :${port}`,
					subtitle: `PID ${process.pid} · ${listener.addresses.join(', ')}`,
					accessories: [
						{ text: `${process.cpu.toFixed(1)}%` },
						{ text: memory(process.rss) },
					],
					actions,
				} satisfies CatalogueItem;
			})
			.filter((item): item is CatalogueItem => item !== null)
			.slice(0, ctx.limit);
	}

	// Numeric queries are exact PID lookups; PID is intentionally absent from catalogue keywords.
	if (/^\d+$/u.test(input)) {
		const pid = Number(input);
		if (!Number.isSafeInteger(pid) || pid <= 0) return [noResult('Invalid PID', 'PID must be a positive integer.')];
		const processes = await processSnapshot();
		const found = processes.find((process) => process.pid === pid);
		if (!found) return [noResult('Process not found', `No process has PID ${pid}.`)];
		return processRows([found], ownUid(processes), ctx.limit);
	}

	return [];
}

interface IdentifiedProcess {
	uid: number;
	path: string;
	startedAt: number;
}

async function identify(pid: number): Promise<IdentifiedProcess | null> {
	const result = await exec.run('identify', { pid });
	if (result.code !== 0 || result.timedOut) return null;
	const match = /^\s*(\d+)\s+(\S+)\s+(.+?)\s*$/u.exec(result.stdout ?? '');
	if (!match) return null;
	return { uid: Number(match[1]), startedAt: Date.now() - parseElapsed(match[2]), path: match[3] };
}

function sameProcess(target: ProcessTarget, current: IdentifiedProcess): boolean {
	// `etime` has one-second precision, so allow the rounding error from both snapshots.
	return (
		current.uid === target.uid &&
		current.path === target.path &&
		Math.abs(current.startedAt - target.startedAt) <= 2100
	);
}

async function currentUid(): Promise<number | null> {
	const result = await exec.run('current-user');
	const uid = Number((result.stdout ?? '').trim());
	return result.code === 0 && Number.isSafeInteger(uid) ? uid : null;
}

async function verifyTarget(target: ProcessTarget): Promise<string | null> {
	if (
		!target ||
		!Number.isSafeInteger(target.pid) ||
		!Number.isSafeInteger(target.uid) ||
		target.uid < 0 ||
		!Number.isFinite(target.startedAt) ||
		typeof target.name !== 'string' ||
		typeof target.path !== 'string'
	) return 'Invalid process target';
	if (!Number.isSafeInteger(target.pid) || target.pid <= 1) return 'Protected process';
	if (isProtectedProcess({ pid: target.pid, name: target.name, path: target.path })) return 'Protected process';
	const uid = await currentUid();
	if (uid === null || target.uid !== uid) return 'This process is not owned by the current user';
	const current = await identify(target.pid);
	if (!current) return 'Process has already exited';
	if (!sameProcess(target, current)) return 'Process identity changed';
	return null;
}

export const views: Views = {
	force(ctx) {
		const target = ctx.state as unknown as ProcessTarget;
		return {
			type: 'detail',
			title: `${target.name} is still running`,
			markdown: `PID ${target.pid} is still running after SIGTERM. You can force terminate it if you choose.`,
			actions: [
				{
					title: 'Force Terminate Process',
					run: 'forceTerminate',
					data: target,
					confirm: `Force terminate ${target.name} (${target.pid}) with SIGKILL?`,
				},
			],
		};
	},
};

export const actions: Actions = {
	async terminate(data) {
		const target = data as unknown as ProcessTarget;
		const refusal = await verifyTarget(target);
		if (refusal) return { type: 'toast', text: refusal };
		const result = await exec.run('terminate', { pid: target.pid });
		catalogue.invalidate();
		if (result.code !== 0) return { type: 'toast', text: `Could not terminate ${target.name} (${target.pid}).` };
		const stillSame = await identify(target.pid);
		if (stillSame && sameProcess(target, stillSame)) {
			return {
				type: 'push',
				view: 'force',
				title: `${target.name} is still running`,
				state: target,
				toast: `SIGTERM was sent to ${target.name}.`,
			};
		}
		if (stillSame) return { type: 'toast', text: 'Process identity changed; no further signal was sent.' };
		return { type: 'toast', text: `Terminated ${target.name} (${target.pid}).` };
	},
	async forceTerminate(data) {
		const target = data as unknown as ProcessTarget;
		const refusal = await verifyTarget(target);
		if (refusal) return { type: 'toast', text: refusal };
		const result = await exec.run('force-terminate', { pid: target.pid });
		catalogue.invalidate();
		return result.code === 0
			? { type: 'toast', text: `Force terminated ${target.name} (${target.pid}).` }
			: { type: 'toast', text: `Could not force terminate ${target.name} (${target.pid}).` };
	},
};
