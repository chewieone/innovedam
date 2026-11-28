import zlib from 'node:zlib';
import { WorkbookPayloadSchema, type WorkbookPayload } from '@innovedam/shared';
import { AppError } from '../middleware/errorHandler.js';

interface ZipEntry {
  name: string;
  compressionMethod: number;
  compressedSize: number;
  localHeaderOffset: number;
}

function readZipEntries(buffer: Buffer): Map<string, Buffer> {
  // Locate End of Central Directory (PK\x05\x06)
  let eocdOffset = -1;
  const minOffset = Math.max(0, buffer.length - 65557);
  for (let i = buffer.length - 22; i >= minOffset; i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new AppError(400, 'INVALID_XLSX', 'Uploaded file is not a valid ZIP/XLSX archive');
  }

  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const centralDirOffset = buffer.readUInt32LE(eocdOffset + 16);

  const entries: ZipEntry[] = [];
  let cursor = centralDirOffset;
  for (let i = 0; i < totalEntries; i++) {
    if (cursor + 46 > buffer.length || buffer.readUInt32LE(cursor) !== 0x02014b50) {
      throw new AppError(400, 'INVALID_XLSX', 'Corrupted XLSX central directory');
    }
    const compressionMethod = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const fileNameLen = buffer.readUInt16LE(cursor + 28);
    const extraLen = buffer.readUInt16LE(cursor + 30);
    const commentLen = buffer.readUInt16LE(cursor + 32);
    const localHeaderOffset = buffer.readUInt32LE(cursor + 42);
    const name = buffer.toString('utf8', cursor + 46, cursor + 46 + fileNameLen);

    entries.push({ name, compressionMethod, compressedSize, localHeaderOffset });
    cursor += 46 + fileNameLen + extraLen + commentLen;
  }

  const files = new Map<string, Buffer>();
  for (const entry of entries) {
    const lh = entry.localHeaderOffset;
    if (lh + 30 > buffer.length || buffer.readUInt32LE(lh) !== 0x04034b50) {
      throw new AppError(400, 'INVALID_XLSX', `Invalid XLSX entry header for ${entry.name}`);
    }
    const lhNameLen = buffer.readUInt16LE(lh + 26);
    const lhExtraLen = buffer.readUInt16LE(lh + 28);
    const dataStart = lh + 30 + lhNameLen + lhExtraLen;
    const compressedSlice = buffer.subarray(dataStart, dataStart + entry.compressedSize);

    if (entry.compressionMethod === 0) {
      files.set(entry.name, compressedSlice);
    } else if (entry.compressionMethod === 8) {
      files.set(entry.name, zlib.inflateRawSync(compressedSlice));
    } else {
      throw new AppError(
        400,
        'INVALID_XLSX',
        `Unsupported ZIP compression method ${entry.compressionMethod}`
      );
    }
  }

  return files;
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function getAttribute(tagAttrs: string, attrName: string): string | undefined {
  const regex = new RegExp(`(?:^|\\s)${attrName}="([^"]*)"`);
  const match = tagAttrs.match(regex);
  return match ? decodeXmlEntities(match[1]) : undefined;
}

function colRefToIndex(ref: string): number {
  const letters = ref.replace(/[^A-Z]/gi, '').toUpperCase();
  let col = 0;
  for (let i = 0; i < letters.length; i++) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, col - 1);
}

function parseSharedStrings(xml: string | undefined): string[] {
  if (!xml) return [];
  const strings: string[] = [];
  const siRegex = /<(?:[A-Za-z_][\w.-]*:)?si\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z_][\w.-]*:)?si>/g;
  let siMatch: RegExpExecArray | null;
  while ((siMatch = siRegex.exec(xml)) !== null) {
    const inner = siMatch[1];
    const tRegex = /<(?:[A-Za-z_][\w.-]*:)?t\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z_][\w.-]*:)?t>/g;
    let combined = '';
    let tMatch: RegExpExecArray | null;
    while ((tMatch = tRegex.exec(inner)) !== null) {
      combined += decodeXmlEntities(tMatch[1]);
    }
    strings.push(combined);
  }
  return strings;
}

function excelSerialToIsoDate(serialStr: string): string {
  const serial = Number(serialStr);
  if (!Number.isFinite(serial) || serial <= 0) return serialStr;
  // Excel epoch (1899-12-30 UTC)
  const ms = Math.round((serial - 25569) * 86400 * 1000);
  const d = new Date(ms);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  if (serial % 1 === 0) {
    return `${yyyy}-${mm}-${dd}`;
  }
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const min = String(d.getUTCMinutes()).padStart(2, '0');
  const ss = String(d.getUTCSeconds()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${min}:${ss}`;
}

function parseWorksheetRows(xml: string, sharedStrings: string[]): string[][] {
  const rows: string[][] = [];
  const rowRegex = /<(?:[A-Za-z_][\w.-]*:)?row\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z_][\w.-]*:)?row>/g;
  let rowMatch: RegExpExecArray | null;

  while ((rowMatch = rowRegex.exec(xml)) !== null) {
    const rowContent = rowMatch[1];
    const cells: string[] = [];
    const cellRegex =
      /<(?:[A-Za-z_][\w.-]*:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:[A-Za-z_][\w.-]*:)?c>)/g;
    let cellMatch: RegExpExecArray | null;
    let fallbackCol = 0;

    while ((cellMatch = cellRegex.exec(rowContent)) !== null) {
      const attrs = cellMatch[1];
      const inner = cellMatch[2] ?? '';
      const ref = getAttribute(attrs, 'r');
      const colIdx = ref ? colRefToIndex(ref) : fallbackCol;
      fallbackCol = colIdx + 1;

      const cellType = getAttribute(attrs, 't');
      let value = '';
      if (cellType === 'inlineStr') {
        const tMatches = [
          ...inner.matchAll(
            /<(?:[A-Za-z_][\w.-]*:)?t\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z_][\w.-]*:)?t>/g
          )
        ];
        value = tMatches.map((m) => decodeXmlEntities(m[1])).join('');
      } else {
        const vMatch = inner.match(
          /<(?:[A-Za-z_][\w.-]*:)?v\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z_][\w.-]*:)?v>/
        );
        const raw = vMatch ? decodeXmlEntities(vMatch[1]) : '';
        if (cellType === 's') {
          const idx = Number(raw);
          value = Number.isInteger(idx) && sharedStrings[idx] !== undefined ? sharedStrings[idx] : '';
        } else {
          value = raw;
        }
      }

      while (cells.length <= colIdx) cells.push('');
      cells[colIdx] = value.trim();
    }

    if (cells.some((c) => c.length > 0)) {
      rows.push(cells);
    }
  }

  return rows;
}

function rowsToRecords(rows: string[][]): Record<string, string>[] {
  if (rows.length < 2) return [];
  const headers = rows[0].map((h) => h.trim().toLowerCase());
  const records: Record<string, string>[] = [];

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    const record: Record<string, string> = {};
    let hasValue = false;
    for (let c = 0; c < headers.length; c++) {
      const key = headers[c];
      if (!key) continue;
      const val = (row[c] ?? '').trim();
      if (val.length > 0) hasValue = true;
      record[key] = val;
    }
    if (hasValue) records.push(record);
  }
  return records;
}

function normalizeDateField(val: string | undefined): string {
  if (!val) return '';
  if (/^\d+(\.\d+)?$/.test(val)) {
    return excelSerialToIsoDate(val);
  }
  return val;
}

export function extractMultipartFileBuffer(
  body: Buffer,
  contentType: string
): Buffer | null {
  const boundaryMatch = contentType.match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
  if (!boundaryMatch) return null;
  const boundary = boundaryMatch[1] ?? boundaryMatch[2];
  const boundaryBytes = Buffer.from(`--${boundary}`);

  let pos = body.indexOf(boundaryBytes);
  while (pos !== -1) {
    const nextPos = body.indexOf(boundaryBytes, pos + boundaryBytes.length);
    if (nextPos === -1) break;

    const part = body.subarray(pos + boundaryBytes.length, nextPos);
    const headerEnd = part.indexOf(Buffer.from('\r\n\r\n'));
    if (headerEnd !== -1) {
      const headerStr = part.subarray(0, headerEnd).toString('utf8');
      if (/filename="/i.test(headerStr)) {
        // Strip trailing \r\n before next boundary
        let endIdx = part.length;
        if (endIdx >= 2 && part[endIdx - 2] === 13 && part[endIdx - 1] === 10) {
          endIdx -= 2;
        }
        return part.subarray(headerEnd + 4, endIdx);
      }
    }
    pos = nextPos;
  }

  return null;
}

export function parsePs02XlsxBuffer(buffer: Buffer): WorkbookPayload {
  const files = readZipEntries(buffer);
  const workbookXml = files.get('xl/workbook.xml')?.toString('utf8');
  const relsXml = files.get('xl/_rels/workbook.xml.rels')?.toString('utf8');
  if (!workbookXml || !relsXml) {
    throw new AppError(400, 'INVALID_XLSX', 'Missing xl/workbook.xml or relationships in XLSX');
  }

  const sharedStrings = parseSharedStrings(files.get('xl/sharedStrings.xml')?.toString('utf8'));

  const relTargets = new Map<string, string>();
  const relRegex =
    /<(?:[A-Za-z_][\w.-]*:)?Relationship\b([^>]*?)(?:\/>|>[\s\S]*?<\/(?:[A-Za-z_][\w.-]*:)?Relationship>)/g;
  let relMatch: RegExpExecArray | null;
  while ((relMatch = relRegex.exec(relsXml)) !== null) {
    const id = getAttribute(relMatch[1], 'Id');
    const target = getAttribute(relMatch[1], 'Target');
    if (id && target) {
      const normalizedTarget = target.startsWith('/')
        ? target.slice(1)
        : target.startsWith('xl/')
          ? target
          : `xl/${target}`;
      relTargets.set(id, normalizedTarget);
    }
  }

  const sheetMap = new Map<string, string[][]>();
  const sheetRegex =
    /<(?:[A-Za-z_][\w.-]*:)?sheet\b([^>]*?)(?:\/>|>[\s\S]*?<\/(?:[A-Za-z_][\w.-]*:)?sheet>)/g;
  let sheetMatch: RegExpExecArray | null;
  while ((sheetMatch = sheetRegex.exec(workbookXml)) !== null) {
    const name = getAttribute(sheetMatch[1], 'name');
    const rId = getAttribute(sheetMatch[1], 'r:id');
    if (!name || !rId) continue;
    const targetPath = relTargets.get(rId);
    if (!targetPath) continue;
    const sheetXml = files.get(targetPath)?.toString('utf8');
    if (!sheetXml) continue;
    sheetMap.set(name.trim().toLowerCase(), parseWorksheetRows(sheetXml, sharedStrings));
  }

  const requiredSheets = ['employees', 'work_items', 'dependencies', 'decisions', 'rules'];
  for (const sheetName of requiredSheets) {
    if (!sheetMap.has(sheetName)) {
      throw new AppError(
        400,
        'MISSING_WORKBOOK_SHEET',
        `Required PS-02 worksheet "${sheetName}" is missing`
      );
    }
  }

  const rawEmployees = rowsToRecords(sheetMap.get('employees')!);
  const rawWorkItems = rowsToRecords(sheetMap.get('work_items')!).map((row) => ({
    ...row,
    due_date: normalizeDateField(row.due_date)
  }));
  const rawDependencies = rowsToRecords(sheetMap.get('dependencies')!);
  const rawDecisions = rowsToRecords(sheetMap.get('decisions')!).map((row) => ({
    ...row,
    timestamp: normalizeDateField(row.timestamp)
  }));
  const rawRules = rowsToRecords(sheetMap.get('rules')!);

  return validateWorkbookPayload({
    employees: rawEmployees,
    workItems: rawWorkItems,
    dependencies: rawDependencies,
    decisions: rawDecisions,
    rules: rawRules
  });
}

export function validateWorkbookPayload(input: unknown): WorkbookPayload {
  const parsed = WorkbookPayloadSchema.parse(input);

  // Cross-sheet referential integrity & duplicate checks
  const employeeIds = new Set<string>();
  for (const emp of parsed.employees) {
    if (employeeIds.has(emp.employee_id)) {
      throw new AppError(
        400,
        'DUPLICATE_EMPLOYEE_ID',
        `Duplicate employee_id in Employees: ${emp.employee_id}`
      );
    }
    employeeIds.add(emp.employee_id);
  }

  for (const emp of parsed.employees) {
    if (emp.manager_id && !employeeIds.has(emp.manager_id)) {
      throw new AppError(
        400,
        'INVALID_MANAGER_REFERENCE',
        `Employee ${emp.employee_id} references unknown manager_id ${emp.manager_id}`
      );
    }
  }

  const workIds = new Set<string>();
  for (const item of parsed.workItems) {
    if (workIds.has(item.work_id)) {
      throw new AppError(
        400,
        'DUPLICATE_WORK_ID',
        `Duplicate work_id in Work_Items: ${item.work_id}`
      );
    }
    if (!employeeIds.has(item.owner_id)) {
      throw new AppError(
        400,
        'INVALID_OWNER_REFERENCE',
        `Work item ${item.work_id} references unknown owner_id ${item.owner_id}`
      );
    }
    workIds.add(item.work_id);
  }

  for (const dep of parsed.dependencies) {
    if (!workIds.has(dep.dependent_work_id) || !workIds.has(dep.prerequisite_work_id)) {
      throw new AppError(
        400,
        'INVALID_DEPENDENCY_REFERENCE',
        `Dependency (${dep.prerequisite_work_id} -> ${dep.dependent_work_id}) references unknown work_id`
      );
    }
  }

  const decisionIds = new Set<string>();
  for (const dec of parsed.decisions) {
    if (decisionIds.has(dec.decision_id)) {
      throw new AppError(
        400,
        'DUPLICATE_DECISION_ID',
        `Duplicate decision_id in Decisions: ${dec.decision_id}`
      );
    }
    if (!workIds.has(dec.root_work_id)) {
      throw new AppError(
        400,
        'INVALID_ROOT_WORK_REFERENCE',
        `Decision ${dec.decision_id} references unknown root_work_id ${dec.root_work_id}`
      );
    }
    if (!employeeIds.has(dec.decider_id)) {
      throw new AppError(
        400,
        'INVALID_DECIDER_REFERENCE',
        `Decision ${dec.decision_id} references unknown decider_id ${dec.decider_id}`
      );
    }
    decisionIds.add(dec.decision_id);
  }

  for (const dec of parsed.decisions) {
    if (dec.reverses_id && !decisionIds.has(dec.reverses_id)) {
      throw new AppError(
        400,
        'INVALID_REVERSAL_REFERENCE',
        `Decision ${dec.decision_id} references unknown reverses_id ${dec.reverses_id}`
      );
    }
  }

  return parsed;
}
