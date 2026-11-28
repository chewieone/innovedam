import zlib from 'node:zlib';

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function buildZipBuffer(entries: Array<{ name: string; content: string }>): Buffer {
  const localChunks: Buffer[] = [];
  const centralChunks: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const rawBuf = Buffer.from(entry.content, 'utf8');
    const compressedBuf = zlib.deflateRawSync(rawBuf);
    const crc = crc32(rawBuf);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressedBuf.length, 18);
    local.writeUInt32LE(rawBuf.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);

    localChunks.push(local, nameBuf, compressedBuf);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressedBuf.length, 20);
    central.writeUInt32LE(rawBuf.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);

    centralChunks.push(central, nameBuf);
    offset += local.length + nameBuf.length + compressedBuf.length;
  }

  const centralDir = Buffer.concat(centralChunks);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localChunks, centralDir, eocd]);
}

function sheetXml(rows: string[][]): string {
  const rowTags = rows
    .map((cells, rIdx) => {
      const cTags = cells
        .map((val, cIdx) => {
          const colLetter = String.fromCharCode(65 + cIdx);
          const ref = `${colLetter}${rIdx + 1}`;
          return `<c r="${ref}" t="inlineStr"><is><t>${val}</t></is></c>`;
        })
        .join('');
      return `<row r="${rIdx + 1}">${cTags}</row>`;
    })
    .join('');
  return `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rowTags}</sheetData></worksheet>`;
}

function prefixedSheetXml(rows: string[][]): string {
  const rowTags = rows
    .map((cells, rIdx) => {
      const cTags = cells
        .map((val, cIdx) => {
          const colLetter = String.fromCharCode(65 + cIdx);
          const ref = `${colLetter}${rIdx + 1}`;
          if (val === '') {
            return `<x:c r="${ref}" t="str" />`;
          }
          return `<x:c r="${ref}" t="str"><x:v>${val}</x:v></x:c>`;
        })
        .join('');
      return `<x:row r="${rIdx + 1}">${cTags}</x:row>`;
    })
    .join('');
  return `<?xml version="1.0" encoding="utf-8"?><x:worksheet xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><x:sheetData>${rowTags}</x:sheetData></x:worksheet>`;
}

export function buildSyntheticPrefixedPs02Xlsx(): Buffer {
  const sheetNames = ['Readme', 'Employees', 'Work_Items', 'Dependencies', 'Decisions', 'Rules'];
  const workbookXml = `<?xml version="1.0" encoding="utf-8"?><x:workbook xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><x:sheets>${sheetNames
    .map(
      (name, i) =>
        `<x:sheet name="${name}" sheetId="${i + 1}" r:id="Rsheet${i + 1}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" />`
    )
    .join('')}</x:sheets></x:workbook>`;

  const relsXml = `<?xml version="1.0" encoding="utf-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheetNames
    .map(
      (_name, i) =>
        `<Relationship Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="/xl/worksheets/sheet${i + 1}.xml" Id="Rsheet${i + 1}" />`
    )
    .join('')}</Relationships>`;

  const dataBySheet: Record<string, string[][]> = {
    Readme: [['Title', 'Synthetic Prefixed Workbook']],
    Employees: [
      ['employee_id', 'team', 'role', 'manager_id', 'clearance'],
      ['EMP-A', 'Finance', 'Manager', '', 'Confidential'],
      ['EMP-B', 'Operations', 'Associate', 'EMP-A', 'Internal']
    ],
    Work_Items: [
      ['work_id', 'program_id', 'deliverable', 'owner_id', 'team', 'status', 'due_date', 'visibility'],
      ['WRK-1', 'PRG-1', 'Budget Cap', 'EMP-A', 'Finance', 'Open', '2026-12-01', 'Confidential'],
      ['WRK-2', 'PRG-1', 'Ops Rollout', 'EMP-B', 'Operations', 'Open', '2026-12-05', 'Internal']
    ],
    Dependencies: [
      ['dependent_work_id', 'prerequisite_work_id', 'relationship'],
      ['WRK-2', 'WRK-1', 'requires']
    ],
    Decisions: [
      ['decision_id', 'timestamp', 'program_id', 'root_work_id', 'decider_id', 'decision_type', 'status', 'visibility', 'reverses_id', 'decision_text'],
      ['DEC-1', '2026-11-28 10:00:00', 'PRG-1', 'WRK-1', 'EMP-A', 'Budget revision', 'Approved', 'Confidential', '', 'CONFIDENTIAL_NOTE']
    ],
    Rules: [
      ['rule', 'description'],
      ['R1', 'Only approved decisions trigger actions.']
    ]
  };

  return buildZipBuffer([
    { name: 'xl/workbook.xml', content: workbookXml },
    { name: 'xl/_rels/workbook.xml.rels', content: relsXml },
    ...sheetNames.map((name, i) => ({
      name: `xl/worksheets/sheet${i + 1}.xml`,
      content: prefixedSheetXml(dataBySheet[name])
    }))
  ]);
}

export function buildSyntheticPs02Xlsx(overrides?: {
  missingSheet?: string;
  badOwnerId?: string;
}): Buffer {
  const sheetNames = ['Employees', 'Work_Items', 'Dependencies', 'Decisions', 'Rules'].filter(
    (s) => s !== overrides?.missingSheet
  );

  const workbookXml = `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheetNames
    .map((name, i) => `<sheet name="${name}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
    .join('')}</sheets></workbook>`;

  const relsXml = `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheetNames
    .map(
      (name, i) =>
        `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/${name.toLowerCase()}.xml"/>`
    )
    .join('')}</Relationships>`;

  const dataBySheet: Record<string, string[][]> = {
    Employees: [
      ['employee_id', 'team', 'role', 'manager_id', 'clearance'],
      ['EMP-A', 'Finance', 'Manager', '', 'Confidential'],
      ['EMP-B', 'Engineering', 'Manager', '', 'Internal'],
      ['EMP-C', 'Operations', 'Manager', '', 'Internal'],
      ['EMP-D', 'Operations', 'Associate', 'EMP-C', 'Internal']
    ],
    Work_Items: [
      ['work_id', 'program_id', 'deliverable', 'owner_id', 'team', 'status', 'due_date', 'visibility'],
      ['WRK-1', 'PRG-1', 'Budget Cap', overrides?.badOwnerId ?? 'EMP-A', 'Finance', 'Open', '2026-12-01', 'Confidential'],
      ['WRK-2', 'PRG-1', 'Core Gate', 'EMP-B', 'Engineering', 'Closed', '2026-12-02', 'Internal'],
      ['WRK-3', 'PRG-1', 'Ops Rollout', 'EMP-D', 'Operations', 'Open', '2026-12-05', 'Internal']
    ],
    Dependencies: [
      ['dependent_work_id', 'prerequisite_work_id', 'relationship'],
      ['WRK-2', 'WRK-1', 'requires'],
      ['WRK-3', 'WRK-2', 'requires']
    ],
    Decisions: [
      ['decision_id', 'timestamp', 'program_id', 'root_work_id', 'decider_id', 'decision_type', 'status', 'visibility', 'reverses_id', 'decision_text'],
      ['DEC-1', '2026-11-28 10:00:00', 'PRG-1', 'WRK-1', 'EMP-A', 'Budget revision', 'Approved', 'Confidential', '', 'CONFIDENTIAL_SECRET_TEXT_99'],
      ['DEC-2', '2026-11-28 11:00:00', 'PRG-1', 'WRK-2', 'EMP-B', 'Reschedule', 'Draft', 'Internal', '', 'Draft reschedule note']
    ],
    Rules: [
      ['rule', 'description'],
      ['R1', 'Only approved decisions trigger actions.']
    ]
  };

  return buildZipBuffer([
    { name: 'xl/workbook.xml', content: workbookXml },
    { name: 'xl/_rels/workbook.xml.rels', content: relsXml },
    ...sheetNames.map((name) => ({
      name: `xl/worksheets/${name.toLowerCase()}.xml`,
      content: sheetXml(dataBySheet[name])
    }))
  ]);
}
