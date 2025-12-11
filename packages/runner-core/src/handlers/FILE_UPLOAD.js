// file-upload-handler.js
import fs   from 'fs';
import path from 'path';
import { findElement, isElementVisible } from './element-selector-utilities.js'; // 👈 reuse!


export const command = 'FILE_UPLOAD';
function resolve(text, vars) {
  return text.replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] || '');
}
export async function handler(cmd, ctx) {
  const { waitForProcessing = false } = cmd;
  const resolvedSelector = resolve(cmd.selector, ctx.vars);

  /* -------------------------------------------------------------------- *
   * 1. Locate *something* matching the selector grammar you support
   * -------------------------------------------------------------------- */
  const result = await findElement(ctx.page, resolvedSelector, cmd.cache, {
    timeout: 5_000,
    waitForSelector: false,
    log: console.log,
  });

  if (!result.found) {
    return ctx.createErrorResponse(
      cmd,
      'element_not_found',
      `File-upload element not found: ${resolvedSelector}`,
      { selector: cmd.selector, resolvedSelector }
    );
  }

  let handle = result.element; // could be <input>, <label>, <button>… anything

  /* -------------------------------------------------------------------- *
   * 2. Resolve that handle → the actual <input type="file"> element
   * -------------------------------------------------------------------- */
  async function asFileInput(el) {
    const tag  = await el.evaluate(e => e.tagName.toLowerCase());
    const type = tag === 'input' ? await el.evaluate(e => e.type) : undefined;
    return tag === 'input' && type === 'file' ? el : null;
  }
  // a. It might already *be* a file input
  console.log('debug', 'Checking if element is already a file input', {
    tagName: await handle.evaluate(e => e.tagName.toLowerCase()),
    type: await handle.evaluate(e => e.type || 'none')
  });
  let fileInput = await asFileInput(handle);

  console.log('debug', 'Full element HTML:', await handle.evaluate(e => e.outerHTML));
  // b. If not, look *inside* for one
  if (!fileInput) {
    console.log('debug', 'Looking for file input inside the element');
    fileInput = await handle.$('input[type=file]');
    if (fileInput) {
      console.log('debug', 'Found file input inside element');
    }
  }

  // c. If still nothing, see whether the handle is a <label for="id">
  if (!fileInput) {
    console.log('debug', 'Checking if element is a label with "for" attribute');
    const forId = await handle.evaluate(el => el.getAttribute?.('for'));
    console.log('debug', 'Label for attribute', { forId });
    if (forId) {
      fileInput = await ctx.page.$(`#${CSS.escape(forId)}`);
      if (fileInput) {
        const isFileInput = await asFileInput(fileInput);
        console.log('debug', 'Found element by ID from label', {
          isFileInput: !!isFileInput,
          tagName: await fileInput.evaluate(e => e.tagName.toLowerCase()),
          type: await fileInput.evaluate(e => e.type || 'none')
        });
        if (!isFileInput) fileInput = null;
      }
    }
  }

  if (!fileInput) {
    console.log('warn', 'No file input found', {
      selector: cmd.selector,
      resolvedSelector,
      elementTagName: await handle.evaluate(e => e.tagName.toLowerCase())
    });
    return ctx.createErrorResponse(
      cmd,
      'file_input_not_found',
      `Selector matched an element, but no <input type=file> found beneath/linked to it`
    );
  }

  /* -------------------------------------------------------------------- *
   * 3. Build absolute paths for the requested fixture files
   * -------------------------------------------------------------------- */
  const TEST_FILES_DIR  = process.env.TEST_FILES_DIR;
  const TEST_FILES_META = process.env.TEST_FILES ? JSON.parse(process.env.TEST_FILES) : [];

  if (!TEST_FILES_DIR || !TEST_FILES_META.length)
    return ctx.createErrorResponse(
      cmd,
      'no_test_files',
      'No test files provisioned – make sure TEST_FILES_DIR and TEST_FILES env vars are set'
    );

  if (!Array.isArray(cmd.files) || cmd.files.length === 0)
    return ctx.createErrorResponse(cmd, 'no_files', 'No files specified for upload');

  const filePaths = cmd.files.map(id => {
    const info = TEST_FILES_META.find(f => f.id === id);
    if (!info) throw new Error(`Fixture with id=${id} not found`);
    const abs = path.join(TEST_FILES_DIR, info.filename);
    if (!fs.existsSync(abs)) throw new Error(`Missing provisioned file ${abs}`);
    return abs;
  });

  /* -------------------------------------------------------------------- *
   * 4. Do the upload
   * -------------------------------------------------------------------- */
  await fileInput.uploadFile(...filePaths);
  console.log('info', `FILE_UPLOAD: uploaded ${filePaths.length} file(s)`);

  /* -------------------------------------------------------------------- *
   * 5. Optionally wait until any client-side processing finishes
   * -------------------------------------------------------------------- */
  if (waitForProcessing) {
    // crude but generic: wait for progress bars to disappear OR success flag to appear
    await Promise.race([
      ctx.page.waitForSelector('.progress,[role=progressbar],.uploading', { hidden: true,  timeout: 30_000 }),
      ctx.page.waitForSelector('.upload-complete,.success,.uploaded',      { visible: true, timeout: 30_000 }),
      ctx.page.waitForTimeout(5_000),
    ]).catch(() => {});  // ignore if nothing shows up
  }

  return { id: cmd.id, actionId: cmd.id, status: 'passed' };
}
