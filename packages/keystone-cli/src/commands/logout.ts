import { Command } from 'commander';
import chalk from 'chalk';
import inquirer from 'inquirer';
import { AuthenticatedClient } from '../auth/AuthenticatedClient.js';

export const logoutCommand = new Command('logout')
  .description('Log out of Keystone CLI')
  .option('--api-url <url>', 'API URL', process.env.KEYSTONE_API_URL || 'https://api.withkeystone.com')
  .option('-y, --yes', 'Skip confirmation prompt')
  .action(async (options) => {
    const client = new AuthenticatedClient(options.apiUrl);

    const isAuthenticated = await client.isAuthenticated();

    if (!isAuthenticated) {
      console.log(chalk.yellow('You are not currently logged in.'));
      return;
    }

    // Get session info before logout
    let email = 'unknown user';
    try {
      const session = await client.getSession();
      if (session) {
        email = session.email;
      }
    } catch {
      // Ignore errors getting session
    }

    // Confirm logout unless -y flag is provided
    if (!options.yes) {
      const { confirm } = await inquirer.prompt([{
        type: 'confirm',
        name: 'confirm',
        message: `Are you sure you want to log out from ${email}?`,
        default: false
      }]);

      if (!confirm) {
        console.log(chalk.gray('Logout cancelled.'));
        return;
      }
    }

    try {
      // Perform logout (handles token revocation and clearing)
      await client.logout();
      console.log(chalk.green(`✓ Successfully logged out from ${email}.`));
    } catch (error) {
      console.error(chalk.red('✗ Logout failed:'), error instanceof Error ? error.message : error);
      process.exit(1);
    }
  });
