export const queryKeys = {
  runs: (params: any) => ['runs', params],
  allSuiteRuns: (params: any) => ['allSuiteRuns', params],
  runDetail: (runId: string) => ['runDetail', runId],
  suiteRunDetail: (suiteId: number, suiteRunId: string) => ['suiteRunDetail', suiteId, suiteRunId],
  runsForSuiteRun: (suiteId: number, suiteRunId: string) => ['runsForSuiteRun', suiteId, suiteRunId],
} as const;
