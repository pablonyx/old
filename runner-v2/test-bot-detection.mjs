#!/usr/bin/env node

import { BrowserDriver } from './dist/core/browserDriver.js';
import { StealthConfig } from './dist/core/config.js';
import chalk from 'chalk';

console.log(chalk.blue('🤖 Bot Detection Test Suite\n'));

async function testSite(url, name, options = {}) {
  console.log(chalk.yellow(`\nTesting ${name}...`));

  const stealth = new StealthConfig(
    {
      ...process.env,
      STEALTH_ENABLED: 'true',
      UA_OVERRIDE: options.userAgent || 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      CHROME_FLAGS: '["--disable-blink-features=AutomationControlled", "--disable-features=IsolateOrigins,site-per-process"]',
      ...options.env
    },
    options.suiteConfig
  );

  const driver = new BrowserDriver({
    headless: options.headless ?? false,
    stealth
  });

  try {
    const page = await driver.launch();
    console.log(chalk.gray(`Navigating to ${url}...`));

    await page.goto(url, {
      waitUntil: 'networkidle',
      timeout: 30000
    });

    // Wait for tests to complete
    await page.waitForTimeout(options.waitTime || 3000);

    // Take screenshot for manual inspection
    const screenshotPath = `/tmp/bot-test-${name.replace(/\s/g, '-')}.png`;
    await page.screenshot({ path: screenshotPath, fullPage: true });
    console.log(chalk.gray(`Screenshot saved to: ${screenshotPath}`));

    // Run site-specific checks
    if (options.evaluate) {
      const results = await page.evaluate(options.evaluate);
      return results;
    }

    return { success: true };

  } catch (error) {
    console.error(chalk.red(`Error: ${error.message}`));
    return { success: false, error: error.message };
  } finally {
    await driver.close();
  }
}

async function runTests() {
  // Test 1: Bot.sannysoft.com
  console.log(chalk.cyan('\n=== Test 1: Bot Detection Tests ==='));
  const sannysoftResults = await testSite(
    'https://bot.sannysoft.com',
    'Sannysoft Bot Test',
    {
      evaluate: () => {
        const getResult = (id) => {
          const elem = document.querySelector(`#${id}`);
          return elem?.textContent?.trim() || 'not found';
        };

        const results = {
          userAgent: getResult('user-agent-result'),
          webdriver: getResult('webdriver-result'),
          chrome: getResult('chrome-result'),
          permissions: getResult('permissions-result'),
          pluginsLength: getResult('plugins-length-result'),
          languages: getResult('languages-result'),
          webglVendor: getResult('webgl-vendor-result'),
          screenConsistent: getResult('screen-consistent-result')
        };

        // Count passed tests
        let passed = 0;
        let failed = 0;
        for (const [key, value] of Object.entries(results)) {
          if (value.includes('passed') || (key === 'pluginsLength' && value !== '0')) {
            passed++;
          } else if (value.includes('failed') || value === 'missing') {
            failed++;
          }
        }

        return { ...results, summary: { passed, failed } };
      }
    }
  );

  if (sannysoftResults.summary) {
    console.log(chalk.green(`✅ Passed: ${sannysoftResults.summary.passed}`));
    console.log(chalk.red(`❌ Failed: ${sannysoftResults.summary.failed}`));
    console.log('\nDetailed Results:');
    for (const [key, value] of Object.entries(sannysoftResults)) {
      if (key !== 'summary') {
        const icon = value.includes('passed') || (key === 'pluginsLength' && value !== '0') ? '✅' : '❌';
        console.log(`  ${icon} ${key}: ${value}`);
      }
    }
  }

  // Test 2: Are You Headless
  console.log(chalk.cyan('\n=== Test 2: Headless Detection ==='));
  const headlessResults = await testSite(
    'https://arh.antoinevastel.com/bots/areyouheadless',
    'Are You Headless',
    {
      headless: true, // Test in headless mode
      evaluate: () => {
        const resultElem = document.querySelector('.result');
        const testsElem = document.querySelector('.tests');
        return {
          result: resultElem?.textContent?.trim() || 'not found',
          tests: testsElem?.textContent?.trim() || 'not found'
        };
      }
    }
  );

  if (headlessResults.result) {
    const isBot = headlessResults.result.toLowerCase().includes('bot') ||
                  headlessResults.result.toLowerCase().includes('headless');
    console.log(isBot ? chalk.red(`❌ Detected as: ${headlessResults.result}`) :
                       chalk.green(`✅ Result: ${headlessResults.result}`));
  }

  // Test 3: Fingerprint test
  console.log(chalk.cyan('\n=== Test 3: Browser Fingerprinting ==='));
  const fingerprintResults = await testSite(
    'https://pixelscan.net',
    'PixelScan Fingerprint',
    {
      waitTime: 5000,
      evaluate: () => {
        // Look for consistency score or bot indicators
        const scoreElem = document.querySelector('.score, .consistency-score');
        const botElem = document.querySelector('.bot-detected, .automation-detected');
        return {
          score: scoreElem?.textContent?.trim() || 'not found',
          botDetected: !!botElem
        };
      }
    }
  );

  if (fingerprintResults.botDetected) {
    console.log(chalk.red('❌ Bot/Automation detected'));
  } else {
    console.log(chalk.green('✅ No bot detection indicators found'));
  }

  // Test 4: Cloudflare challenge handling
  console.log(chalk.cyan('\n=== Test 4: Cloudflare Navigation ==='));
  const cfResults = await testSite(
    'https://www.cloudflare.com',
    'Cloudflare',
    {
      waitTime: 2000,
      evaluate: () => {
        // Check if we successfully loaded the page
        const title = document.title;
        const hasCfChallenge = !!document.querySelector('.cf-browser-verification, #cf-content');
        return {
          title,
          challengeDetected: hasCfChallenge,
          url: window.location.href
        };
      }
    }
  );

  if (cfResults.challengeDetected) {
    console.log(chalk.yellow('⚠️  Cloudflare challenge detected'));
  } else {
    console.log(chalk.green('✅ Successfully loaded without challenge'));
  }

  console.log(chalk.blue('\n🏁 Bot Detection Tests Complete!\n'));

  // Summary
  console.log(chalk.cyan('Summary:'));
  console.log('- Stealth mode helps bypass basic bot detection');
  console.log('- Some advanced fingerprinting may still detect automation');
  console.log('- Results vary based on IP reputation and other factors');
  console.log('- For production use, consider residential proxies');
}

// Run the tests
runTests().catch(console.error);
