import type { ItemsResult } from 'dupin';
import { formatProcessRow } from '../formatter.ts';
import { topCpuProcesses } from './resolver.ts';
import type { ProcessInfo } from '../types.ts';

/** A single non-paginated CPU-ranked page; Dupin runs each page call in a fresh JS runtime. */
export function makeProcessCatalogue(
	processes: readonly ProcessInfo[],
	currentUid: number | null,
	limit: number,
	ttl: number,
): ItemsResult {
	return {
		items: topCpuProcesses(processes, limit).map((process) => formatProcessRow(process, currentUid)),
		ttl,
		more: false,
	};
}
