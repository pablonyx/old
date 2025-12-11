// Quick test of the timezone abbreviation logic

function getTimezoneAbbreviation(date = new Date(), timeZone) {
  const tz = timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone;

  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      timeZoneName: 'short'
    });

    const parts = formatter.formatToParts(date);
    const timeZonePart = parts.find(part => part.type === 'timeZoneName');

    if (timeZonePart) {
      return timeZonePart.value;
    }

    const formatted = formatter.format(date);
    const match = formatted.match(/[A-Z]{3,4}$/);
    return match ? match[0] : tz;
  } catch {
    return tz;
  }
}

// Test different timezones
const testDate = new Date('2024-01-15'); // January - Standard Time
const testDateDST = new Date('2024-07-15'); // July - Daylight Saving Time

console.log('Testing timezone abbreviations:');
console.log('');
console.log('Standard Time (January):');
console.log('America/Los_Angeles:', getTimezoneAbbreviation(testDate, 'America/Los_Angeles'));
console.log('America/New_York:', getTimezoneAbbreviation(testDate, 'America/New_York'));
console.log('Europe/London:', getTimezoneAbbreviation(testDate, 'Europe/London'));
console.log('Asia/Tokyo:', getTimezoneAbbreviation(testDate, 'Asia/Tokyo'));
console.log('UTC:', getTimezoneAbbreviation(testDate, 'UTC'));
console.log('');
console.log('Daylight Saving Time (July):');
console.log('America/Los_Angeles:', getTimezoneAbbreviation(testDateDST, 'America/Los_Angeles'));
console.log('America/New_York:', getTimezoneAbbreviation(testDateDST, 'America/New_York'));
console.log('Europe/London:', getTimezoneAbbreviation(testDateDST, 'Europe/London'));
console.log('');
console.log('Current local timezone:', getTimezoneAbbreviation());
