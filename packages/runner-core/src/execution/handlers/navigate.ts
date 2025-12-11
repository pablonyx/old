import { PageContext } from '../../browser/PageContext';
import { StepResult, StepResultBuilder } from '../StepResult';

export const command = 'NAVIGATE';

export async function handler(cmd: any, ctx: PageContext): Promise<StepResult> {
  const url = cmd.url || cmd.href;

  if (!url) {
    return StepResultBuilder.error(
      cmd.id,
      'missing_url',
      'No URL provided for navigation'
    );
  }

  try {
    await ctx.navigate(url, {
      waitUntil: cmd.waitUntil || 'load',
      timeout: cmd.timeout || 30000,
    });

    return StepResultBuilder.success(cmd.id, {
      navigatedTo: ctx.getUrl(),
      requestedUrl: url,
    });
  } catch (err) {
    const error = err as Error;
    return StepResultBuilder.error(
      cmd.id,
      'navigation_failed',
      error.message,
      {
        url,
        errorType: error.name,
        suggestion: getNavigationErrorSuggestion(error.message),
      }
    );
  }
}

function getNavigationErrorSuggestion(errorMessage: string): string {
  if (errorMessage.includes('timeout')) {
    return 'Page took too long to load. Check if the URL is correct and the server is responding.';
  }
  if (errorMessage.includes('ERR_NAME_NOT_RESOLVED')) {
    return 'Domain name could not be resolved. Check if the URL is correct.';
  }
  if (errorMessage.includes('ERR_CONNECTION_REFUSED')) {
    return 'Connection was refused. Check if the server is running on the specified port.';
  }
  if (errorMessage.includes('ERR_CERT')) {
    return 'SSL certificate error. The site may have an invalid or self-signed certificate.';
  }
  return 'Check if the URL is valid and accessible.';
}
