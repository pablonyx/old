import * as fs from 'fs/promises';
import * as path from 'path';
import * as os from 'os';

export interface TestFile {
  id: string;
  filename: string;
  data: string;  // base64
  size: number;
  contentType: string;
}

export class FileManager {
  private tempDir: string;

  constructor(sessionId: string) {
    this.tempDir = path.join(os.tmpdir(), 'keystone-test-files', sessionId);
  }

  async provisionFiles(files: TestFile[]): Promise<Map<string, string>> {
    // Create temp directory
    await fs.mkdir(this.tempDir, { recursive: true });

    const filePaths = new Map<string, string>();

    for (const file of files) {
      const filePath = path.join(this.tempDir, file.filename);

      // Write file
      await fs.writeFile(filePath, Buffer.from(file.data, 'base64'));

      filePaths.set(file.id, filePath);
    }

    return filePaths;
  }

  async cleanup(): Promise<void> {
    try {
      await fs.rm(this.tempDir, { recursive: true, force: true });
    } catch (error) {
      // Ignore cleanup errors
    }
  }

  getFilePath(fileId: string, filename: string): string {
    return path.join(this.tempDir, filename);
  }
}
