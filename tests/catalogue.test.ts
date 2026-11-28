import { findProcessesByName, topCpuProcesses } from '../src/process/resolver.ts';
import { makeProcessCatalogue } from '../src/process/catalogue.ts';
import { formatProcessSearchRow } from '../src/formatter.ts';
import type { ProcessInfo } from '../src/types.ts';

function assert(condition: unknown, message: string): asserts condition {
	if (!condition) throw new Error(message);
}

const processes: ProcessInfo[] = Array.from({ length: 600 }, (_, index) => ({
	pid: 1000 + index,
	parentPid: 1,
	uid: 501,
	user: 'alex',
	cpuPercent: 600 - index,
	rssKiB: 100,
	name: [550, 560, 580].includes(index) ? `SpecialWorker${index}` : `worker${index}`,
	executablePath: `/usr/bin/worker${index}`,
	startedAt: 0,
}));

const catalogue = topCpuProcesses(processes, 500);
assert(catalogue.length === 500, 'the catalogue should stop at 500 rows');
assert(catalogue[0].pid === 1000 && catalogue[499].pid === 1499, 'the catalogue should keep the CPU leaders');
assert(new Set(catalogue.map((process) => process.pid)).size === 500, 'the catalogue should have unique PIDs');
const answer = makeProcessCatalogue(processes, 501, 500, 10);
assert('items' in answer && answer.items.length === 500, 'the catalogue answer should contain 500 rows');
assert('more' in answer && answer.more === false, 'the catalogue should never request a second page');
assert('ttl' in answer && answer.ttl === 10, 'the catalogue should request a 10-second refresh interval');

const matches = findProcessesByName(processes, 'SPECIAL', 2);
assert(matches.length === 2, 'name search should respect its limit');
assert(matches[0].pid === 1550 && matches[1].pid === 1560, 'name search should find CPU-ranked matches outside the catalogue');
assert(findProcessesByName(processes, 'no-such-process', 10).length === 0, 'an unmatched name should return no processes');
assert(findProcessesByName(processes, 'SPECIAL', 2, new Set([1550])).map((process) => process.pid).join(',') === '1560,1580', 'name search should skip rows already in the catalogue');

const searchRow = formatProcessSearchRow(processes[0], 501);
assert(!('keywords' in searchRow) && !('file' in searchRow), 'search rows must omit catalogue-only fields');
assert(searchRow.actions?.some((action) => action.title === 'Kill Process'), 'terminable process rows should expose a Kill Process action');
