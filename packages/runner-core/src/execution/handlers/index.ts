// Export handlers with explicit names to avoid conflicts
export { command as clickCommand, handler as clickHandler } from './click';
export { command as typeCommand, handler as typeHandler } from './type';
export { command as navigateCommand, handler as navigateHandler } from './navigate';
export { command as highlightCommand, handler as highlightHandler } from './highlight';
export { command as screenshotCommand, handler as screenshotHandler } from './screenshot';
export { command as waitCommand, handler as waitHandler } from './wait';

// Re-export all handlers in a single object for convenience
export * as click from './click';
export * as type from './type';
export * as navigate from './navigate';
export * as highlight from './highlight';
export * as screenshot from './screenshot';
export * as wait from './wait';
