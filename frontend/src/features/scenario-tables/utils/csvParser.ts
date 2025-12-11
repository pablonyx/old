import Papa from 'papaparse';

export interface ParsedCsvData {
  headers: string[];
  rows: Record<string, any>[];
  errors: any[];
}

export const parseCsvFile = (file: File): Promise<ParsedCsvData> => {
  return new Promise((resolve, reject) => {
    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      complete: (results) => {
        resolve({
          headers: results.meta.fields || [],
          rows: results.data as Record<string, any>[],
          errors: results.errors
        });
      },
      error: (error) => reject(error)
    });
  });
};

export const detectColumnTypes = (rows: Record<string, any>[]): Record<string, string> => {
  const columnTypes: Record<string, string> = {};

  if (rows.length === 0) return columnTypes;

  const headers = Object.keys(rows[0]);

  headers.forEach(header => {
    // Sample first 10 rows to detect type
    const samples = rows.slice(0, 10).map(row => row[header]).filter(val => val !== null && val !== '');

    if (samples.length === 0) {
      columnTypes[header] = 'string';
      return;
    }

    // Check if all samples are booleans
    const booleanValues = ['true', 'false', 'yes', 'no', '1', '0', 'on', 'off'];
    if (samples.every(val => booleanValues.includes(String(val).toLowerCase()))) {
      columnTypes[header] = 'boolean';
      return;
    }

    // Check if all samples are numbers
    if (samples.every(val => !isNaN(Number(val)) && val !== '')) {
      columnTypes[header] = 'number';
      return;
    }

    // Default to string
    columnTypes[header] = 'string';
  });

  return columnTypes;
};

export const formatCsvForDownload = (columns: string[], scenarios: any[]): string => {
  const headers = ['scenario_name', 'enabled', ...columns];
  const rows = scenarios.map(scenario => {
    const row: Record<string, any> = {
      scenario_name: scenario.name,
      enabled: scenario.enabled ? 'true' : 'false'
    };

    columns.forEach(col => {
      row[col] = scenario.data[col] || '';
    });

    return row;
  });

  return Papa.unparse({ fields: headers, data: rows });
};
