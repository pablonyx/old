import { Command } from 'commander';
import chalk from 'chalk';
import { AuthenticatedClient } from '../auth/AuthenticatedClient.js';

export const authStatusCommand = new Command('auth-status')
  .description('Check authentication status')
  .alias('whoami')
  .option('--api-url <url>', 'API URL', process.env.KEYSTONE_API_URL || 'https://api.withkeystone.com')
  .action(async (options) => {
    const client = new AuthenticatedClient(options.apiUrl);

    try {
      const isAuthenticated = await client.isAuthenticated();

      if (!isAuthenticated) {
        console.log(chalk.yellow('Not authenticated'));
        console.log(chalk.gray('\nRun "keystone init" to authenticate'));
        process.exit(1);
      }

      // Get session info
      const session = await client.getSession();

      if (!session) {
        console.log(chalk.yellow('Authenticated but unable to retrieve session information'));
        process.exit(1);
      }

      console.log(chalk.green('✓ Authenticated\n'));
      console.log(chalk.bold('User:'), session.email);
      console.log(chalk.bold('User ID:'), session.user_id);
      console.log(chalk.bold('Organization:'), session.organization_name || 'No organization');
      console.log(chalk.bold('Organization ID:'), session.organization_id || 'N/A');
      console.log(chalk.bold('Scopes:'), session.scopes?.join(', ') || 'N/A');

      // Parse expiry time
      if (session.expires_at) {
        const expiresAt = new Date(session.expires_at);
        const now = new Date();
        const diffMs = expiresAt.getTime() - now.getTime();

        if (diffMs > 0) {
          const diffMins = Math.floor(diffMs / 60000);
          const diffHours = Math.floor(diffMins / 60);
          const remainingMins = diffMins % 60;

          if (diffHours > 0) {
            console.log(chalk.bold('Token expires in:'), `${diffHours}h ${remainingMins}m`);
          } else {
            console.log(chalk.bold('Token expires in:'), `${remainingMins}m`);
          }
        } else {
          console.log(chalk.bold('Token expires in:'), chalk.red('Expired'));
        }
      }

    } catch (error) {
      console.error(chalk.red('✗ Failed to check authentication status:'), error instanceof Error ? error.message : error);
      process.exit(1);
    }
  });
