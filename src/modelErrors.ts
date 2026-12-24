const HEADER_MAGIC = 'GGUF';
export const HEADER_LENGTH = 24;
const OLDEST_SUPPORTED_VERSION = 2;

export class ModelError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ModelError';
  }
}

function readUint32(bytes: string, offset: number): number {
  return (
    bytes.charCodeAt(offset) +
    bytes.charCodeAt(offset + 1) * 2 ** 8 +
    bytes.charCodeAt(offset + 2) * 2 ** 16 +
    bytes.charCodeAt(offset + 3) * 2 ** 24
  );
}

export function headerProblem(header: string): string | null {
  if (header.length < HEADER_LENGTH)
    return 'This file is incomplete. Download it again, then import it.';
  if (!header.startsWith(HEADER_MAGIC))
    return 'This file is not a valid GGUF model. Download it again, then import it.';
  if (readUint32(header, 4) < OLDEST_SUPPORTED_VERSION)
    return 'This GGUF file uses an old format that is no longer supported.';
  if (readUint32(header, 8) + readUint32(header, 12) === 0)
    return 'This GGUF file contains no model weights.';
  return null;
}

export function formatBytes(bytes: number): string {
  return bytes >= 1e9
    ? `${(bytes / 1e9).toFixed(1)} GB`
    : `${Math.ceil(bytes / 1e6)} MB`;
}

export function isLoadFailure(error: unknown): boolean {
  return messageOf(error).includes('Failed to load model');
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function describeError(error: unknown): string {
  const message = messageOf(error);
  if (message.includes('Context is full'))
    return 'This conversation is too long for the model. Start a new chat or ask a shorter question.';
  if (/ENOSPC|no space left/i.test(message))
    return 'The device is out of storage. Free up some space and try again.';
  return message;
}
