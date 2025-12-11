import type { RunnerContext } from "../core/context.js";
import { createLLMClient } from "../core/llmClient.js";
import { CandidateScorer } from "./candidateScoring.js";
import type { Page } from "playwright";

export interface ElementCandidate {
  selector: string;
  text: string;
  role?: string;
  name?: string;
  tagName: string;
  attributes: Record<string, any>;
  boundingBox?: { x: number; y: number; width: number; height: number };
  visible: boolean;
  enabled: boolean;
  confidence: number;
  isAccessibilityNode?: boolean;
  score?: number;
}

export interface ObserveResult {
  elements: Array<{
    elementId: string;
    description: string;
    selector?: string;
    confidence?: number;
  }>;
}

// Stop words to filter out when scoring
const STOPWORDS = new Set([
  "or", "the", "a", "an",
  "click", "type", "choose", "pick", "find"
]);

// Keywords that suggest specific element types
const ELEMENT_TYPE_KEYWORDS: Record<string, string[]> = {
  "input": ["field", "input", "textbox", "box"],
  "button": ["button", "submit", "btn"],
  "select": ["select", "dropdown", "picker", "combobox"],
  "textarea": ["textarea", "textbox", "multiline"],
  "a": ["link", "anchor"],
  "checkbox": ["checkbox", "check"],
  "radio": ["radio", "option"]
};

export interface ObserveOptions {
  requireVisible?: boolean;
  requireInteractive?: boolean;
  contextKeywords?: string[];
  confidenceThreshold?: number;
  maxCandidates?: number;
}

/**
 * Observe the page and find elements matching a description
 */
export async function observe(
  description: string,
  ctx: RunnerContext,
  options: ObserveOptions = {},
): Promise<string[]> {
  ctx.logger.info("Observing page for elements", { description, options });

  // Check negative cache first
  const negativeCacheKey = `NOT_FOUND:${ctx.page.url()}:${description}`;
  const cachedNotFound = await Promise.resolve(ctx.elementCache.get(negativeCacheKey));
  if (cachedNotFound && cachedNotFound.selector === "NOT_FOUND") {
    ctx.logger.info("Element previously not found (negative cache hit)", { description });
    return [];
  }

  // First try direct accessibility search
  const directCandidates = await findDirectCandidates(description, ctx);
  if (directCandidates.length > 0) {
    const scorer = new CandidateScorer(ctx.logger);
    const candidates = await scorer.scoreAndRankCandidates(
      ctx.page,
      directCandidates,
      {
        targetDescription: description,
        requireVisible: options.requireVisible ?? true,
        requireInteractive: options.requireInteractive ?? false,
        contextKeywords: options.contextKeywords || [],
      }
    );

    const best = scorer.selectBestCandidate(
      candidates,
      options.confidenceThreshold || 60
    );

    if (best) {
      ctx.logger.info("Found element via direct search", {
        description,
        selector: best.selector,
        score: best.score,
        reasons: best.reasons,
      });
      return [best.selector];
    }
  }

  // Fall back to LLM-based discovery
  const llm = createLLMClient();
  if (!llm) {
    ctx.logger.warn("LLM client not available, skipping LLM-based discovery");
  } else {
    ctx.logger.info("Using LLM-based element discovery", { description });

    // Get DOM candidates
    const domCandidates = await getDOMCandidates(
      ctx.page,
      options.requireVisible ?? true
    );

    if (domCandidates.length > 0) {
      // Score all candidates
      const scoredCandidates = domCandidates.map(candidate => ({
        ...candidate,
        score: scoreCandidate(candidate, description)
      }));

      // Sort by score
      scoredCandidates.sort((a, b) => (b.score || 0) - (a.score || 0));

      // Log top candidates for debugging
      // Found DOM candidates
      // Top scored candidates identified

      // Get top candidates with reasonable scores
      // Lower threshold and more candidates to give LLM more options
      const topCandidates = scoredCandidates.filter(c => (c.score || 0) > 0.2).slice(0, 20);

      if (topCandidates.length > 0) {
        const firstCandidate = topCandidates[0];
        if (firstCandidate) {
          ctx.logger.debug("Found candidates for LLM selection", {
            candidateCount: topCandidates.length,
            topScore: firstCandidate.score
          });

          // Log all candidates being sent to LLM for debugging
          // Candidates prepared for LLM selection

          // If we have a very high confidence match, use it directly
          // Only skip LLM for really obvious matches (like exact text/aria-label matches)
          if ((firstCandidate.score || 0) >= 2.0) {  // High threshold for exact matches
            ctx.logger.info("High confidence match found without LLM", {
              selector: firstCandidate.selector,
              score: firstCandidate.score,
              text: firstCandidate.text
            });
            // Using high confidence match directly
            return [firstCandidate.selector];
          }

          // Otherwise, let LLM choose
          try {
            const llmChoice = await llm.chooseElement(topCandidates, description);
            if (llmChoice !== null && llmChoice >= 0 && llmChoice < topCandidates.length) {
              const chosen = topCandidates[llmChoice];
              if (chosen) {
                ctx.logger.info("LLM selected element", {
                  description,
                  selector: chosen.selector,
                  score: chosen.score,
                  llmIndex: llmChoice
                });
                return [chosen.selector];
              }
            } else {
              // LLM returned invalid choice, log it
              ctx.logger.warn("LLM returned invalid choice", {
                llmChoice,
                candidateCount: topCandidates.length
              });
            }
          } catch (error) {
            ctx.logger.error("LLM element selection failed", { error });
          }

          // Fallback: Use the highest scored element if LLM fails
          ctx.logger.info("Falling back to highest scored element", {
            selector: firstCandidate.selector,
            score: firstCandidate.score
          });
          return [firstCandidate.selector];
        }
      }
    }
  }

  // Try fallback text search
  const fallbackSelectors = await findFallbackSelectors(description, ctx);

  if (fallbackSelectors.length === 0) {
    // No elements found - add to negative cache
    ctx.elementCache.set(negativeCacheKey, "NOT_FOUND", {
      selector: "NOT_FOUND",
      isNotFound: true,
      timestamp: Date.now(),
    });
    ctx.logger.info("No elements found", { description });
  }

  return fallbackSelectors;
}

/**
 * Find elements using direct search methods
 */
async function findDirectCandidates(
  description: string,
  ctx: RunnerContext
): Promise<string[]> {
  const candidates: string[] = [];

  // Try common patterns
  const patterns = [
    // Exact text
    `text="${description}"`,
    `*:has-text("${description}")`,
    // Aria labels
    `[aria-label="${description}"]`,
    `[aria-label*="${description}"]`,
    // Placeholders
    `[placeholder="${description}"]`,
    `[placeholder*="${description}"]`,
    // Titles
    `[title="${description}"]`,
    `[title*="${description}"]`,
    // Button/link text
    `button:has-text("${description}")`,
    `a:has-text("${description}")`,
    // Data-testid
    `[data-testid="${description}"]`,
    `[data-testid*="${description}"]`,
    // Any element with exact text (for cases like the "Art" span)
    `span:has-text("${description}")`,
    `div:has-text("${description}")`,
  ];

  for (const pattern of patterns) {
    try {
      const elements = await ctx.page.$$(pattern);
      if (elements.length > 0) {
        candidates.push(pattern);
      }
    } catch {
      // Invalid selector, skip
    }
  }

  return candidates;
}


/**
 * Find elements using fallback methods
 */
async function findFallbackSelectors(
  description: string,
  ctx: RunnerContext
): Promise<string[]> {
  const selectors: string[] = [];

  // Try fuzzy text matching
  const words = description.toLowerCase().split(/\s+/);
  for (const word of words) {
    if (word.length < 3) continue;

    const fuzzySelectors = [
      `*:has-text("${word}")`,
      `[aria-label*="${word}"]`,
      `[placeholder*="${word}"]`,
    ];

    for (const selector of fuzzySelectors) {
      try {
        const elements = await ctx.page.$$(selector);
        if (elements.length > 0 && elements.length < 10) {
          selectors.push(selector);
        }
      } catch {
        // Invalid selector, skip
      }
    }
  }

  return selectors;
}

/**
 * Convert XPath to CSS selector
 */
// Unused function - commented out to fix build
/*
async function xpathToCss(ctx: RunnerContext, xpath: string): Promise<string | null> {
  try {
    // Simple XPath to CSS conversions
    if (xpath.includes('@role=')) {
      const roleMatch = xpath.match(/@role="([^"]+)"/);
      if (roleMatch) {
        return `[role="${roleMatch[1]}"]`;
      }
    }

    if (xpath.includes('@aria-label=')) {
      const labelMatch = xpath.match(/@aria-label="([^"]+)"/);
      if (labelMatch) {
        return `[aria-label="${labelMatch[1]}"]`;
      }
    }

    // For complex XPaths, evaluate and try to build selector
    const elements = await ctx.page.$$(`xpath=${xpath}`);
    if (elements.length > 0) {
      const element = elements[0];
      if (element) {
        // Try to get a unique selector
        const selector = await element.evaluate((el: Element) => {
          if (el.id) return `#${el.id}`;
          if (el.className && typeof el.className === 'string') {
            const classes = el.className.split(" ").filter(Boolean);
            if (classes.length > 0) {
              return `.${classes.join(".")}`;
            }
          }
          return null;
        });
        return selector;
      }
    }
  } catch (error) {
    ctx.logger.debug("Failed to convert XPath to CSS", { xpath, error });
  }

  return null;
}
*/

/**
 * Get DOM-based element candidates
 */
async function getDOMCandidates(page: Page, requireVisible: boolean): Promise<ElementCandidate[]> {
  const candidates = await page.evaluate((requireVisible) => {
    const results: any[] = [];
    const seen = new Set<Element>();

    // Get all potentially interactive elements
    const selectors = [
      'button', 'a', 'input', 'select', 'textarea',  // Put button first for priority
      '[role="button"]', '[role="link"]', '[role="checkbox"]',
      '[role="radio"]', '[role="textbox"]', '[role="combobox"]',
      '[onclick]', '[tabindex]',
      'input[type="submit"]', 'input[type="button"]',  // Explicitly include button-type inputs
      'form',  // Include forms but they should be penalized in scoring
      '[data-testid]',  // Include any element with data-testid
      'span[onclick]', 'div[onclick]',  // Include clickable spans/divs
      'label'  // Include labels as they're often interactive
    ];

    selectors.forEach(selector => {
      document.querySelectorAll(selector).forEach((el: any) => {
        if (seen.has(el)) return;
        seen.add(el);

        // Skip forms if we already have their button children
        if (el.tagName.toLowerCase() === 'form') {
          // Check if any button children are already in our results
          const buttons = el.querySelectorAll('button, input[type="submit"], input[type="button"]');
          if (buttons.length > 0) {
            // We'll get the buttons directly, skip the form
            return;
          }
        }

        // Check visibility
        if (requireVisible && el.offsetParent === null) return;

        const rect = el.getBoundingClientRect();
        const text = el.textContent?.trim() || '';
        const ariaLabel = el.getAttribute('aria-label') || '';
        const placeholder = el.placeholder || '';
        const value = el.value || '';

        // Build a better selector - prioritize unique identifiers
        let selector = '';
        if (el.id) {
          selector = `#${el.id}`;
        } else if (el.getAttribute('data-testid')) {
          selector = `[data-testid="${el.getAttribute('data-testid')}"]`;
        } else if (el.name && ['input', 'textarea', 'select'].includes(el.tagName.toLowerCase())) {
          selector = `${el.tagName.toLowerCase()}[name="${el.name}"]`;
        } else if (ariaLabel) {
          selector = `[aria-label="${ariaLabel}"]`;
        } else if (placeholder) {
          selector = `[placeholder="${placeholder}"]`;
        } else if (el.className) {
          // Filter out classes with special characters to avoid invalid selectors
          const validClasses = el.className.split(' ')
            .filter((cls: string) => cls && !/[\[\]:!&@()]/.test(cls));
          if (validClasses.length > 0) {
            // For input elements, include the tag name in the selector
            const tagName = el.tagName.toLowerCase();
            if (['input', 'textarea', 'select'].includes(tagName)) {
              selector = `${tagName}.${validClasses[0]}`;
            } else {
              selector = `.${validClasses[0]}`;
            }
          } else {
            selector = el.tagName.toLowerCase();
          }
        } else {
          selector = el.tagName.toLowerCase();
        }

        // Build candidate
        results.push({
          selector: selector,
          text: text.substring(0, 100),
          role: el.getAttribute('role') || el.tagName.toLowerCase(),
          name: ariaLabel || placeholder || text,
          tagName: el.tagName.toLowerCase(),
          attributes: {
            id: el.id,
            class: el.className,
            type: el.type,
            name: el.name,
            href: el.href,
            'aria-label': ariaLabel,
            placeholder: placeholder,
            value: value,
            'data-testid': el.getAttribute('data-testid')  // Make sure we capture data-testid
          },
          boundingBox: {
            x: rect.x,
            y: rect.y,
            width: rect.width,
            height: rect.height
          },
          visible: el.offsetParent !== null,
          enabled: !el.disabled,
          confidence: 0.5 // Base confidence
        });
      });
    });

    return results;
  }, requireVisible);

  return candidates;
}

/**
 * Score a candidate against the target description
 */
function scoreCandidate(candidate: ElementCandidate, description: string): number {
  let score = 0;  // Start with 0, not 0.5
  const scoreBreakdown: string[] = [];

  // Normalize strings for comparison
  const descLower = description.toLowerCase();
  const descTokens = tokenize(descLower);

  const candidateText = [
    candidate.text,
    candidate.name,
    candidate.attributes['aria-label'],
    candidate.attributes['placeholder'],
    candidate.attributes['id'],
    candidate.attributes['name']
  ].filter(Boolean).join(' ').toLowerCase();

  const candidateTokens = tokenize(candidateText);

  // Log all candidates when searching for short text
  if (descLower.length <= 5) {
    // Evaluating candidate for short text
    // Element details logged
  }

  // 1. Token overlap score - Make this more significant
  const overlap = descTokens.filter(token => candidateTokens.includes(token)).length;
  const overlapRatio = overlap / Math.max(descTokens.length, 1);

  // No overlap = no match (for most cases)
  if (overlap === 0) {
    // Special case: if description is just "link" or "button", allow tagName match
    if (descTokens.length === 1 && (descTokens[0] === 'link' || descTokens[0] === 'button')) {
      // Continue processing
    } else {
      scoreBreakdown.push(`no-overlap: 0.00`);
      return 0; // No relevance at all
    }
  }

  // Exponential scoring for overlap to heavily favor complete matches
  const overlapScore = Math.pow(overlapRatio, 0.5) * 0.8;  // More weight on overlap
  score += overlapScore;
  if (overlapScore > 0) {
    scoreBreakdown.push(`overlap: +${overlapScore.toFixed(2)} (${overlap}/${descTokens.length} tokens)`);
  }

  // 1a. Exact match bonuses - prioritize exact matches
  const ariaLabel = candidate.attributes['aria-label']?.toLowerCase() || '';
  const textLower = candidate.text?.toLowerCase() || '';
  const placeholderLower = candidate.attributes['placeholder']?.toLowerCase() || '';

  // CRITICAL: Give massive bonus for exact text matches, regardless of element type
  // This is especially important for finding elements by their visible text
  if (textLower && textLower === descLower) {
    score += 2.0; // Very strong bonus for exact text match
    scoreBreakdown.push(`exact-text: +2.00`);

    // Log exact matches for debugging
    // Found exact text match

    // SUPER BONUS: Exact text match on a button element when looking for a button
    if (descLower.includes('button') && candidate.tagName === 'button') {
      score += 0.8; // Additional bonus for being the right element type
      scoreBreakdown.push(`exact-text-on-button: +0.80`);
    }
  } else if (ariaLabel && ariaLabel === descLower) {
    score += 1.8; // Very strong bonus for exact aria-label match
    scoreBreakdown.push(`exact-aria-label: +1.80`);
  } else if (placeholderLower && placeholderLower === descLower) {
    score += 1.6; // Strong bonus for exact placeholder match
    scoreBreakdown.push(`exact-placeholder: +1.60`);
  }

  // Check for exact match in data-testid
  const dataTestId = candidate.attributes['data-testid']?.toLowerCase() || '';
  if (dataTestId && dataTestId === descLower) {
    score += 1.7; // Strong bonus for exact data-testid match
    scoreBreakdown.push(`exact-data-testid: +1.70`);
  }

  // 1b. Partial text matches - check if the element text starts with or contains important tokens
  if (textLower && overlap > 0) {
    // Check if text starts with any description token
    for (const token of descTokens) {
      if (textLower.startsWith(token)) {
        score += 0.3;
        scoreBreakdown.push(`text-starts-with: +0.30 (${token})`);
        break;
      }
    }

    // Basic text matching bonus for buttons
    if (descLower.includes('button') && candidate.tagName === 'button' && overlap > 0) {
      score += 0.3;
      scoreBreakdown.push(`button-text-match: +0.30`);
    }
  }

  // 1c. ID match bonus - reduced and more selective
  if (candidate.attributes['id']) {
    const idLower = candidate.attributes['id'].toLowerCase();
    // Only give bonus if the ID exactly matches a description token or the whole ID is very similar
    if (idLower === descLower) {
      score += 0.4; // Good bonus for exact ID match
      scoreBreakdown.push(`exact-id: +0.40 (#${candidate.attributes['id']})`);
    } else if (descTokens.some(token => idLower === token)) {
      score += 0.2; // Modest bonus for ID matching a complete token
      scoreBreakdown.push(`id-token-match: +0.20 (#${candidate.attributes['id']})`);
    }
    // No points for partial ID matches - they cause too many false positives
  }

  // 2. Basic element type bonus
  const tagLower = candidate.tagName.toLowerCase();
  const roleLower = candidate.role?.toLowerCase() || '';

  if (descLower.includes('button') && (tagLower === 'button' || roleLower === 'button')) {
    score += 0.3;
    scoreBreakdown.push(`element-type: +0.30 (button)`);
  } else if (descLower.includes('link') && (tagLower === 'a' || roleLower === 'link')) {
    score += 0.2;
    scoreBreakdown.push(`element-type: +0.20 (link)`);
  } else if (descLower.includes('input') && (tagLower === 'input' || tagLower === 'textarea')) {
    score += 0.2;
    scoreBreakdown.push(`element-type: +0.20 (input)`);
  }

  // Basic penalty for wrong element types
  if (descLower.includes('button') && candidate.tagName === 'form') {
    score -= 0.5; // Moderate penalty for forms when looking for buttons
    scoreBreakdown.push(`element-mismatch: -0.50 (form when looking for button)`);
  }

  // 3. Exact substring match bonus - increase weight
  if (candidateText.includes(descLower)) {
    score += 0.5;
    scoreBreakdown.push(`exact-substring: +0.50`);
  }

  // 4. Accessibility node bonus - reduce weight
  if (candidate.isAccessibilityNode) {
    score += 0.05;
    scoreBreakdown.push(`a11y: +0.05`);
  }

  // 5. Visibility/enabled bonus - reduce weight
  if (candidate.visible && candidate.enabled) {
    score += 0.05;
    scoreBreakdown.push(`visible: +0.05`);
  }

  // 5b. Placeholder text matching - strong signal for input fields
  if (candidate.attributes['placeholder']) {
    const placeholderLower = candidate.attributes['placeholder'].toLowerCase();
    const placeholderWords = placeholderLower.split(/\s+/);
    const placeholderOverlap = descTokens.filter(token =>
      placeholderWords.includes(token) || placeholderLower.includes(token)
    ).length;

    if (placeholderOverlap > 0) {
      const placeholderBonus = Math.min(placeholderOverlap * 0.4, 0.8);
      score += placeholderBonus;
      scoreBreakdown.push(`placeholder-match: +${placeholderBonus.toFixed(2)} ("${candidate.attributes['placeholder']}")`);
    }
  }

  // 6. Element type preference based on description keywords
  const tagName = candidate.tagName.toLowerCase();

  // Strong preference for actual input elements when description contains input-related keywords
  const inputKeywords = ["input", "field", "textbox", "box", "textarea", "message"];
  const isInputRelated = inputKeywords.some(keyword => descLower.includes(keyword));
  const isTextInput = ["input", "textarea"].includes(tagName);
  const isSelectElement = tagName === "select";

  if (isInputRelated && isTextInput) {
    // Massive boost for actual text input elements when looking for input fields
    score += 0.6;
    scoreBreakdown.push(`element-type: +0.60 (actual ${tagName} for input-related search)`);
  } else if (isInputRelated && isSelectElement) {
    // Penalize select elements when looking for input fields (unless "dropdown" or "select" is mentioned)
    const selectKeywords = ["dropdown", "select", "picker", "chooser", "option"];
    if (!selectKeywords.some(keyword => descLower.includes(keyword))) {
      score -= 0.4;
      scoreBreakdown.push(`element-type: -0.40 (select element but not looking for dropdown)`);
    }
  } else if (isInputRelated && !isTextInput && !isSelectElement) {
    // Penalize non-input elements when looking for input fields
    score -= 0.3;
    scoreBreakdown.push(`element-type: -0.30 (${tagName} is not an input element)`);
  }

  // Element type matching - only when explicitly mentioned
  // Don't give automatic bonuses just for being a certain element type
  for (const [elementType, keywords] of Object.entries(ELEMENT_TYPE_KEYWORDS)) {
    if (keywords.some(keyword => descLower.includes(keyword))) {
      if (tagName === elementType ||
          (elementType === "checkbox" && tagName === "input" && candidate.attributes['type'] === "checkbox") ||
          (elementType === "radio" && tagName === "input" && candidate.attributes['type'] === "radio")) {
        score += 0.15;  // Reduced from 0.35
        scoreBreakdown.push(`element-type: +0.15 (${elementType} matches description)`);
        break;
      } else if (tagName === "input" && keywords.includes("field")) {
        // Generic input gets partial credit for "field"
        score += 0.1;  // Reduced from 0.25
        scoreBreakdown.push(`element-type: +0.10 (input for field)`);
        break;
      }
    }
  }

  // 7. Penalize overly broad selectors
  if (candidate.selector.startsWith("*:") || candidate.selector === "html" || candidate.selector === "body") {
    score -= 0.2;
    scoreBreakdown.push(`broad-selector: -0.20`);
  }

  // Log detailed scoring for debugging
  // Always log when looking for buttons to debug form vs button issue
  if (score > 0.6 || descLower.includes('button') ||
      (descTokens.includes('submit') && candidate.role === 'button') ||
      (descLower.includes('field') && candidate.tagName === 'input')) {
    // Score calculated for candidate
  }

  // Cap at 3.0 to allow for better differentiation with new scoring
  return Math.min(score, 3.0);
}

/**
 * Tokenize and filter stop words
 */
function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/\s+/)
    .filter(token => token.length > 1 && !STOPWORDS.has(token));  // Changed from > 2 to > 1 to include short words like "Art"
}

/**
 * Legacy wrapper for backward compatibility with RunnerContext
 */
export async function observeWithContext(
  description: string,
  ctx: any, // RunnerContext type from core
  options: ObserveOptions = {}
): Promise<string[]> {
  return observe(description, ctx, options);
}

/**
 * Legacy observe handler for backward compatibility
 */
export const observeHandler = { observe };
