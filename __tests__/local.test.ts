import { initLlama } from 'llama.rn';
import { clearVectorData, deleteDocumentVectors } from '../src/database';
import { starterModels } from '../src/catalog';
import {
  cancelDownload,
  cancelled,
  downloadModel,
  importModel,
  installedModel,
  openModel,
  paths,
  recoverInterruptedImports,
  removeModel,
} from '../src/local';

const mockFiles = new Map<string, string>();
const mockSizes = new Map<string, number>();
let mockFreeSpace = 1e12;
let mockPickedName = 'new.gguf';
let mockPickedContent = '';
let mockDownload: (options: any) => Promise<{ statusCode: number }>;
const mockStop = jest.fn();

jest.mock('react-native-fs', () => ({
  DocumentDirectoryPath: '/docs',
  exists: async (p: string) => mockFiles.has(p),
  unlink: async (p: string) => {
    if (!mockFiles.delete(p)) throw new Error('ENOENT');
  },
  moveFile: async (from: string, to: string) => {
    if (!mockFiles.has(from)) throw new Error('ENOENT');
    if (mockFiles.has(to)) throw new Error('EEXIST');
    mockFiles.set(to, mockFiles.get(from)!);
    mockFiles.delete(from);
  },
  stat: async (p: string) => ({
    size: mockSizes.get(p) ?? mockFiles.get(p)!.length,
  }),
  downloadFile: (options: any) => ({
    jobId: 7,
    promise: mockDownload(options),
  }),
  stopDownload: (id: number) => mockStop(id),
  read: async (p: string, length: number) => mockFiles.get(p)!.slice(0, length),
  readFile: async (p: string) => {
    if (!mockFiles.has(p)) throw new Error('ENOENT');
    return mockFiles.get(p)!;
  },
  writeFile: async (p: string, text: string) => {
    mockFiles.set(p, text);
  },
  getFSInfo: async () => ({ freeSpace: mockFreeSpace }),
}));
jest.mock('@react-native-documents/picker', () => ({
  types: {},
  isErrorWithCode: () => false,
  errorCodes: {},
  pick: async () => [{ name: mockPickedName, uri: 'content://x', size: 100 }],
  keepLocalCopy: jest.fn(async () => {
    mockFiles.set('/cache/pick', mockPickedContent);
    return [{ status: 'success', localUri: 'file:///cache/pick' }];
  }),
}));
jest.mock('llama.rn', () => ({ initLlama: jest.fn() }));
jest.mock('../src/database', () => ({
  clearVectorData: jest.fn(async () => {}),
  deleteDocumentVectors: jest.fn(async () => 3),
}));

const valid = 'GGUF\x03\0\0\0\x05' + '\0'.repeat(15);
const load = initLlama as jest.Mock;
const release = jest.fn(async () => {});

beforeEach(() => {
  jest.clearAllMocks();
  mockFiles.clear();
  mockSizes.clear();
  mockFreeSpace = 1e12;
  mockPickedName = 'new.gguf';
  mockPickedContent = valid + 'new';
  load.mockReset().mockResolvedValue({ release });
});

test('installs a model only after it loads, leaving no temporary files', async () => {
  mockFiles.set(paths.chat, valid + 'old');
  load.mockImplementation(async () => {
    expect(mockFiles.get(paths.chat)).toBe(valid + 'old');
    return { release };
  });
  await expect(importModel('chat')).resolves.toBe('new.gguf');
  expect(release).toHaveBeenCalledTimes(1);
  expect(new Map(mockFiles)).toEqual(
    new Map([
      [paths.chat, valid + 'new'],
      [paths.chatMeta, 'new.gguf'],
    ]),
  );
  await expect(installedModel('chat')).resolves.toEqual({
    name: 'new.gguf',
    size: 27,
  });
  await removeModel('chat');
  expect(mockFiles.size).toBe(0);
});

test.each(['corrupt header', 'failed load'])(
  'keeps the current embedding model and index after a %s',
  async failure => {
    mockFiles.set(paths.embedding, valid + 'old');
    if (failure === 'corrupt header') mockPickedContent = '<html>'.repeat(10);
    else load.mockRejectedValue(new Error('Failed to load model'));
    await expect(importModel('embedding')).rejects.toThrow();
    expect(clearVectorData).not.toHaveBeenCalled();
    expect([...mockFiles]).toEqual([[paths.embedding, valid + 'old']]);
  },
);

test('refuses an import that will not fit before copying it', async () => {
  mockFreeSpace = 50;
  await expect(importModel('chat')).rejects.toThrow('Not enough storage');
  expect(mockFiles.size).toBe(0);
});

test('retries the chat model with a smaller context', async () => {
  mockFiles.set(paths.chat, valid);
  load.mockRejectedValueOnce(new Error('Failed to load model'));
  await openModel('chat');
  expect(load.mock.calls.map(([options]) => options.n_ctx)).toEqual([
    4096, 2048,
  ]);
});

test('does not retry unrelated failures', async () => {
  mockFiles.set(paths.chat, valid);
  load.mockRejectedValue(new Error('Context limit reached'));
  await expect(openModel('chat')).rejects.toThrow('Context limit reached');
  expect(load).toHaveBeenCalledTimes(1);
});

test('finishes a verified import whose old model was already removed', async () => {
  mockFiles.set(`${paths.embedding}.verified`, valid + 'new');
  mockFiles.set(`${paths.embedding}.name`, 'nomic.gguf');
  const notices = await recoverInterruptedImports();
  expect(notices[0]).toContain('nomic.gguf');
  expect(clearVectorData).toHaveBeenCalled();
  expect(new Map(mockFiles)).toEqual(
    new Map([
      [paths.embedding, valid + 'new'],
      [paths.embeddingMeta, 'nomic.gguf'],
    ]),
  );
});

test('discards an unverified import and keeps the current model', async () => {
  mockFiles.set(paths.chat, valid + 'old');
  mockFiles.set(`${paths.chat}.unverified`, valid + 'new');
  const notices = await recoverInterruptedImports();
  expect(notices[0]).toContain('too large');
  expect([...mockFiles]).toEqual([[paths.chat, valid + 'old']]);
});

test('removes passages from an interrupted document import', async () => {
  mockFiles.set(paths.pendingDocument, '123');
  await expect(recoverInterruptedImports()).resolves.toHaveLength(1);
  expect(deleteDocumentVectors).toHaveBeenCalledWith('123');
  expect(mockFiles.size).toBe(0);
});

test('does nothing after a clean shutdown', async () => {
  mockFiles.set(paths.chat, valid);
  await expect(recoverInterruptedImports()).resolves.toEqual([]);
  expect(mockFiles.size).toBe(1);
});

const downloadPath = `${paths.chat}.download`;

test('downloads, checks and installs the starter model', async () => {
  const { size, fileName, url } = starterModels.chat;
  mockDownload = async options => {
    expect(options.fromUrl).toBe(url);
    options.progress({ bytesWritten: size / 2 });
    mockFiles.set(options.toFile, valid);
    mockSizes.set(options.toFile, size);
    return { statusCode: 200 };
  };
  const progress = jest.fn();
  const verifying = jest.fn();
  await expect(downloadModel('chat', progress, verifying)).resolves.toBe(
    fileName,
  );
  expect(progress).toHaveBeenCalledWith(0.5);
  expect(verifying).toHaveBeenCalled();
  expect(mockFiles.get(paths.chat)).toBe(valid);
  expect(mockFiles.has(downloadPath)).toBe(false);
});

test.each([
  ['server error', 404, 'server returned an error (404)'],
  ['truncated file', 200, 'incomplete'],
])('keeps the current model after a %s', async (_name, statusCode, message) => {
  mockFiles.set(paths.chat, valid + 'old');
  mockDownload = async options => {
    mockFiles.set(options.toFile, valid);
    return { statusCode };
  };
  await expect(
    downloadModel(
      'chat',
      () => {},
      () => {},
    ),
  ).rejects.toThrow(message);
  expect([...mockFiles]).toEqual([[paths.chat, valid + 'old']]);
});

test('cancels a download whose native promise never settles', async () => {
  mockDownload = options => {
    mockFiles.set(options.toFile, 'part');
    setTimeout(cancelDownload, 0);
    return new Promise(() => {});
  };
  const error = await downloadModel(
    'chat',
    () => {},
    () => {},
  ).catch(e => e);
  expect(cancelled(error)).toBe(true);
  expect(mockStop).toHaveBeenCalledWith(7);
  expect(mockFiles.size).toBe(0);
});

test('reports a lost connection that iOS leaves pending', async () => {
  mockDownload = options => {
    setTimeout(options.resumable, 0);
    return new Promise(() => {});
  };
  await expect(
    downloadModel(
      'chat',
      () => {},
      () => {},
    ),
  ).rejects.toThrow('interrupted');
});

test('cleans up a download interrupted by the app closing', async () => {
  mockFiles.set(downloadPath, 'part');
  await expect(recoverInterruptedImports()).resolves.toEqual([
    expect.stringContaining('download was interrupted'),
  ]);
  expect(mockFiles.size).toBe(0);
});
