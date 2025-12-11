#!/usr/bin/env node
import { Command } from 'commander';
import { startServer } from './server.js';
import chalk from 'chalk';
import { readFileSync } from 'fs';
import { join } from 'path';

// Import auth commands
import { initCommand } from './commands/init.js';
import { logoutCommand } from './commands/logout.js';
import { authStatusCommand } from './commands/auth-status.js';

// Import Sentry
import { initSentry } from './utils/sentry.js';

// Initialize Sentry before anything else
initSentry();

// Get package version
const packageJson = JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf-8'));
const version = packageJson.version;

const program = new Command();

program
  .name('keystone')
  .description('Keystone CLI - Test automation for modern web apps')
  .version(version);

// Add authentication commands
program.addCommand(initCommand);
program.addCommand(logoutCommand);
program.addCommand(authStatusCommand);

// Runner command (previously 'start')
program
  .command('start')
  .description('Start local runner server')
  .option('-p, --port <port>', 'WebSocket port', '9223')
  .option('--headless', 'Run browser in headless mode')
  .option('--debug', 'Enable debug logging')
  .option('--proxy', 'Enable proxy mode for cloud Studio access')
  .option('--backend-url <url>', 'Backend URL (default: https://api.withkeystone.com)')
  .action(async (options) => {
    const displayMode = options.proxy ? 'Proxy Mode' : 'Local Mode';
    console.log(chalk.blue(`
╔═══════════════════════════════════════╗
║        Keystone CLI v${version}          ║
║         ${displayMode.padEnd(26)} ║
╚═══════════════════════════════════════╝
    `));

    await startServer({
      port: parseInt(options.port),
      headless: options.headless,
      debug: options.debug,
      proxy: options.proxy,
      backendUrl: options.backendUrl
    });
  });

// Global error handling
process.on('uncaughtException', (error) => {
  console.error(chalk.red('Uncaught Exception:'), error);
  process.exit(1);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error(chalk.red('Unhandled Rejection at:'), promise, 'reason:', reason);
  process.exit(1);
});

program.parse();
