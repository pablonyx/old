import {
  extractVerificationCode,
  extractLinks,
  findLinkByText,
  extractCustomPattern
} from '../utils/email-parser.js';

export const command = 'EMAIL_EXTRACT';

export async function handler(cmd, ctx) {
  try {
    // Accept both plain variable names (NEW_VALIDATION) and template-style {{NEW_VALIDATION}}
    let emailVariable = cmd.emailVariable;
    if (typeof emailVariable === 'string') {
      // If the name is wrapped in double-curly braces remove them
      // e.g. "{{NEW_VALIDATION}}" -> "NEW_VALIDATION"
      const braceMatch = emailVariable.match(/^\s*\{\{\s*([A-Z0-9_]+)\s*\}\}\s*$/i);
      if (braceMatch) {
        emailVariable = braceMatch[1];
      }
    }

    if (!emailVariable) {
      return ctx.createErrorResponse(cmd, 'missing_email_variable',
        'Email variable name is required');
    }

    const emailData = ctx.getVariable(emailVariable);
    if (!emailData) {
      return ctx.createErrorResponse(cmd, 'email_not_found',
        `Email variable ${emailVariable} not found. Make sure you've stored an email using WAIT_FOR_EMAIL.`, {
          variable: emailVariable
        });
    }

    const extractType = cmd.extractType;
    const storeAs = cmd.storeAs;

    if (!storeAs) {
      return ctx.createErrorResponse(cmd, 'missing_store_variable',
        'Variable name to store extracted value is required');
    }
    console.log("GETTING EMAIL DATA", emailData);

    let extractedValue;

    try {
      switch (extractType) {
        case 'code':
          // Use both text and HTML to find codes, preferring text
        extractedValue = extractVerificatcionCode(emailData.text || emailData.html);
          if (!extractedValue) {
            return ctx.createErrorResponse(cmd, 'code_not_found',
              'No verification code found in email', {
                emailSubject: emailData.subject,
                emailFrom: emailData.from
              });
          }
          break;

        case 'link':
          const links = extractLinks(emailData.html || emailData.text);
          if (links.length === 0) {
            return ctx.createErrorResponse(cmd, 'no_links_found',
              'No links found in email', {
                emailSubject: emailData.subject,
                emailFrom: emailData.from
              });
          }

          if (cmd.linkText) {
            const link = findLinkByText(links, cmd.linkText);
            if (!link) {
              return ctx.createErrorResponse(cmd, 'link_not_found',
                `No link found with text containing "${cmd.linkText}"`, {
                  linkText: cmd.linkText,
                  availableLinks: links.map(l => ({ text: l.text, href: l.href }))
                });
            }
            extractedValue = link.href;
          } else {
            // Return first link if no specific text requested
            extractedValue = links[0].href;
          }
          break;

        case 'subject':
          extractedValue = emailData.subject;
          break;

        case 'sender':
          extractedValue = emailData.from;
          break;

        case 'custom':
          if (!cmd.pattern) {
            return ctx.createErrorResponse(cmd, 'missing_pattern',
              'Pattern is required for custom extraction');
          }

          extractedValue = extractCustomPattern(
            emailData.text || emailData.html,
            cmd.pattern
          );

          if (!extractedValue) {
            return ctx.createErrorResponse(cmd, 'pattern_not_matched',
              `Pattern "${cmd.pattern}" did not match any content in email`, {
                pattern: cmd.pattern,
                emailSubject: emailData.subject
              });
          }
          break;

        default:
          return ctx.createErrorResponse(cmd, 'invalid_extract_type',
            `Invalid extract type: ${extractType}`, {
              validTypes: ['code', 'link', 'subject', 'sender', 'custom']
            });
      }

      // Store extracted value
      ctx.log('info', `[EMAIL_EXTRACT STEP] Setting variable '${storeAs}' = '${String(extractedValue).substring(0, 100)}${String(extractedValue).length > 100 ? '...' : ''}'`);
      ctx.setVariable(storeAs, extractedValue, 'email_extract_step');

      return {
        id: cmd.id,
        actionId: cmd.id,
        status: 'passed',
        message: `Extracted ${extractType}: ${extractedValue}`,
        data: {
          type: extractType,
          value: extractedValue,
          variable: storeAs,
          emailSubject: emailData.subject,
          emailFrom: emailData.from
        }
      };
    } catch (error) {
      return ctx.createErrorResponse(cmd, 'extraction_error',
        `Failed to extract ${extractType}: ${error.message}`, {
          error: error.message,
          extractType: extractType
        });
    }
  } catch (error) {
    return ctx.createErrorResponse(cmd, 'email_extract_failed',
      `Failed to extract from email: ${error.message}`, {
        error: error.message
      });
  }
}
