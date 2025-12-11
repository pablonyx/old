import { makeClient } from '@/shared/api/client';
import {
  FeedbackApi,
  FeedbackCreate,
  FeedbackCreateTypeEnum,
  FeedbackResponse
} from '@/generated';

// Create SDK instance
const sdk = makeClient(FeedbackApi);

/* mutations ------------------------------------------------ */

export const submitFeedback = (feedbackCreate: FeedbackCreate) =>
  sdk.submitFeedbackApiV1FeedbackPost({ feedbackCreate });

/* exports -------------------------------------------------- */

export { sdk as _sdk };

// Re-export types for convenience
export type { FeedbackCreate, FeedbackResponse };
export { FeedbackCreateTypeEnum };
