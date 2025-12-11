// This file is being removed. Studio should not have its own API layer.
// Instead, it should import APIs from the appropriate feature folders:
// - For test management, use @/features/tests/api
// - For worker management, use @/features/workers/api
// - For WebSocket connections, it can directly use utilities in @/shared/api/websocket

// See implementations in:
// - @/features/tests/api/index.ts
// - @/features/workers/api/index.ts

// The studio feature should be a composition layer that uses these APIs
// rather than implementing its own version of them.
