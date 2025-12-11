import { Command } from 'commander';
import chalk from 'chalk';
import inquirer from 'inquirer';
import { PKCEAuthenticator } from '../auth/PKCEAuthenticator.js';
import { DeviceFlowAuthenticator } from '../auth/DeviceFlowAuthenticator.js';
import { TokenStorage } from '../auth/TokenStorage.js';
import { AuthenticatedClient } from '../auth/AuthenticatedClient.js';

export const initCommand = new Command('init')
  .description('Initialize Keystone CLI and authenticate')
  .option('--no-browser', 'Use device flow instead of browser authentication')
  .option('--api-url <url>', 'API URL', process.env.KEYSTONE_API_URL || 'https://api.withkeystone.com')
  .option('--frontend-url <url>', 'Frontend URL', process.env.KEYSTONE_FRONTEND_URL || 'https://app.withkeystone.com')
  .action(async (options) => {
    console.log(chalk.blue.bold('\nWelcome to Keystone CLI!\n'));

    const storage = new TokenStorage(options.apiUrl);
    const client = new AuthenticatedClient(options.apiUrl);

    // Check if already authenticated
    if (await client.isAuthenticated()) {
      try {
        const session = await client.getSession();

        if (session) {
          console.log(chalk.green(`✓ Already authenticated as ${session.email}`));
          console.log(chalk.green(`✓ Organization: ${session.organization_name || 'No organization'}\n`));

          const { reconfigure } = await inquirer.prompt([{
            type: 'confirm',
            name: 'reconfigure',
            message: 'Would you like to reconfigure?',
            default: false
          }]);

          if (!reconfigure) return;
        }
      } catch {
        // Token is invalid, continue with auth
        console.log(chalk.yellow('Existing authentication is invalid. Please authenticate again.\n'));
      }
    }

    try {
      let tokens;
      const config = { apiUrl: options.apiUrl, appUrl: options.frontendUrl };

      // Check if we're in an SSH session or if browser is disabled
      const isSSH = !!process.env.SSH_CONNECTION;
      const useBrowser = !options.noBrowser && !isSSH;

      if (useBrowser) {
        console.log(chalk.gray('Using browser authentication...\n'));
        const auth = new PKCEAuthenticator(config);
        tokens = await auth.authenticate();
        console.log("TOKENS", tokens);
      } else {
        if (isSSH) {
          console.log("IS SSH");
          console.log(chalk.gray('Detected SSH session. Using device flow authentication...\n'));
        } else {

          console.log(chalk.gray('Using device flow authentication...\n'));
        }
        console.log("USING DEVICE FLOW");
        const auth = new DeviceFlowAuthenticator(config);
        tokens = await auth.authenticate();
      }

      // Save tokens
      await storage.saveTokens(tokens);
      console.log(chalk.gray('Tokens saved successfully'));

      // Validate tokens by making API call
      const newClient = new AuthenticatedClient(options.apiUrl);
      console.log(chalk.gray('Validating authentication...'));

      let session;
      try {
        session = await newClient.getSession();

        if (!session) {
          throw new Error('Failed to validate authentication - no session returned');
        }

        console.log(chalk.gray('Authentication validated successfully'));
      } catch (error) {
        console.error(chalk.gray('Session validation error:'), error);
        throw new Error('Failed to validate authentication');
      }

      console.log(chalk.green(`\n✓ Successfully authenticated as ${session.email}`));
      console.log(chalk.green(`✓ Organization: ${session.organization_name || 'No organization'}`));
      console.log(chalk.gray('\nYou can now use the Keystone CLI to run tests and manage your test suites.\n'));

    } catch (error) {
      console.error(chalk.red('\n✗ Authentication failed:'), error instanceof Error ? error.message : error);
      process.exit(1);
    }
  });
