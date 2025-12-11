import { useState, useEffect } from 'react';

const TIMEZONE_KEY = 'keystone-timezone-preference';

export type TimezoneMode = 'utc' | 'local';

export function useTimezone() {
  const [timezone, setTimezone] = useState<TimezoneMode>('utc');

  useEffect(() => {
    // Load timezone preference from localStorage on mount
    const stored = localStorage.getItem(TIMEZONE_KEY);
    if (stored === 'local' || stored === 'utc') {
      setTimezone(stored);
    }
  }, []);

  const toggleTimezone = () => {
    const newTimezone = timezone === 'utc' ? 'local' : 'utc';
    setTimezone(newTimezone);
    localStorage.setItem(TIMEZONE_KEY, newTimezone);
  };

  const setTimezoneMode = (mode: TimezoneMode) => {
    setTimezone(mode);
    localStorage.setItem(TIMEZONE_KEY, mode);
  };

  return {
    timezone,
    toggleTimezone,
    setTimezoneMode,
    isUTC: timezone === 'utc',
    isLocal: timezone === 'local'
  };
}
