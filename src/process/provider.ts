import { exec } from 'dupin';
import { parseElapsedTime, parsePortListeners, parseProcessList } from './parser.ts';
import type { IdentifiedProcess, PortListener, ProcessInfo } from '../types.ts';

export async function getProcessList(): Promise<ProcessInfo[]> {
	const result = await exec.run('processes');
	if (result.timedOut || result.code !== 0) {
		throw new Error(result.timedOut ? 'Process listing timed out' : `ps failed (${result.code ?? 'signal'})`);
	}
	return parseProcessList(result.stdout ?? '');
}

export async function getPortListeners(port: number): Promise<PortListener[]> {
	const result = await exec.run('sockets', { port: String(port) });
	if (result.timedOut || (result.code !== 0 && result.code !== 1)) {
		throw new Error(result.timedOut ? 'Port search timed out' : `lsof failed (${result.code ?? 'signal'})`);
	}
	return parsePortListeners(result.stdout ?? '', port);
}

export async function readCurrentUserId(): Promise<number | null> {
	const result = await exec.run('current-user');
	const uid = Number((result.stdout ?? '').trim());
	return result.code === 0 && Number.isSafeInteger(uid) ? uid : null;
}

export async function identifyProcess(pid: number): Promise<IdentifiedProcess | null> {
	const result = await exec.run('identify', { pid: String(pid) });
	if (result.timedOut || result.code !== 0) return null;

	const match = /^\s*(\d+)\s+(\S+)\s+(.+?)\s*$/u.exec(result.stdout ?? '');
	if (!match) return null;
	return {
		uid: Number(match[1]),
		startedAt: Date.now() - parseElapsedTime(match[2]),
		executablePath: match[3],
	};
}

export async function sendSignal(signal: 'terminate' | 'force-terminate', pid: number): Promise<boolean> {
	const result = await exec.run(signal, { pid: String(pid) });
	return result.code === 0 && !result.timedOut;
}
