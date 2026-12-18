import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportReportToCsv(
  title: string,
  headers: string[],
  rows: Array<Array<string | number>>,
  filenameBase: string,
) {
  const escape = (cell: string | number) => {
    const str = String(cell ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const lines = [
    escape(title),
    '',
    headers.map(escape).join(','),
    ...rows.map((r) => r.map(escape).join(',')),
  ];

  const bom = '\uFEFF';
  const blob = new Blob([bom + lines.join('\n')], {
    type: 'text/csv;charset=utf-8;',
  });
  downloadBlob(blob, `${filenameBase}.csv`);
}

export function exportReportToExcel(
  title: string,
  subtitle: string,
  headers: string[],
  rows: Array<Array<string | number>>,
  filenameBase: string,
) {
  const escapeXml = (val: string | number) =>
    String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const headerCells = headers
    .map(
      (h) =>
        `<Cell ss:StyleID="header"><Data ss:Type="String">${escapeXml(h)}</Data></Cell>`,
    )
    .join('');

  const dataRows = rows
    .map((row) => {
      const cells = row
        .map((cell) => {
          const isNum = typeof cell === 'number' && Number.isFinite(cell);
          return `<Cell><Data ss:Type="${isNum ? 'Number' : 'String'}">${escapeXml(
            cell,
          )}</Data></Cell>`;
        })
        .join('');
      return `<Row>${cells}</Row>`;
    })
    .join('');

  const xml = `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Styles>
  <Style ss:ID="title"><Font ss:Bold="1" ss:Size="14" ss:Color="#0A1628"/></Style>
  <Style ss:ID="sub"><Font ss:Size="10" ss:Color="#475569"/></Style>
  <Style ss:ID="header"><Font ss:Bold="1" ss:Color="#FFFFFF"/><Interior ss:Color="#0F1F3A" ss:Pattern="Solid"/></Style>
 </Styles>
 <Worksheet ss:Name="FINCORE Report">
  <Table>
   <Row><Cell ss:StyleID="title"><Data ss:Type="String">${escapeXml(title)}</Data></Cell></Row>
   <Row><Cell ss:StyleID="sub"><Data ss:Type="String">${escapeXml(subtitle)}</Data></Cell></Row>
   <Row/>
   <Row>${headerCells}</Row>
   ${dataRows}
  </Table>
 </Worksheet>
</Workbook>`;

  const blob = new Blob([xml], {
    type: 'application/vnd.ms-excel;charset=utf-8;',
  });
  downloadBlob(blob, `${filenameBase}.xls`);
}

export function exportReportToPdf(
  title: string,
  subtitle: string,
  summaryLines: string[],
  headers: string[],
  rows: Array<Array<string | number>>,
  filenameBase: string,
) {
  const doc = new jsPDF({ orientation: headers.length > 6 ? 'landscape' : 'portrait' });

  doc.setFillColor(10, 22, 40);
  doc.rect(0, 0, doc.internal.pageSize.getWidth(), 26, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(14);
  doc.text('FINCORE — Enterprise Financial Management', 14, 12);
  doc.setFontSize(9);
  doc.text(title, 14, 20);

  doc.setTextColor(51, 65, 85);
  doc.setFontSize(9);
  doc.text(subtitle, 14, 34);

  let yPos = 40;
  if (summaryLines.length > 0) {
    doc.setFontSize(9);
    doc.setTextColor(15, 23, 42);
    summaryLines.forEach((line) => {
      doc.text(line, 14, yPos);
      yPos += 5;
    });
    yPos += 2;
  }

  autoTable(doc, {
    startY: yPos,
    head: [headers],
    body: rows.map((r) => r.map((c) => String(c ?? ''))),
    styles: { fontSize: 8, cellPadding: 2.5 },
    headStyles: { fillColor: [15, 31, 58], textColor: [255, 255, 255] },
    alternateRowStyles: { fillColor: [248, 250, 252] },
  });

  doc.save(`${filenameBase}.pdf`);
}
