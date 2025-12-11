export interface AIFailureAnalysis {
  root_cause: string;
  is_flaky: boolean;
  suggested_fixes: string[];
  selector_improvements?: string | null;
  confidence: 'low' | 'medium' | 'high';
}
