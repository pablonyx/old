/**
 * Format a date to relative time or absolute date
 * @param date - Date to format (can be Date object, string, null, or undefined)
 * @returns Formatted time string
 *
 * Examples:
 * - Just now (< 1 minute ago)
 * - 5 minutes ago
 * - 3 hours ago
 * - 2 days ago
 * - Dec 15, 2023 (if > 7 days ago)
 */
export function formatRelativeOrAbsoluteTime(date: Date | string | null | undefined): string {
  if (!date) return 'Never';

  const dateObj = typeof date === 'string' ? new Date(date) : date;
  const now = new Date();
  const diffMs = now.getTime() - dateObj.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMins / 60);
  const diffDays = Math.floor(diffHours / 24);

  // Less than 1 minute
  if (diffMins < 1) return 'Just now';

  // Less than 1 hour
  if (diffMins < 60) {
    return diffMins === 1 ? '1 minute ago' : `${diffMins} minutes ago`;
  }

  // Less than 1 day
  if (diffHours < 24) {
    return diffHours === 1 ? '1 hour ago' : `${diffHours} hours ago`;
  }

  // Less than 7 days
  if (diffDays <= 7) {
    return diffDays === 1 ? '1 day ago' : `${diffDays} days ago`;
  }

  // More than 7 days - show absolute date
  const options: Intl.DateTimeFormatOptions = {
    year: 'numeric',
    month: 'short',
    day: 'numeric'
  };
  return dateObj.toLocaleDateString(undefined, options);
}

/**
 * Format a duration in milliseconds to a human-readable string
 * @param durationMs - Duration in milliseconds
 * @returns Formatted duration string (e.g., "2m 30s", "45s", "-")
 */
export function formatDuration(durationMs?: number | null): string {
  if (!durationMs) return '-';

  const seconds = Math.floor(durationMs / 1000);
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;

  if (minutes > 0) {
    return `${minutes}m ${remainingSeconds}s`;
  }
  return `${seconds}s`;
}

/**
 * Get timezone abbreviation for a given date and timezone
 * @param date - Date to get timezone for
 * @param timeZone - IANA timezone string (e.g., 'America/Los_Angeles')
 * @returns Timezone abbreviation (e.g., 'PST', 'PDT', 'EST', 'EDT')
 */
export function getTimezoneAbbreviation(date: Date = new Date(), timeZone?: string): string {
  // If no timezone provided, use the browser's timezone
  const tz = timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone;

  try {
    // Format the date to get the timezone name
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      timeZoneName: 'short'
    });

    // Extract the timezone abbreviation from the formatted string
    const parts = formatter.formatToParts(date);
    const timeZonePart = parts.find(part => part.type === 'timeZoneName');

    if (timeZonePart) {
      return timeZonePart.value;
    }

    // Fallback to parsing the formatted string
    const formatted = formatter.format(date);
    const match = formatted.match(/[A-Z]{3,4}$/);
    return match ? match[0] : tz;
  } catch {
    // If timezone is invalid, return the original string
    return tz;
  }
}
