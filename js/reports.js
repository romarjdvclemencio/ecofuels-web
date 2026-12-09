/**
 * Report export utilities (Excel + PDF).
 * Reads from window._attendanceData set by admin.js.
 * Optionally filtered by exportFrom / exportTo date pickers.
 */

function _getExportData() {
  let data = window._attendanceData || [];

  const fromVal = document.getElementById("exportFrom")?.value;
  const toVal   = document.getElementById("exportTo")?.value;

  if (fromVal) {
    const [fy, fm, fd] = fromVal.split("-").map(Number);
    const from = new Date(fy, fm - 1, fd, 0, 0, 0);
    data = data.filter((r) => {
      const t = r.timestamp?.toDate ? r.timestamp.toDate() : new Date(r.timestamp);
      return t >= from;
    });
  }
  if (toVal) {
    const [ty, tm, td] = toVal.split("-").map(Number);
    const to = new Date(ty, tm - 1, td, 23, 59, 59);
    data = data.filter((r) => {
      const t = r.timestamp?.toDate ? r.timestamp.toDate() : new Date(r.timestamp);
      return t <= to;
    });
  }

  return data;
}

function _getRangeLabel() {
  const fromVal = document.getElementById("exportFrom")?.value;
  const toVal   = document.getElementById("exportTo")?.value;
  if (fromVal && toVal) return `${fromVal} to ${toVal}`;
  if (fromVal) return `From ${fromVal}`;
  if (toVal)   return `Up to ${toVal}`;
  return "All records";
}

/* ------------------------------------------------------------------ */
/* Excel export                                                        */
/* ------------------------------------------------------------------ */

function exportAttendanceExcel() {
  const data = _getExportData();
  if (!data.length) {
    showToast("No attendance records to export for the selected range.", "warning");
    return;
  }

  const rows = data.map((r) => ({
    Employee:      r.employeeName   || "—",
    Department:    r.departmentName || "—",
    Type:          r.type === "check_in" ? "Check In" : "Check Out",
    Date:          formatDate(r.timestamp),
    Time:          formatTime(r.timestamp),
    Location:      r.locationName || (r.location ? `${r.location.latitude.toFixed(5)}, ${r.location.longitude.toFixed(5)}` : "—"),
    "Maps Link":   r.location ? `https://maps.google.com/?q=${r.location.latitude},${r.location.longitude}` : "—"
  }));

  const ws = XLSX.utils.json_to_sheet(rows);
  ws["!cols"] = [
    { wch: 24 }, { wch: 20 }, { wch: 12 }, { wch: 14 },
    { wch: 12 }, { wch: 30 }, { wch: 40 }
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Attendance");
  XLSX.writeFile(wb, `attendance_${toDateInput(new Date())}.xlsx`);
  showToast("Excel file downloaded.", "success");
}

/* ------------------------------------------------------------------ */
/* PDF export                                                          */
/* ------------------------------------------------------------------ */

function exportAttendancePDF() {
  const data = _getExportData();
  if (!data.length) {
    showToast("No attendance records to export for the selected range.", "warning");
    return;
  }

  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });

  doc.setFontSize(16);
  doc.text("Attendance Report", 40, 40);
  doc.setFontSize(10);
  doc.text(`Generated: ${formatDateTime(new Date())}`, 40, 56);
  doc.text(`Range: ${_getRangeLabel()}`, 40, 70);

  const checkIns  = data.filter((r) => r.type === "check_in").length;
  const checkOuts = data.filter((r) => r.type === "check_out").length;
  doc.text(`Total: ${data.length}  |  Check-ins: ${checkIns}  |  Check-outs: ${checkOuts}`, 40, 84);

  const head = [["Employee", "Department", "Type", "Date", "Time", "Location", "Maps Link"]];
  const body = data.map((r) => [
    r.employeeName   || "—",
    r.departmentName || "—",
    r.type === "check_in" ? "Check In" : "Check Out",
    formatDate(r.timestamp),
    formatTime(r.timestamp),
    r.locationName || (r.location ? `${r.location.latitude.toFixed(5)}, ${r.location.longitude.toFixed(5)}` : "—"),
    r.location ? `https://maps.google.com/?q=${r.location.latitude},${r.location.longitude}` : "—"
  ]);

  doc.autoTable({
    head,
    body,
    startY: 98,
    styles: { fontSize: 8, cellPadding: 4 },
    headStyles: { fillColor: [22, 163, 74], textColor: 255 },
    alternateRowStyles: { fillColor: [240, 253, 244] },
    columnStyles: { 0: { cellWidth: 130 } }
  });

  doc.save(`attendance_${toDateInput(new Date())}.pdf`);
  showToast("PDF file downloaded.", "success");
}
