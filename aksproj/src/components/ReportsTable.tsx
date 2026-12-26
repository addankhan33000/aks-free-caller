import {useMemo, useState} from 'react';
import {Download, Search, Trash2} from 'lucide-react';
import type {CallLog, CallLogStatus} from '../types';
import {exportLogsToCsv} from '../utils/phone';

interface ReportsTableProps {
  logs: CallLog[];
  onClearLogs: () => void;
}

type StatusFilter = 'all' | CallLogStatus;

const FILTER_OPTIONS: Array<{value: StatusFilter; label: string}> = [
  {value: 'all', label: 'All'},
  {value: 'completed', label: 'Completed'},
  {value: 'failed', label: 'Failed'},
  {value: 'stopped', label: 'Stopped'},
];

export function ReportsTable({logs, onClearLogs}: ReportsTableProps) {
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [query, setQuery] = useState('');

  const filteredLogs = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    return logs.filter((log) => {
      if (filter !== 'all' && log.status !== filter) return false;
      if (!trimmed) return true;
      return (
        log.number.toLowerCase().includes(trimmed) ||
        log.ivr.toLowerCase().includes(trimmed) ||
        log.simSlot.toLowerCase().includes(trimmed) ||
        (log.operatorName ?? '').toLowerCase().includes(trimmed)
      );
    });
  }, [logs, filter, query]);

  const statusTextClass: Record<CallLogStatus, string> = {
    completed: 'text-emerald-700',
    initiated: 'text-sky-700',
    failed: 'text-red-700',
    rejected: 'text-red-700',
    stopped: 'text-amber-700',
  };

  const statusLabel: Record<CallLogStatus, string> = {
    completed: 'Completed',
    initiated: 'Dispatched',
    failed: 'Failed',
    rejected: 'Rejected',
    stopped: 'Stopped',
  };

  return (
    <section
      id="reports"
      aria-labelledby="reports-heading"
      className="bg-white border border-slate-200 rounded-xl overflow-hidden"
    >
      <div className="p-5 sm:p-6 border-b border-slate-100 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h2
            id="reports-heading"
            className="text-base font-semibold text-slate-900"
          >
            Call Reports
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            Showing {filteredLogs.length} of {logs.length} call
            {logs.length === 1 ? '' : 's'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Search input */}
          <div className="relative">
            <Search
              className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search number, SIM, or IVR..."
              aria-label="Search call reports"
              className="h-9 pl-8 pr-3 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/25 focus-visible:border-emerald-600 w-48 sm:w-56"
            />
          </div>

          {/* Segmented status filter */}
          <div
            role="tablist"
            aria-label="Filter calls by status"
            className="flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-lg"
          >
            {FILTER_OPTIONS.map((opt) => {
              const active = filter === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setFilter(opt.value)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 ${
                    active
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {/* Export CSV */}
          <button
            type="button"
            onClick={() => exportLogsToCsv(filteredLogs)}
            disabled={filteredLogs.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 h-9 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200/80 rounded-lg transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Export CSV
          </button>

          {/* Clear Logs */}
          <button
            type="button"
            onClick={onClearLogs}
            disabled={logs.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 h-9 text-xs font-medium text-slate-600 hover:text-red-700 hover:bg-red-50 rounded-lg transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            Clear Logs
          </button>
        </div>
      </div>

      {logs.length === 0 ? (
        <div className="px-6 py-12 text-center">
          <p className="text-sm font-medium text-slate-700">
            No call logs recorded yet
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Add phone numbers above and click Start to begin dialing and
            recording call outcomes.
          </p>
        </div>
      ) : filteredLogs.length === 0 ? (
        <div className="px-6 py-10 text-center">
          <p className="text-sm text-slate-600">
            No call logs match your current search or filter.
          </p>
          <button
            type="button"
            onClick={() => {
              setFilter('all');
              setQuery('');
            }}
            className="mt-2 text-xs font-medium text-emerald-700 hover:underline cursor-pointer"
          >
            Reset filters
          </button>
        </div>
      ) : (
        <div className="overflow-x-auto max-h-[380px] overflow-y-auto">
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 bg-slate-50 border-b border-slate-200">
              <tr className="text-xs font-medium text-slate-500">
                <th className="py-2.5 pl-6 pr-4 whitespace-nowrap">Number</th>
                <th className="py-2.5 px-4 whitespace-nowrap">IVR Flow</th>
                <th className="py-2.5 px-4 whitespace-nowrap">SIM</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Operator</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Mode</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">
                  Duration
                </th>
                <th className="py-2.5 pl-4 pr-6 text-right whitespace-nowrap">
                  Time
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filteredLogs.map((log) => (
                <tr
                  key={log.id}
                  className="hover:bg-slate-50/80 transition-colors h-10"
                >
                  <td className="py-2 pl-6 pr-4 font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap">
                    {log.number}
                  </td>
                  <td className="py-2 px-4 text-slate-600 max-w-[260px] truncate">
                    {log.ivr}
                  </td>
                  <td className="py-2 px-4 font-mono text-xs text-slate-700 whitespace-nowrap">
                    {log.simSlot}
                  </td>
                  <td className="py-2 px-4 text-xs text-slate-600 whitespace-nowrap">
                    {log.operatorName ?? '—'}
                  </td>
                  <td className="py-2 px-4 text-xs text-slate-500 capitalize whitespace-nowrap">
                    {log.mode}
                  </td>
                  <td
                    className={`py-2 px-4 text-xs font-medium whitespace-nowrap ${statusTextClass[log.status]}`}
                  >
                    {statusLabel[log.status]}
                  </td>
                  <td className="py-2 px-4 font-mono tabular-nums text-xs text-slate-600 text-right whitespace-nowrap">
                    {log.durationSec.toFixed(1)}s
                  </td>
                  <td className="py-2 pl-4 pr-6 font-mono tabular-nums text-xs text-slate-500 text-right whitespace-nowrap">
                    {log.timestamp}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
