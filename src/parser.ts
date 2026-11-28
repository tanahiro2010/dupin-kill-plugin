import type { ParsedCommand } from './types.ts';

function parsePort(text: string): number | null {
	if (!/^\d+$/u.test(text)) return null;
	const port = Number(text);
	return Number.isSafeInteger(port) && port >= 1 && port <= 65535 ? port : null;
}

/** Turns text after the `kill` keyword into one supported search operation. */
export function parseCommand(input: string): ParsedCommand {
	const query = input.trim();
	if (!query) return { type: 'list' };

	const [first, ...rest] = query.split(/\s+/u);
	const mode = first.toLowerCase();

	if (mode === 'cpu' || mode === 'memory') {
		if (rest.length > 0) {
			return {
				type: 'invalid',
				title: 'Invalid search',
				message: `Use “${mode}” without extra arguments.`,
			};
		}
		return { type: mode };
	}

	if (mode === 'port') {
		const port = rest.length === 1 ? parsePort(rest[0]) : null;
		return port === null
			? { type: 'invalid', title: 'Invalid port', message: 'Use a port number from 1 to 65535.' }
			: { type: 'port', port };
	}

	if (/^\d+$/u.test(query)) {
		const pid = Number(query);
		return Number.isSafeInteger(pid) && pid > 0
			? { type: 'pid', pid }
			: { type: 'invalid', title: 'Invalid PID', message: 'PID must be a positive integer.' };
	}

	return { type: 'name', query };
}
