import type {CallLog} from '../types';

export interface ParsedQueue {
  unique: string[];
  totalEntries: number;
  duplicateCount: number;
  invalidNumbers: string[];
}

const PHONE_PATTERN = /^\+?[0-9][0-9\s\-().]{6,18}$/;

export function parsePhoneQueue(rawText: string): ParsedQueue {
  const tokens = rawText
    .split(/[\n,;]+/)
    .map((entry) => entry.trim())
    .filter(Boolean);

  const seen = new Set<string>();
  const unique: string[] = [];
  const invalidNumbers: string[] = [];
  let duplicateCount = 0;

  for (const token of tokens) {
    if (seen.has(token)) {
      duplicateCount += 1;
      continue;
    }
    seen.add(token);
    unique.push(token);
    if (!PHONE_PATTERN.test(token)) {
      invalidNumbers.push(token);
    }
  }

  return {
    unique,
    totalEntries: tokens.length,
    duplicateCount,
    invalidNumbers,
  };
}

export function isValidGatewayUrl(url: string): boolean {
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function normalizeGatewayBase(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

export function formatDuration(seconds: number): string {
  const clamped = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function exportLogsToCsv(logs: CallLog[]): void {
  const headers = [
    'Timestamp',
    'Number',
    'IVR Flow',
    'SIM Slot',
    'Operator',
    'PhoneAccountHandle',
    'Status',
    'Mode',
    'Duration (s)',
  ];

  const escapeCsv = (value: string | number) => {
    const str = String(value);
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const rows = logs.map((log) =>
    [
      log.timestamp,
      log.number,
      log.ivr,
      log.simSlot,
      log.operatorName ?? '',
      log.phoneAccountHandleId ?? '',
      log.status,
      log.mode,
      log.durationSec.toFixed(1),
    ]
      .map(escapeCsv)
      .join(',')
  );

  const csvContent = [headers.join(','), ...rows].join('\n');
  const blob = new Blob([csvContent], {type: 'text/csv;charset=utf-8;'});
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `aks-call-reports-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
