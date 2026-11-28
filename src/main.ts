import { exec, items as catalogue } from 'dupin';
import type { Actions, CatalogueItem, ItemsResult, SearchContext, Views } from 'dupin';
import { parseCommand } from './parser.ts';
import { formatMessage, formatPortRow, formatProcessSearchRow } from './formatter.ts';
import { forceTerminateProcess, terminateProcess } from './process/controller.ts';
import { makeProcessCatalogue } from './process/catalogue.ts';
import { getPortListeners, getProcessList } from './process/provider.ts';
import {
	currentUserIdFromProcesses,
	findProcessByPid,
	findProcessesByName,
	joinListenersToProcesses,
	topCpuProcesses,
	sortByCpu,
	sortByMemory,
} from './process/resolver.ts';
import type { ProcessTarget } from './types.ts';

const CATALOGUE_TTL_SECONDS = 10;
const CATALOGUE_LIMIT = 500;

/** The default list is CPU-ranked and refreshed every 10 seconds while the keyword remains open. */
export async function items(): Promise<ItemsResult> {
	const processes = await getProcessList();
	return makeProcessCatalogue(
		processes,
		currentUserIdFromProcesses(processes),
		CATALOGUE_LIMIT,
		CATALOGUE_TTL_SECONDS,
	);
}

async function searchByPid(pid: number, limit: number): Promise<CatalogueItem[]> {
	const processes = await getProcessList();
	const process = findProcessByPid(processes, pid);
	if (!process) return [formatMessage('Process not found', `No process has PID ${pid}.`)];
	return limit > 0 ? [formatProcessSearchRow(process, currentUserIdFromProcesses(processes))] : [];
}

async function searchByPort(port: number, limit: number): Promise<CatalogueItem[]> {
	const listeners = await getPortListeners(port);
	if (listeners.length === 0) {
		return [formatMessage('Port is not in use', `No TCP or UDP process was found on port ${port}.`)];
	}

	const processes = await getProcessList();
	const currentUid = currentUserIdFromProcesses(processes);
	return joinListenersToProcesses(listeners, processes)
		.slice(0, limit)
		.map(({ listener, process }) => formatPortRow(listener, process, currentUid));
}

async function searchByName(query: string, limit: number): Promise<CatalogueItem[]> {
	if (limit <= 0) return [];
	const processes = await getProcessList();
	const currentUid = currentUserIdFromProcesses(processes);
	const cataloguePids = new Set(topCpuProcesses(processes, CATALOGUE_LIMIT).map((process) => process.pid));
	return findProcessesByName(processes, query, limit, cataloguePids)
		.map((process) => formatProcessSearchRow(process, currentUid));
}

/** The catalogue lists the CPU leaders; this handles explicit modes and searches all process names. */
export async function search(query: string, context: SearchContext): Promise<CatalogueItem[]> {
	const command = parseCommand(query);
	switch (command.type) {
		case 'list':
			return [];
		case 'name':
			return searchByName(command.query, context.limit);
		case 'invalid':
			return [formatMessage(command.title, command.message)];
		case 'pid':
			return searchByPid(command.pid, context.limit);
		case 'port':
			return searchByPort(command.port, context.limit);
		case 'cpu': {
			const processes = sortByCpu(await getProcessList());
			const currentUid = currentUserIdFromProcesses(processes);
			return processes.slice(0, context.limit).map((process) => formatProcessSearchRow(process, currentUid));
		}
		case 'memory': {
			const processes = sortByMemory(await getProcessList());
			const currentUid = currentUserIdFromProcesses(processes);
			return processes.slice(0, context.limit).map((process) => formatProcessSearchRow(process, currentUid));
		}
	}
}

function terminationMessage(result: Awaited<ReturnType<typeof terminateProcess>>): string {
	switch (result) {
		case 'invalid-target': return 'Invalid process target';
		case 'protected-process': return 'Protected process';
		case 'not-owned': return 'This process is not owned by the current user';
		case 'already-exited': return 'Process has already exited';
		case 'identity-changed': return 'Process identity changed; no signal was sent to the new process';
		case 'signal-failed': return 'Could not send the signal';
		case 'terminated': return 'Process terminated';
		case 'still-running': return 'Process is still running';
		case 'force-terminated': return 'Process force terminated';
	}
}

export const views: Views = {
	force(context) {
		const target = context.state as unknown as ProcessTarget;
		return {
			type: 'detail',
			title: `${target.name} is still running`,
			markdown: `PID ${target.pid} is still running after SIGTERM. Choose the separately confirmed action below to send SIGKILL.`,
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
		const result = await terminateProcess(data);
		catalogue.invalidate();
		if (result === 'still-running') {
			const target = data as unknown as ProcessTarget;
			return {
				type: 'push',
				view: 'force',
				title: `${target.name} is still running`,
				state: target,
				toast: `SIGTERM was sent to ${target.name}.`,
			};
		}
		return { type: 'toast', text: terminationMessage(result) };
	},
	async forceTerminate(data) {
		const result = await forceTerminateProcess(data);
		catalogue.invalidate();
		return { type: 'toast', text: terminationMessage(result) };
	},
};
