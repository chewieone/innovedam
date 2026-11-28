import { describe, expect, it } from 'vitest';
import {
  extractMultipartFileBuffer,
  parsePs02XlsxBuffer
} from '../src/services/xlsxParserService.js';
import {
  buildSyntheticPrefixedPs02Xlsx,
  buildSyntheticPs02Xlsx
} from './helpers/syntheticXlsx.js';

describe('PS-02 XLSX Importer & Validation', () => {
  it('parses a valid 5-sheet .xlsx buffer into validated WorkbookPayload', () => {
    const xlsxBuffer = buildSyntheticPs02Xlsx();
    const parsed = parsePs02XlsxBuffer(xlsxBuffer);

    expect(parsed.employees).toHaveLength(4);
    expect(parsed.workItems).toHaveLength(3);
    expect(parsed.dependencies).toHaveLength(2);
    expect(parsed.decisions).toHaveLength(2);
    expect(parsed.rules).toHaveLength(1);
    expect(parsed.decisions[0].visibility).toBe('Confidential');
  });

  it('rejects missing required worksheet and invalid foreign-key references', () => {
    expect(() =>
      parsePs02XlsxBuffer(buildSyntheticPs02Xlsx({ missingSheet: 'Rules' }))
    ).toThrow(/Rules/i);

    expect(() =>
      parsePs02XlsxBuffer(buildSyntheticPs02Xlsx({ badOwnerId: 'EMP-MISSING' }))
    ).toThrow(/unknown owner_id/i);
  });

  it('extracts .xlsx binary from multipart/form-data payload', () => {
    const xlsxBuffer = buildSyntheticPs02Xlsx();
    const boundary = '----TestBoundary123';
    const header = Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="test.xlsx"\r\nContent-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet\r\n\r\n`,
      'utf8'
    );
    const footer = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
    const body = Buffer.concat([header, xlsxBuffer, footer]);

    const extracted = extractMultipartFileBuffer(
      body,
      `multipart/form-data; boundary=${boundary}`
    );
    expect(extracted).not.toBeNull();
    const parsed = parsePs02XlsxBuffer(extracted!);
    expect(parsed.employees).toHaveLength(4);
  });

  it('parses namespace-prefixed SpreadsheetML (<x:workbook>, <x:sheet>, <x:row>, <x:c t="str">) with extra Readme sheet', () => {
    const parsed = parsePs02XlsxBuffer(buildSyntheticPrefixedPs02Xlsx());

    expect(parsed.employees).toHaveLength(2);
    expect(parsed.employees[0].manager_id).toBe('');
    expect(parsed.workItems).toHaveLength(2);
    expect(parsed.dependencies).toHaveLength(1);
    expect(parsed.decisions).toHaveLength(1);
    expect(parsed.rules).toHaveLength(1);
  });
});
