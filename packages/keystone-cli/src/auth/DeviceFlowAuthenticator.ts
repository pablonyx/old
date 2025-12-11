import chalk from 'chalk';
import ora from 'ora';

interface TokenPair {
  access_token: string;
  refresh_token: string;
  expires_in: number;
}

interface AuthConfig {
  apiUrl: string;
  appUrl: string;
}

interface DeviceCodeResponse {
  device_code: string;
  user_code: string;
  verification_uri: string;
  verification_uri_complete?: string;
  expires_in: number;
  interval: number;
}

async function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export class DeviceFlowAuthenticator {
  private config: AuthConfig;

  constructor(config: AuthConfig) {
    this.config = config;
  }

  async authenticate(): Promise<TokenPair> {
    // Request device code
    const deviceCodeData = await this.requestDeviceCode();

    console.log('\nTo authenticate, visit:');
    console.log(chalk.cyan(deviceCodeData.verification_uri));
    console.log('\nAnd enter code: ' + chalk.yellow(deviceCodeData.user_code));

    if (deviceCodeData.verification_uri_complete) {
      console.log('\nOr visit this URL directly:');
      console.log(chalk.cyan(deviceCodeData.verification_uri_complete));
    }

    // Poll for completion
    const spinner = ora('Waiting for authentication...').start();

    try {
      const tokens = await this.pollForTokens(
        deviceCodeData.device_code,
        deviceCodeData.interval,
        deviceCodeData.expires_in
      );

      spinner.succeed('Authentication successful!');
      return tokens;
    } catch (error) {
      spinner.fail('Authentication failed');
      throw error;
    }
  }

  private async requestDeviceCode(): Promise<DeviceCodeResponse> {
    const response = await fetch(`${this.config.apiUrl}/api/v1/cli/device/code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: 'keystone-cli',
        scope: 'tests:read tests:write runs:read runs:write'
      })
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`Failed to request device code: ${error}`);
    }

    return response.json() as Promise<DeviceCodeResponse>;
  }

  private async pollForTokens(
    deviceCode: string,
    interval: number,
    expiresIn: number
  ): Promise<TokenPair> {
    const maxAttempts = Math.floor(expiresIn / interval);
    const startTime = Date.now();

    for (let i = 0; i < maxAttempts; i++) {
      // Wait for the specified interval
      if (i > 0) {
        await sleep(interval * 1000);
      }

      // Check if we've exceeded the expiry time
      const elapsed = (Date.now() - startTime) / 1000;
      if (elapsed > expiresIn) {
        throw new Error('Device code expired');
      }

      try {
        const response = await fetch(`${this.config.apiUrl}/api/v1/cli/device/token`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
            device_code: deviceCode,
            client_id: 'keystone-cli'
          })
        });

        if (response.ok) {
          const data = await response.json() as any;
          return {
            access_token: data.access_token,
            refresh_token: data.refresh_token,
            expires_in: data.expires_in
          };
        }

        // Check if it's an expected error
        const errorData = await response.json() as any;
        if (errorData.error === 'authorization_pending') {
          // Continue polling
          continue;
        } else if (errorData.error === 'slow_down') {
          // Increase polling interval
          interval = interval * 1.5;
          continue;
        } else {
          // Unexpected error
          throw new Error(errorData.error_description || errorData.error);
        }

      } catch (error) {
        // Network error or parsing error
        if (error instanceof Error && error.message.includes('authorization_pending')) {
          continue;
        }
        throw error;
      }
    }

    throw new Error('Authentication timeout');
  }
}
