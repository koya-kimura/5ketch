export type ConsoleLevel = 'log' | 'info' | 'warn' | 'error' | 'debug';
export type ConsoleMessageLevel = ConsoleLevel | 'clear';

const CONSOLE_LEVELS: ReadonlySet<string> = new Set<ConsoleMessageLevel>([
  'log',
  'info',
  'warn',
  'error',
  'debug',
  'clear',
]);

export interface ConsoleMessage {
  level: ConsoleMessageLevel;
  text: string;
}

/** Validates a `5ketch:console` bridge payload from the preview iframe. */
export function parseConsoleMessage(data: unknown): ConsoleMessage | null {
  if (!data || typeof data !== 'object') return null;
  const record = data as Record<string, unknown>;
  if (record.type !== '5ketch:console' || typeof record.text !== 'string') return null;
  const level =
    typeof record.level === 'string' && CONSOLE_LEVELS.has(record.level)
      ? (record.level as ConsoleMessageLevel)
      : 'log';
  return { level, text: record.text };
}
