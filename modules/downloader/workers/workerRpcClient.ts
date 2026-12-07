'use client';

import { YouTubePolicyGuard } from '@/modules/youtube/policies/youtubePolicyGuard';

export interface WorkerProbeResult {
  hasJspiInWorker: boolean;
  hasOpfsInWorker: boolean;
  hardwareConcurrency: number;
}

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

export class WorkerRpcClient {
  private worker: Worker | null = null;
  private pending = new Map<string, PendingRequest>();
  private readonly scriptPath: string;

  constructor(scriptPath = '/workers/capability-probe-worker.js') {
    this.scriptPath = scriptPath;
  }

  private ensureWorker(): Worker {
    if (typeof Worker === 'undefined') {
      throw new Error('Web Workers are not supported in this browser environment.');
    }
    if (!this.worker) {
      this.worker = new Worker(this.scriptPath);
      this.worker.addEventListener('message', this.handleMessage);
      this.worker.addEventListener('error', this.handleError);
    }
    return this.worker;
  }

  private handleMessage = (event: MessageEvent) => {
    const data = event.data as {
      requestId?: string;
      ok?: boolean;
      result?: unknown;
      error?: string;
    };
    if (!data?.requestId) return;
    const entry = this.pending.get(data.requestId);
    if (!entry) return;
    clearTimeout(entry.timer);
    this.pending.delete(data.requestId);

    if (data.ok) {
      entry.resolve(data.result);
    } else {
      entry.reject(new Error(data.error || 'Worker RPC failed'));
    }
  };

  private handleError = (event: ErrorEvent) => {
    const err = new Error(event.message || 'Worker runtime error');
    for (const [id, entry] of this.pending.entries()) {
      clearTimeout(entry.timer);
      entry.reject(err);
      this.pending.delete(id);
    }
  };

  async call<T = unknown>(
    action: string,
    payload?: Record<string, unknown>,
    options?: { timeoutMs?: number; signal?: AbortSignal }
  ): Promise<T> {
    if (options?.signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    const worker = this.ensureWorker();
    const requestId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `req_${Math.random().toString(36).slice(2)}`;
    const timeoutMs = options?.timeoutMs ?? 8000;

    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(requestId);
        reject(new Error(`Worker RPC "${action}" timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      const onAbort = () => {
        clearTimeout(timer);
        this.pending.delete(requestId);
        reject(new DOMException('Aborted', 'AbortError'));
      };

      options?.signal?.addEventListener('abort', onAbort, { once: true });

      this.pending.set(requestId, {
        resolve: (val) => {
          options?.signal?.removeEventListener('abort', onAbort);
          resolve(val as T);
        },
        reject: (err) => {
          options?.signal?.removeEventListener('abort', onAbort);
          reject(err);
        },
        timer,
      });

      worker.postMessage({ requestId, action, payload });
    });
  }

  async probeCapabilities(signal?: AbortSignal): Promise<WorkerProbeResult> {
    return this.call<WorkerProbeResult>('probe', undefined, { signal });
  }

  async inspectInWorker(
    rawUrl: string,
    signal?: AbortSignal
  ): Promise<{ url: string; policyCleared: boolean }> {
    YouTubePolicyGuard.assertNotYouTubeForDownload(rawUrl);
    return this.call<{ url: string; policyCleared: boolean }>(
      'inspect-url',
      { url: rawUrl },
      { signal }
    );
  }

  terminate(): void {
    for (const [id, entry] of this.pending.entries()) {
      clearTimeout(entry.timer);
      entry.reject(new Error('Worker terminated'));
      this.pending.delete(id);
    }
    if (this.worker) {
      this.worker.removeEventListener('message', this.handleMessage);
      this.worker.removeEventListener('error', this.handleError);
      this.worker.terminate();
      this.worker = null;
    }
  }
}
