// features/scenario-tables/api/index.ts
import { makeClient } from '@/shared/api/client';
import {
  ScenarioTablesApi,
  type ScenarioTableCreate,
  type ScenarioTableUpdate,
  type TestScenarioTableLink,
  type CsvImportResult
} from '@/generated';

const sdk = makeClient(ScenarioTablesApi);

/* queries -------------------------------------------------- */
export const fetchScenarioTables = () =>
  sdk.listScenarioTablesApiV1ScenarioTablesGet();

export const fetchScenarioTable = (scenarioTableId: number) =>
  sdk.getScenarioTableApiV1ScenarioTablesScenarioTableIdGet({ scenarioTableId });

/* mutations ------------------------------------------------ */
export const createScenarioTable = (body: ScenarioTableCreate) => {
  return sdk.createScenarioTableApiV1ScenarioTablesPost({ scenarioTableCreate: body });
};

export const updateScenarioTable = (scenarioTableId: number, body: ScenarioTableUpdate) =>
  sdk.updateScenarioTableApiV1ScenarioTablesScenarioTableIdPut({
    scenarioTableId,
    scenarioTableUpdate: body
  });

export const deleteScenarioTable = (scenarioTableId: number) =>
  sdk.deleteScenarioTableApiV1ScenarioTablesScenarioTableIdDelete({ scenarioTableId });

/* test links ----------------------------------------------- */
export const fetchTestLinks = (testId: number) =>
  sdk.getTestScenarioTablesApiV1ScenarioTablesTestsTestIdLinksGet({ testId });

export const linkScenarioTableToTest = (testId: number, body: TestScenarioTableLink) =>
  sdk.linkScenarioTableToTestApiV1ScenarioTablesTestsTestIdLinkPost({
    testId,
    testScenarioTableLink: body
  });

export const unlinkScenarioTableFromTest = (testId: number, scenarioTableId: number) =>
  sdk.unlinkScenarioTableFromTestApiV1ScenarioTablesTestsTestIdLinkScenarioTableIdDelete({
    testId,
    scenarioTableId
  });

/* CSV import ----------------------------------------------- */
export const importCsvToScenarioTable = (scenarioTableId: number, file: Blob, options?: string): Promise<CsvImportResult> =>
  sdk.importCsvApiV1ScenarioTablesScenarioTableIdImportCsvPost({ scenarioTableId, file, options });

/* raw sdk fallback ----------------------------------------- */
export { sdk as _sdk };
