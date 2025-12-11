import { BrowserDriver } from './dist/core/browserDriver.js';
import { isBlocked, isPerplexityBlocked } from './dist/core/pageGuards.js';

console.log('Testing stealth mode implementation...');

const driver = new BrowserDriver({
  headless: false,
  viewport: { width: 1280, height: 720 }
});

try {
  console.log('Launching browser with stealth enabled...');
  const page = await driver.launch();

  // Test bot detection
  console.log('\nNavigating to bot detection test...');
  await page.goto('https://bot.sannysoft.com');
  await page.waitForTimeout(2000);

  // Check WebDriver detection
  const webdriverResult = await page.$eval('#webdriver-result', el => el.className);
  console.log(`WebDriver detection: ${webdriverResult.includes('passed') ? '✅ PASSED' : '❌ FAILED'}`);

  // Check plugins
  const pluginsLength = await page.evaluate(() => navigator.plugins.length);
  console.log(`Plugins length: ${pluginsLength} ${pluginsLength > 0 ? '✅' : '❌'}`);

  // Test human-like input if available
  if (page.humanType) {
    console.log('\nTesting human-like typing...');
    await page.goto('https://www.google.com');
    await page.humanType('input[name="q"]', 'Stealth mode test');
    console.log('✅ Human typing worked');
  }

  console.log('\n✅ All tests completed! Browser will stay open for 5 seconds...');
  await page.waitForTimeout(5000);

} catch (error) {
  console.error('Test failed:', error);
} finally {
  await driver.close();
  process.exit(0);
}
