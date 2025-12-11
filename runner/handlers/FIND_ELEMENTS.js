import { getElementInfo } from './element-selector-utilities.js';

export const command = 'FIND_ELEMENTS';

export async function handler(cmd, ctx) {
  try {
    ctx.log('info', 'Finding elements by pattern', { pattern: cmd.pattern });
    console.log('Finding elements by pattern', { pattern: cmd.pattern });

    const pattern = cmd.pattern || '';
    if (!pattern) {
      throw new Error('Pattern is required');
    }

    // Get all candidate elements with scoring
    const debugInfo = await ctx.page.evaluate((searchPattern) => {
      const lowerPattern = searchPattern.toLowerCase();
      const allElements = Array.from(document.querySelectorAll('*'));
      const scoredElements = [];

      // Debug counters
      let debugStats = {
        totalElements: allElements.length,
        invisibleElements: 0,
        scriptStyleElements: 0,
        zeroScoreElements: 0,
        scoredElements: 0,
        pattern: searchPattern,
        sampleTexts: []
      };

      // Helper to safely get text content
      const getText = (el) => {
        try {
          return (el.textContent || '').trim().toLowerCase();
        } catch (e) {
          return '';
        }
      };

      // Helper to get label text for an element
      const getLabelText = (el) => {
        // Check if element has ID and matching label
        if (el.id) {
          const label = document.querySelector(`label[for="${el.id}"]`);
          if (label) return getText(label);
        }

        // Check if element is inside a label
        let parent = el.parentElement;
        while (parent) {
          if (parent.tagName === 'LABEL') return getText(parent);
          parent = parent.parentElement;
        }

        return '';
      };

      // Score each element
      for (const el of allElements) {
        // Skip invisible elements
        const style = window.getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden' ||
            style.opacity === '0' || el.offsetWidth === 0 || el.offsetHeight === 0) {
          debugStats.invisibleElements++;
          continue;
        }

        // Skip script/style/meta elements
        if (['SCRIPT', 'STYLE', 'META', 'HEAD'].includes(el.tagName)) {
          debugStats.scriptStyleElements++;
          continue;
        }

        let score = 0;
        const text = getText(el);
        const labelText = getLabelText(el);

        // Collect sample texts for debugging (first 10 elements with text)
        if (debugStats.sampleTexts.length < 10 && text) {
          debugStats.sampleTexts.push({
            tag: el.tagName,
            text: text.substring(0, 50),
            labelText: labelText.substring(0, 50),
            ariaLabel: el.getAttribute('aria-label') || ''
          });
        }

        // Score based on various attributes
        if (text.includes(lowerPattern)) score += 3;
        if (labelText.includes(lowerPattern)) score += 5;
        if ((el.getAttribute('aria-label') || '').toLowerCase().includes(lowerPattern)) score += 5;
        if ((el.getAttribute('data-testid') || '').toLowerCase().includes(lowerPattern)) score += 4;
        if ((el.placeholder || '').toLowerCase().includes(lowerPattern)) score += 5;
        if ((el.name || '').toLowerCase().includes(lowerPattern)) score += 3;
        if ((el.id || '').toLowerCase().includes(lowerPattern)) score += 3;
        if ((el.title || '').toLowerCase().includes(lowerPattern)) score += 2;
        if ((el.alt || '').toLowerCase().includes(lowerPattern)) score += 2;

        // Type-specific scoring
        const tokens = lowerPattern.split(/\s+/);
        for (const token of tokens) {
          if (token === 'button' && el.tagName === 'BUTTON') score += 3;
          if (token === 'input' && el.tagName === 'INPUT') score += 3;
          if (token === 'link' && el.tagName === 'A') score += 3;
          if (token === 'email' && el.type === 'email') score += 5;
          if (token === 'password' && el.type === 'password') score += 5;
          if (token === 'submit' && (el.type === 'submit' || el.tagName === 'BUTTON')) score += 3;
        }

        if (score > 0) {
          debugStats.scoredElements++;
          scoredElements.push({ element: el, score });
        } else {
          debugStats.zeroScoreElements++;
        }
      }

      // Sort by score and take top 5
      scoredElements.sort((a, b) => b.score - a.score);
      const topElements = scoredElements.slice(0, 5);

      // Build result with all needed metadata
      const candidates = topElements.map(({ element: el, score }) => {
        const rect = el.getBoundingClientRect();
        const attributes = {};

        // Collect all attributes
        for (const attr of el.attributes) {
          attributes[attr.name] = attr.value;
        }

        // Add special attributes
        attributes['__tagName'] = el.tagName.toLowerCase();
        attributes['__text'] = (el.textContent || '').trim();

        // Compute element states
        const states = {
          visible: true,
          enabled: !el.disabled,
          editable: ['INPUT', 'TEXTAREA'].includes(el.tagName) && !el.readOnly,
          checked: el.checked || false,
          selected: el.selected || false
        };
        attributes['__states'] = JSON.stringify(states);

        // Generate primary selector
        let selector = el.tagName.toLowerCase();
        if (el.id) {
          selector = `#${el.id}`;
        } else if (attributes['data-testid']) {
          selector = `[data-testid="${attributes['data-testid']}"]`;
        } else if (el.name) {
          selector = `${el.tagName.toLowerCase()}[name="${el.name}"]`;
        } else if (el.className) {
          const classes = el.className.split(' ').filter(c => c.trim() && !c.includes(':'));
          if (classes.length > 0) {
            selector = `${el.tagName.toLowerCase()}.${classes[0]}`;
          }
        }

        // Generate alternative selectors
        const alternativeSelectors = [];
        if (attributes['aria-label']) {
          alternativeSelectors.push(`[aria-label="${attributes['aria-label']}"]`);
        }
        if (el.type && el.tagName === 'INPUT') {
          alternativeSelectors.push(`input[type="${el.type}"]`);
        }

        // Calculate confidence based on score
        const confidence = Math.min(0.95, score / 10);

        return {
          selector,
          alternativeSelectors,
          confidence,
          description: searchPattern,
          attributes,
          boundingBox: {
            x: rect.x,
            y: rect.y,
            width: rect.width,
            height: rect.height
          },
          // Include label text for better context
          labelText: getLabelText(el) || undefined,
          naturalLanguageDescription: `${el.tagName.toLowerCase()} element${attributes['__text'] ? ' with text "' + attributes['__text'].substring(0, 30) + '"' : ''}${attributes['aria-label'] ? ' labeled "' + attributes['aria-label'] + '"' : ''}`
        };
      });

      // Return both candidates and debug stats
      return {
        candidates,
        debugStats
      };
    }, pattern);

    // Extract candidates and debug info
    const candidates = debugInfo.candidates || [];
    const stats = debugInfo.debugStats || {};

    ctx.log('info', `Found ${candidates.length} candidates for pattern: ${pattern}`);
    console.log(`Found ${candidates.length} candidates for pattern: ${pattern}`);

    // Log debug statistics
    ctx.log('info', 'FIND_ELEMENTS debug stats:', {
      pattern: pattern,
      totalElements: stats.totalElements,
      invisibleElements: stats.invisibleElements,
      scriptStyleElements: stats.scriptStyleElements,
      zeroScoreElements: stats.zeroScoreElements,
      scoredElements: stats.scoredElements,
      candidatesReturned: candidates.length
    });
    console.log('FIND_ELEMENTS debug stats:', {
      pattern: pattern,
      totalElements: stats.totalElements,
      invisibleElements: stats.invisibleElements,
      scriptStyleElements: stats.scriptStyleElements,
      zeroScoreElements: stats.zeroScoreElements,
      scoredElements: stats.scoredElements,
      candidatesReturned: candidates.length
    });

    // Log sample texts if no elements found
    if (candidates.length === 0 && stats.sampleTexts && stats.sampleTexts.length > 0) {
      ctx.log('info', 'Sample element texts from page:', stats.sampleTexts);
      console.log('Sample element texts from page:', stats.sampleTexts);
    }

    // Send element candidates event
    ctx.wsSend(JSON.stringify({
      event: 'element_candidates',
      pattern,
      elements: candidates,
      timestamp: new Date().toISOString()
    }));

    return {
      id: cmd.id,
      actionId: cmd.id,
      status: 'passed',
      data: {
        found: candidates.length,
        element_candidates: {
          pattern,
          elements: candidates
        }
      }
    };
  } catch (err) {
    ctx.log('error', 'FIND_ELEMENTS failed', err);
    console.log('FIND_ELEMENTS failed', err);
    return {
      id: cmd.id,
      actionId: cmd.id,
      status: 'error',
      error: err.message
    };
  }
}
