import type { Action, CatalogueItem } from 'dupin';
import { canTerminate, toProcessTarget } from './process/resolver.ts';
import type { PortListener, ProcessInfo } from './types.ts';

export function formatMemory(rssKiB: number): string {
	if (rssKiB >= 1024 * 1024) return `${(rssKiB / (1024 * 1024)).toFixed(1)} GiB`;
	if (rssKiB >= 1024) return `${(rssKiB / 1024).toFixed(1)} MiB`;
	return `${Math.round(rssKiB)} KiB`;
}

function processActions(process: ProcessInfo, currentUid: number | null): Action[] {
	const actions: Action[] = [{ title: 'Copy PID', copy: String(process.pid) }];
	if (process.executablePath.startsWith('/')) {
		actions.push({ title: 'Copy Executable Path', copy: process.executablePath });
	}
	if (canTerminate(process, currentUid)) {
		actions.push({
			title: 'Kill Process',
			run: 'terminate',
			data: toProcessTarget(process),
			confirm: `Send SIGTERM to ${process.name} (${process.pid})?`,
		});
	}
	return actions;
}

export function formatProcessRow(
	process: ProcessInfo,
	currentUid: number | null,
	readAt = Date.now(),
): CatalogueItem {
	return {
		id: String(process.pid),
		title: process.name,
		subtitle: `PID ${process.pid} · ${process.user}`,
		keywords: [process.user],
		...(process.executablePath.startsWith('/') ? { file: process.executablePath } : {}),
		accessories: [
			{ text: `${process.cpuPercent.toFixed(1)}%` },
			{ text: formatMemory(process.rssKiB) },
			{ freshness: readAt },
		],
		detail: {
			metadata: [
				{ label: 'PID', text: String(process.pid) },
				{ label: 'User', text: process.user },
				{ label: 'Executable', text: process.executablePath.slice(0, 512) },
			],
		},
		actions: processActions(process, currentUid),
	};
}

/** Search answers may use row fields, but not the catalogue-only words or file mapping. */
export function formatProcessSearchRow(
	process: ProcessInfo,
	currentUid: number | null,
): CatalogueItem {
	const row = formatProcessRow(process, currentUid);
	const { keywords: _keywords, file: _file, ...searchRow } = row;
	return searchRow;
}

export function formatPortRow(
	listener: PortListener,
	process: ProcessInfo,
	currentUid: number | null,
): CatalogueItem {
	const actions: Action[] = [
		...(listener.protocol === 'TCP'
			? [{ title: 'Open in Browser', open: `http://localhost:${listener.port}` } as Action]
			: []),
		{ title: 'Copy PID', copy: String(process.pid) },
		{ title: 'Copy Port', copy: String(listener.port) },
		...(process.executablePath.startsWith('/')
			? [{ title: 'Copy Executable Path', copy: process.executablePath } as Action]
			: []),
	];

	if (canTerminate(process, currentUid)) {
		actions.push({
			title: 'Kill Process',
			run: 'terminate',
			data: toProcessTarget(process),
			confirm: `Send SIGTERM to ${process.name} (${process.pid}) using ${listener.protocol} port ${listener.port}?`,
		});
	}

	return {
		id: `port-${process.pid}`,
		title: `${process.name} — ${listener.protocol} :${listener.port}`,
		subtitle: `PID ${process.pid} · ${listener.addresses.join(', ')}`,
		accessories: [
			{ text: `${process.cpuPercent.toFixed(1)}%` },
			{ text: formatMemory(process.rssKiB) },
		],
		actions,
	};
}

export function formatMessage(title: string, subtitle: string): CatalogueItem {
	const id = title.toLowerCase().replace(/[^a-z0-9]+/gu, '-');
	return { id: `message-${id}`, title, subtitle };
}
