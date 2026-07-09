import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, stat, unlink } from "node:fs/promises";
import { dirname, join, normalize, sep } from "node:path";
import { pipeline } from "node:stream/promises";
import type { Readable } from "node:stream";

/**
 * Storage abstraction for course files. The pilot runs on local disk; the
 * production deployment swaps in university-controlled object storage
 * (an IT-department decision per the proposal) by implementing this same
 * interface — nothing above this layer changes.
 */
export interface FileStorage {
  put(key: string, data: Readable): Promise<{ sizeBytes: number }>;
  createReadStream(key: string): Readable;
  remove(key: string): Promise<void>;
}

export class LocalFileStorage implements FileStorage {
  constructor(private readonly rootDir: string) {}

  private resolve(key: string): string {
    const path = normalize(join(this.rootDir, key));
    // Defense in depth: keys are server-generated, but never allow one to
    // escape the storage root.
    if (!path.startsWith(normalize(this.rootDir) + sep)) {
      throw new Error("Invalid storage key");
    }
    return path;
  }

  async put(key: string, data: Readable): Promise<{ sizeBytes: number }> {
    const path = this.resolve(key);
    await mkdir(dirname(path), { recursive: true });
    await pipeline(data, createWriteStream(path));
    const info = await stat(path);
    return { sizeBytes: info.size };
  }

  createReadStream(key: string): Readable {
    return createReadStream(this.resolve(key));
  }

  async remove(key: string): Promise<void> {
    await unlink(this.resolve(key)).catch(() => {});
  }
}
