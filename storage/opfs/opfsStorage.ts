export interface OpfsFileEntry {
  name: string;
  sizeBytes: number;
  lastModified: number;
}

export interface StorageSummary {
  supported: boolean;
  opfsSupported: boolean;
  persisted: boolean;
  usageBytes: number;
  quotaBytes: number;
  opfsTotalBytes: number;
  opfsFiles: OpfsFileEntry[];
  checkedAt: number;
}

const OPFS_MEDIA_DIR = 'tm-media-files';
const OPFS_TEMP_DIR = 'tm-media-temp';

export function isOpfsSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    'storage' in navigator &&
    typeof navigator.storage.getDirectory === 'function'
  );
}

async function getSubDir(name: string): Promise<FileSystemDirectoryHandle> {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle(name, { create: true });
}

export async function openOpfsWritable(
  key: string,
  options: { appendFromOffset?: number } = {}
): Promise<FileSystemWritableFileStream> {
  const dir = await getSubDir(OPFS_MEDIA_DIR);
  const fileHandle = await dir.getFileHandle(key, { create: true });
  const keepExistingData =
    typeof options.appendFromOffset === 'number' && options.appendFromOffset > 0;
  const writable = await fileHandle.createWritable({ keepExistingData });
  if (keepExistingData && options.appendFromOffset !== undefined) {
    await writable.seek(options.appendFromOffset);
  }
  return writable;
}

export async function readOpfsFile(key: string): Promise<File | null> {
  if (!isOpfsSupported()) return null;
  try {
    const dir = await getSubDir(OPFS_MEDIA_DIR);
    const fileHandle = await dir.getFileHandle(key, { create: false });
    return await fileHandle.getFile();
  } catch {
    return null;
  }
}

export async function createOpfsObjectUrl(key: string): Promise<string | null> {
  const file = await readOpfsFile(key);
  if (!file) return null;
  return URL.createObjectURL(file);
}

export async function deleteOpfsFile(key: string): Promise<boolean> {
  if (!isOpfsSupported()) return false;
  try {
    const dir = await getSubDir(OPFS_MEDIA_DIR);
    await dir.removeEntry(key);
    return true;
  } catch {
    return false;
  }
}

export async function exportOpfsFileToDevice(
  key: string,
  suggestedName: string,
  mimeType?: string
): Promise<'saved-picker' | 'downloaded-blob' | 'not-found'> {
  const file = await readOpfsFile(key);
  if (!file) return 'not-found';

  const win = window as Window & {
    showSaveFilePicker?: (opts?: {
      suggestedName?: string;
    }) => Promise<FileSystemFileHandle>;
  };

  if (typeof win.showSaveFilePicker === 'function') {
    try {
      const handle = await win.showSaveFilePicker({ suggestedName });
      const writable = await handle.createWritable();
      await file.stream().pipeTo(writable);
      return 'saved-picker';
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
      // Fall through to browser download anchor
    }
  }

  const blob = mimeType ? new Blob([file], { type: mimeType }) : file;
  const url = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = suggestedName;
    anchor.rel = 'noopener';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    return 'downloaded-blob';
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
}

export async function listOpfsEntries(): Promise<OpfsFileEntry[]> {
  if (!isOpfsSupported()) return [];
  const entries: OpfsFileEntry[] = [];
  try {
    const dir = await getSubDir(OPFS_MEDIA_DIR);
    const iterableDir = dir as FileSystemDirectoryHandle & {
      entries(): AsyncIterableIterator<[string, FileSystemHandle]>;
    };
    for await (const [name, handle] of iterableDir.entries()) {
      if (handle.kind === 'file') {
        const file = await (handle as FileSystemFileHandle).getFile();
        entries.push({
          name,
          sizeBytes: file.size,
          lastModified: file.lastModified,
        });
      }
    }
  } catch {
    return [];
  }
  return entries.sort((a, b) => b.lastModified - a.lastModified);
}

function formatSegmentFileName(segmentIndex: number): string {
  return `seg_${String(segmentIndex).padStart(6, '0')}.ts`;
}

export async function openOpfsTempSegmentWritable(
  jobId: string,
  segmentIndex: number
): Promise<FileSystemWritableFileStream> {
  const tempRoot = await getSubDir(OPFS_TEMP_DIR);
  const jobDir = await tempRoot.getDirectoryHandle(jobId, { create: true });
  const segHandle = await jobDir.getFileHandle(formatSegmentFileName(segmentIndex), {
    create: true,
  });
  return segHandle.createWritable({ keepExistingData: false });
}

export async function listOpfsTempSegmentIndices(jobId: string): Promise<Set<number>> {
  const indices = new Set<number>();
  if (!isOpfsSupported()) return indices;
  try {
    const tempRoot = await getSubDir(OPFS_TEMP_DIR);
    const jobDir = await tempRoot.getDirectoryHandle(jobId, { create: false });
    const iterableDir = jobDir as FileSystemDirectoryHandle & {
      entries(): AsyncIterableIterator<[string, FileSystemHandle]>;
    };
    for await (const [name, handle] of iterableDir.entries()) {
      if (handle.kind === 'file') {
        const match = name.match(/^seg_(\d+)\.ts$/);
        if (match) {
          indices.add(Number(match[1]));
        }
      }
    }
  } catch {
    return indices;
  }
  return indices;
}

export async function mergeOpfsTempSegmentsToFile(
  jobId: string,
  outputOpfsKey: string,
  totalSegments: number,
  signal?: AbortSignal
): Promise<number> {
  const tempRoot = await getSubDir(OPFS_TEMP_DIR);
  const jobDir = await tempRoot.getDirectoryHandle(jobId, { create: false });
  const writable = await openOpfsWritable(outputOpfsKey, { appendFromOffset: 0 });

  let totalBytes = 0;
  try {
    for (let i = 0; i < totalSegments; i++) {
      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      const segHandle = await jobDir.getFileHandle(formatSegmentFileName(i), {
        create: false,
      });
      const segFile = await segHandle.getFile();
      const reader = segFile.stream().getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          await writable.write(value);
          totalBytes += value.byteLength;
        }
      }
    }
    await writable.close();
  } catch (err) {
    await writable.abort().catch(() => undefined);
    throw err;
  }

  await removeOpfsTempJobDir(jobId);
  return totalBytes;
}

export async function removeOpfsTempJobDir(jobId: string): Promise<void> {
  if (!isOpfsSupported()) return;
  try {
    const tempRoot = await getSubDir(OPFS_TEMP_DIR);
    await tempRoot.removeEntry(jobId, { recursive: true });
  } catch {
    // Ignore when not present
  }
}

export async function clearOpfsTempFragments(): Promise<void> {
  if (!isOpfsSupported()) return;
  try {
    const root = await navigator.storage.getDirectory();
    await root.removeEntry(OPFS_TEMP_DIR, { recursive: true });
  } catch {
    // Ignore when not present
  }
}

export async function clearAllOpfsMedia(): Promise<void> {
  if (!isOpfsSupported()) return;
  try {
    const root = await navigator.storage.getDirectory();
    await root.removeEntry(OPFS_MEDIA_DIR, { recursive: true }).catch(() => undefined);
    await root.removeEntry(OPFS_TEMP_DIR, { recursive: true }).catch(() => undefined);
  } catch {
    // Ignore
  }
}

export async function getStorageSummary(): Promise<StorageSummary> {
  const supported =
    typeof navigator !== 'undefined' &&
    'storage' in navigator &&
    typeof navigator.storage.estimate === 'function';

  let usageBytes = 0;
  let quotaBytes = 0;
  let persisted = false;

  if (supported) {
    try {
      const estimate = await navigator.storage.estimate();
      usageBytes = estimate.usage ?? 0;
      quotaBytes = estimate.quota ?? 0;
    } catch {
      // Ignore
    }
    if (typeof navigator.storage.persisted === 'function') {
      try {
        persisted = await navigator.storage.persisted();
      } catch {
        persisted = false;
      }
    }
  }

  const opfsFiles = await listOpfsEntries();
  const opfsTotalBytes = opfsFiles.reduce((acc, f) => acc + f.sizeBytes, 0);

  return {
    supported,
    opfsSupported: isOpfsSupported(),
    persisted,
    usageBytes,
    quotaBytes,
    opfsTotalBytes,
    opfsFiles,
    checkedAt: Date.now(),
  };
}

export async function requestPersistentStorage(): Promise<boolean> {
  if (
    typeof navigator !== 'undefined' &&
    'storage' in navigator &&
    typeof navigator.storage.persist === 'function'
  ) {
    try {
      return await navigator.storage.persist();
    } catch {
      return false;
    }
  }
  return false;
}
