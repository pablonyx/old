import type { Page } from "playwright";
import type { Logger } from "../core/context.js";

export interface ElementCandidate {
  selector: string;
  score: number;
  reasons: string[];
  attributes: {
    role?: string;
    text?: string;
    label?: string;
    placeholder?: string;
    visible?: boolean;
    interactive?: boolean;
    position?: { x: number; y: number };
    size?: { width: number; height: number };
  };
}

export interface ScoringCriteria {
  targetDescription: string;
  requireVisible?: boolean;
  requireInteractive?: boolean;
  preferredRoles?: string[];
  contextKeywords?: string[];
}

/**
 * Score and rank element candidates based on how well they match the description
 */
export class CandidateScorer {
  constructor(private readonly logger: Logger) {}

  /**
   * Score multiple candidates and return them sorted by score
   */
  async scoreAndRankCandidates(
    page: Page,
    selectors: string[],
    criteria: ScoringCriteria
  ): Promise<ElementCandidate[]> {
    const candidates: ElementCandidate[] = [];

    for (const selector of selectors) {
      try {
        const candidate = await this.scoreCandidate(page, selector, criteria);
        if (candidate.score > 0) {
          candidates.push(candidate);
        }
      } catch (error) {
        this.logger.debug("Failed to score candidate", { selector, error });
      }
    }

    // Sort by score descending
    return candidates.sort((a, b) => b.score - a.score);
  }

  /**
   * Score a single candidate
   */
  private async scoreCandidate(
    page: Page,
    selector: string,
    criteria: ScoringCriteria
  ): Promise<ElementCandidate> {
    const element = await page.$(selector);
    if (!element) {
      return this.createCandidate(selector, 0, ["Element not found"]);
    }

    let score = 0;
    const reasons: string[] = [];
    const attributes: ElementCandidate["attributes"] = {};

    // Get element properties
    const properties = await element.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      const styles = window.getComputedStyle(el);

      return {
        role: el.getAttribute("role") || el.tagName.toLowerCase(),
        text: el.textContent?.trim() || "",
        label: el.getAttribute("aria-label") || "",
        placeholder: (el as any).placeholder || "",
        title: el.getAttribute("title") || "",
        id: el.id || "",
        className: el.className || "",
        visible: rect.width > 0 && rect.height > 0 && styles.display !== "none" && styles.visibility !== "hidden",
        interactive: el.tagName.match(/^(BUTTON|A|INPUT|SELECT|TEXTAREA)$/i) !== null ||
                     el.getAttribute("role") === "button" ||
                     el.getAttribute("tabindex") !== null ||
                     styles.cursor === "pointer",
        position: { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 },
        size: { width: rect.width, height: rect.height },
        isDisabled: (el as HTMLInputElement).disabled || el.getAttribute("aria-disabled") === "true",
        isReadonly: (el as HTMLInputElement).readOnly || el.getAttribute("aria-readonly") === "true",
      };
    });

    // Copy properties to attributes
    Object.assign(attributes, properties);

    // Score based on visibility
    if (criteria.requireVisible && !properties.visible) {
      return this.createCandidate(selector, 0, ["Element is not visible"], attributes);
    }
    if (properties.visible) {
      score += 20;
      reasons.push("Element is visible");
    }

    // Score based on interactivity
    if (criteria.requireInteractive && !properties.interactive) {
      return this.createCandidate(selector, 0, ["Element is not interactive"], attributes);
    }
    if (properties.interactive) {
      score += 15;
      reasons.push("Element is interactive");
    }

    // Score based on role match
    if (criteria.preferredRoles?.includes(properties.role)) {
      score += 25;
      reasons.push(`Role matches preferred: ${properties.role}`);
    }

    // Add extra bonus for button elements when looking for buttons
    if (criteria.targetDescription.toLowerCase().includes('button') &&
        properties.role === 'button') {
      score += 20;
      reasons.push("Element is a button (matching description)");
    }

    // Score based on text content match
    const descWords = this.tokenize(criteria.targetDescription);
    const textWords = this.tokenize(properties.text);
    const labelWords = this.tokenize(properties.label);
    const placeholderWords = this.tokenize(properties.placeholder);
    const titleWords = this.tokenize(properties.title);

    // Exact matches get highest scores
    if (properties.text.toLowerCase() === criteria.targetDescription.toLowerCase()) {
      score += 50;
      reasons.push("Exact text match");
    } else if (properties.label.toLowerCase() === criteria.targetDescription.toLowerCase()) {
      score += 45;
      reasons.push("Exact label match");
    } else if (properties.placeholder.toLowerCase() === criteria.targetDescription.toLowerCase()) {
      score += 40;
      reasons.push("Exact placeholder match");
    }

    // Partial matches
    const textOverlap = this.calculateWordOverlap(descWords, textWords);
    const labelOverlap = this.calculateWordOverlap(descWords, labelWords);
    const placeholderOverlap = this.calculateWordOverlap(descWords, placeholderWords);
    const titleOverlap = this.calculateWordOverlap(descWords, titleWords);

    if (textOverlap > 0.5) {
      score += Math.round(30 * textOverlap);
      reasons.push(`Text matches ${Math.round(textOverlap * 100)}% of description`);
    }
    if (labelOverlap > 0.5) {
      score += Math.round(25 * labelOverlap);
      reasons.push(`Label matches ${Math.round(labelOverlap * 100)}% of description`);
    }
    if (placeholderOverlap > 0.5) {
      score += Math.round(20 * placeholderOverlap);
      reasons.push(`Placeholder matches ${Math.round(placeholderOverlap * 100)}% of description`);
    }
    if (titleOverlap > 0.5) {
      score += Math.round(15 * titleOverlap);
      reasons.push(`Title matches ${Math.round(titleOverlap * 100)}% of description`);
    }

    // Context keyword matching
    if (criteria.contextKeywords) {
      const allText = `${properties.text} ${properties.label} ${properties.placeholder} ${properties.title}`.toLowerCase();
      const matchedKeywords = criteria.contextKeywords.filter(kw =>
        allText.includes(kw.toLowerCase())
      );
      if (matchedKeywords.length > 0) {
        score += matchedKeywords.length * 5;
        reasons.push(`Matches context keywords: ${matchedKeywords.join(", ")}`);
      }
    }

    // Penalize disabled/readonly elements
    if (properties.isDisabled) {
      score -= 10;
      reasons.push("Element is disabled");
    }
    if (properties.isReadonly) {
      score -= 5;
      reasons.push("Element is readonly");
    }

    // Bonus for specific attributes
    if (properties.id) {
      score += 5;
      reasons.push("Has ID attribute");
    }

    return this.createCandidate(selector, score, reasons, attributes);
  }

  /**
   * Create a candidate object
   */
  private createCandidate(
    selector: string,
    score: number,
    reasons: string[],
    attributes: ElementCandidate["attributes"] = {}
  ): ElementCandidate {
    return {
      selector,
      score: Math.max(0, Math.min(100, score)), // Clamp to 0-100
      reasons,
      attributes,
    };
  }

  /**
   * Tokenize text into words for comparison
   */
  private tokenize(text: string): Set<string> {
    return new Set(
      text
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, " ")
        .split(/\s+/)
        .filter(word => word.length > 2) // Ignore very short words
    );
  }

  /**
   * Calculate word overlap between two sets
   */
  private calculateWordOverlap(set1: Set<string>, set2: Set<string>): number {
    if (set1.size === 0 || set2.size === 0) return 0;

    let overlap = 0;
    for (const word of set1) {
      if (set2.has(word)) {
        overlap++;
      }
    }

    return overlap / set1.size;
  }

  /**
   * Select the best candidate based on confidence threshold
   */
  selectBestCandidate(
    candidates: ElementCandidate[],
    confidenceThreshold: number = 60
  ): ElementCandidate | null {
    if (candidates.length === 0) return null;

    const best = candidates[0];
    if (!best) return null;

    if (best.score >= confidenceThreshold) {
      return best;
    }

    // If best candidate is below threshold but significantly better than others
    if (candidates.length > 1) {
      const secondBest = candidates[1];
      if (secondBest && best.score > secondBest.score * 1.5 && best.score >= 40) {
        this.logger.info("Selected candidate below threshold but significantly better than alternatives", {
          bestScore: best.score,
          secondScore: secondBest.score,
        });
        return best;
      }
    }

    return null;
  }
}
