import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import os from 'os';

let keytar: any;
try {
  keytar = require('keytar');
} catch (e) {
  // Keytar not available - will use file-based storage
  keytar = null;
}

interface TokenPair {
  access_token: string;
  refresh_token: string;
  expires_in: number;
}

interface StoredTokens extends TokenPair {
  expires_at: string;
}

export class TokenStorage {
  private service = 'keystone-cli';
  private account = 'default';
  private configDir = path.join(os.homedir(), '.keystone');
  private tokenFile = path.join(this.configDir, 'credentials');
  private apiUrl: string;

  constructor(apiUrl: string) {
    this.apiUrl = apiUrl;
  }

  async saveTokens(tokens: TokenPair): Promise<void> {
    const data: StoredTokens = {
      ...tokens,
      expires_at: new Date(Date.now() + tokens.expires_in * 1000).toISOString()
    };

    const jsonData = JSON.stringify(data);

    if (keytar) {
      try {
        // Try OS keychain first
        await keytar.setPassword(this.service, this.account, jsonData);
        return;
      } catch {
        // Fallback to encrypted file
      }
    }

    // Fallback to encrypted file
    await this.saveToEncryptedFile(jsonData);
  }

  async getTokens(): Promise<TokenPair | null> {
    let data: string | null = null;

    if (keytar) {
      try {
        // Try OS keychain first
        data = await keytar.getPassword(this.service, this.account);
      } catch {
        // Fallback to encrypted file
      }
    }

    if (!data) {
      // Fallback to encrypted file
      data = await this.readFromEncryptedFile();
    }

    if (!data) return null;

    try {
      const parsed: StoredTokens = JSON.parse(data);

      // Check if token needs refresh
      const expiresAt = new Date(parsed.expires_at);
      const now = new Date();
      const bufferMs = 5 * 60 * 1000; // 5 minute buffer

      if (expiresAt.getTime() - now.getTime() < bufferMs) {
        // Token expired or about to expire, try to refresh
        try {
          const refreshed = await this.refreshTokens(parsed.refresh_token);
          await this.saveTokens(refreshed);
          return refreshed;
        } catch {
          // Refresh failed, return null to trigger re-authentication
          return null;
        }
      }

      return {
        access_token: parsed.access_token,
        refresh_token: parsed.refresh_token,
        expires_in: parsed.expires_in
      };
    } catch {
      // Invalid data
      return null;
    }
  }

  async clear(): Promise<void> {
    if (keytar) {
      try {
        // Clear from keychain
        await keytar.deletePassword(this.service, this.account);
      } catch {
        // Ignore keychain errors
      }
    }

    try {
      // Clear encrypted file
      await fs.unlink(this.tokenFile);
    } catch {
      // Ignore file errors
    }
  }

  private async refreshTokens(refreshToken: string): Promise<TokenPair> {
    const response = await fetch(`${this.apiUrl}/api/v1/cli/token/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        refresh_token: refreshToken,
        grant_type: 'refresh_token'
      })
    });

    if (!response.ok) {
      throw new Error('Failed to refresh token');
    }

    const data = await response.json() as any;

    return {
      access_token: data.access_token,
      refresh_token: data.refresh_token,
      expires_in: data.expires_in
    };
  }

  private async saveToEncryptedFile(data: string): Promise<void> {
    await fs.mkdir(this.configDir, { recursive: true });

    const key = this.deriveKey();
    const iv = crypto.randomBytes(16);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);

    let encrypted = cipher.update(data, 'utf8');
    encrypted = Buffer.concat([encrypted, cipher.final()]);

    const authTag = cipher.getAuthTag();
    const combined = Buffer.concat([iv, authTag, encrypted]);

    await fs.writeFile(this.tokenFile, combined, { mode: 0o600 });
  }

  private async readFromEncryptedFile(): Promise<string | null> {
    try {
      const combined = await fs.readFile(this.tokenFile);

      if (combined.length < 32) {
        return null; // Invalid file
      }

      const iv = combined.subarray(0, 16);
      const authTag = combined.subarray(16, 32);
      const encrypted = combined.subarray(32);

      const key = this.deriveKey();
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(authTag);

      let decrypted = decipher.update(encrypted);
      decrypted = Buffer.concat([decrypted, decipher.final()]);

      return decrypted.toString('utf8');
    } catch {
      return null;
    }
  }

  private deriveKey(): Buffer {
    // Derive key from machine-specific data
    const machineId = os.hostname() + os.platform() + os.arch();
    return crypto.scryptSync(machineId, 'keystone-cli-salt', 32);
  }
}
