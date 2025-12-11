import { ResponseError } from '@/generated'

/**
 * Extract error details from API errors
 * @param error Any caught error
 * @returns A user-friendly error message
 */
export const getErrorMessage = (error: unknown): string => {
  if (error instanceof ResponseError) {
    // Return the detail directly if available


    // Try to extract from the message which may already include the detail
    const detailMatch = error.message.match(/: (.+)$/);
    if (detailMatch && detailMatch[1]) {
      return detailMatch[1];
    }

    // Try to get info from the response
    return `Error ${error.response.status}: ${error.response.statusText}`;
  }

  // Handle other error types
  if (error instanceof Error) {
    return error.message;
  }

  // Fallback for unknown error types
  return String(error);
};

/**
 * Helper to handle API errors in async functions
 * @param promise The promise to handle
 * @returns [data, error] tuple
 */
export async function handleApiError<T>(promise: Promise<T>): Promise<[T | null, string | null]> {
  try {
    const data = await promise;
    return [data, null];
  } catch (error) {
    return [null, getErrorMessage(error)];
  }
}
