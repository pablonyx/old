#!/usr/bin/env node
import { BrowserDriver } from './dist/core/browserDriver.js';

console.log('🧪 Testing stealth mode in Docker container...');
console.log('Environment:', {
  STEALTH_ENABLED: process.env.STEALTH_ENABLED,
  HEADLESS: process.env.HEADLESS,
  RES_PROXY: process.env.RES_PROXY || 'not set'
});

const driver = new BrowserDriver({
  headless: process.env.HEADLESS === 'true',
  viewport: { width: 1280, height: 720 }
});

try {
  console.log('\n🚀 Launching browser...');
  const page = await driver.launch();

  console.log('✅ Browser launched successfully');
  console.log('📍 Navigating to bot detection test...');

  await page.goto('https://bot.sannysoft.com');
  await page.waitForTimeout(2000);

  // Check WebDriver
  const webdriverPassed = await page.$eval('#webdriver-result', el => el.className.includes('passed'));
  console.log(`🔍 WebDriver detection: ${webdriverPassed ? '✅ PASSED' : '❌ FAILED'}`);

  // Check plugins
  const pluginsLength = await page.evaluate(() => navigator.plugins.length);
  console.log(`🔌 Plugins count: ${pluginsLength} ${pluginsLength > 0 ? '✅' : '❌'}`);

  // Check user agent
  const userAgent = await page.evaluate(() => navigator.userAgent);
  console.log(`🤖 User Agent: ${userAgent.substring(0, 50)}...`);

  console.log('\n✅ All tests completed successfully!');

} catch (error) {
  console.error('❌ Test failed:', error.message);
  process.exit(1);
} finally {
  await driver.close();
  process.exit(0);
}
