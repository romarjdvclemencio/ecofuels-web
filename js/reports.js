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

function _formatDtrDate(date) {
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function _dtrDurationValue(milliseconds) {
  return Math.max(0, milliseconds) / 86400000;
}

function _dtrTimeValue(date) {
  return (date.getHours() * 3600 + date.getMinutes() * 60 + date.getSeconds()) / 86400;
}

function _dtrNightDiffMilliseconds(start, end) {
  let total = 0;
  for (let date = new Date(start.getFullYear(), start.getMonth(), start.getDate());
    date <= end;
    date.setDate(date.getDate() + 1)) {
    const morningStart = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    const morningEnd = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 5);
    const eveningStart = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 22);
    const midnight = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);
    total += Math.max(0, Math.min(end, morningEnd) - Math.max(start, morningStart));
    total += Math.max(0, Math.min(end, midnight) - Math.max(start, eveningStart));
  }
  return total;
}

function _uniqueDtrSheetName(employeeName, usedNames) {
  const cleaned = (employeeName || "Employee")
    .replace(/[\[\]:*?/\\]/g, " ")
    .replace(/^'+|'+$/g, "")
    .trim()
    .slice(0, 31) || "Employee";
  let name = cleaned;
  let suffix = 2;
  while (usedNames.has(name.toLowerCase())) {
    const ending = ` (${suffix++})`;
    name = `${cleaned.slice(0, 31 - ending.length)}${ending}`;
  }
  usedNames.add(name.toLowerCase());
  return name;
}

async function exportEmployeeDTR(
  employeeOverride,
  fromOverride,
  toOverride,
  recordsOverride,
  workbookOverride,
  sheetNameOverride
) {
  const fromVal = fromOverride || document.getElementById("dtrExportFrom")?.value;
  const toVal = toOverride || document.getElementById("dtrExportTo")?.value;
  const selectedEmployees = employeeOverride
    ? [employeeOverride]
    : typeof _employees !== "undefined"
    ? Array.from(document.querySelectorAll("#dtrExportEmployeeList input[type='checkbox']:checked"))
      .map((checkbox) => _employees.find((item) => item.uid === checkbox.value))
      .filter(Boolean)
    : [];

  if (!selectedEmployees.length) {
    showToast("Please select at least one employee.", "warning");
    return;
  }
  if (!fromVal || !toVal) {
    showToast("Please select both From and To dates.", "warning");
    return;
  }
  if (fromVal > toVal) {
    showToast("From date must be before To date.", "warning");
    return;
  }
  if (typeof XLSX === "undefined") {
    showToast("Excel library not available. Check your connection.", "error");
    return;
  }

  const button = document.querySelector("#section-attendance button[onclick='exportEmployeeDTR()']");
  if (!employeeOverride) {
    const [fromYear, fromMonth, fromDay] = fromVal.split("-").map(Number);
    const [toYear, toMonth, toDay] = toVal.split("-").map(Number);
    const fromDate = new Date(fromYear, fromMonth - 1, fromDay);
    const toDate = new Date(toYear, toMonth - 1, toDay);
    const fromLabel = `${fromDate.toLocaleDateString("en-US", { month: "short" })}${fromDay}`;
    const toLabel = `${toDate.toLocaleDateString("en-US", { month: "short" })}${toDay}`;
    const workbook = XLSX.utils.book_new();
    const usedNames = new Set();
    workbook.Props = {
      Title: "Employee Daily Time Records",
      Subject: `${_formatDtrDate(fromDate)} to ${_formatDtrDate(toDate)}`
    };
    if (button) button.disabled = true;
    showToast("Preparing DTR download...", "info", 2000);

    try {
      for (const employee of selectedEmployees) {
        await exportEmployeeDTR(
          employee,
          fromVal,
          toVal,
          undefined,
          workbook,
          _uniqueDtrSheetName(employee.name, usedNames)
        );
      }
      XLSX.writeFile(
        workbook,
        `DTR_${selectedEmployees.length}_Employees_${fromLabel}_to_${toLabel}_${toYear}.xlsx`
      );
      showToast(`${selectedEmployees.length} DTR worksheet(s) downloaded.`, "success");
    } catch (err) {
      console.error("DTR export error:", err);
      showToast(`Failed to download DTRs: ${err.message || "Unknown error."}`, "error");
    } finally {
      if (button) button.disabled = false;
    }
    return;
  }

  const employee = selectedEmployees[0];
  const [fromYear, fromMonth, fromDay] = fromVal.split("-").map(Number);
  const [toYear, toMonth, toDay] = toVal.split("-").map(Number);
  const fromDate = new Date(fromYear, fromMonth - 1, fromDay);
  const toDate = new Date(toYear, toMonth - 1, toDay);
  const endExclusive = new Date(toYear, toMonth - 1, toDay + 1);
  if (!workbookOverride) {
    if (button) button.disabled = true;
    showToast("Preparing DTR download...", "info", 2000);
  }

  try {
    const attendanceRecords = recordsOverride || (await db.collection("attendance")
      .where("employeeId", "==", employee.uid)
      .get()).docs.map((doc) => doc.data());
    const recordsByDay = {};

    attendanceRecords.forEach((record) => {
      const timestamp = record.timestamp?.toDate();
      if (!timestamp || timestamp < fromDate || timestamp >= endExclusive) return;
      const key = toDateInput(timestamp);
      if (!recordsByDay[key]) recordsByDay[key] = [];
      recordsByDay[key].push(record);
    });

    const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const rows = [
      ["DAILY TIME RECORD (DTR)", "", "", "", "", "", "", "Cut-off Period:", `${_formatDtrDate(fromDate)} - ${_formatDtrDate(toDate)}`],
      ["Employee Name:", employee.name || "", "", "", "", "", "", "Work Schedule:", "Mon-Fri: 8:00 AM - 5:00 PM (1h Lunch) | Sat: 8:00 AM - 2:00 PM (Full Day)"],
      ["Designation:", employee.departmentName || ""],
      [],
      [
        "Date", "Day", "AM Check In", "AM Check Out", "PM Check In", "PM Check Out",
        "Total Hours Worked", "Late", "Undertime", "Regular OT (125%)",
        "Night Diff (10PM - 5AM)", "Total OT & ND", "Remarks"
      ]
    ];
    const dayRows = [];
    let totalRegularHours = 0;
    let totalLateMs = 0;
    let totalUndertimeMs = 0;
    let totalRegularOtMs = 0;
    let totalNightDiffMs = 0;
    let totalDaysWorked = 0;

    for (const date = new Date(fromDate); date <= toDate; date.setDate(date.getDate() + 1)) {
      const dayRecords = (recordsByDay[toDateInput(date)] || []).sort((a, b) =>
        a.timestamp.toDate() - b.timestamp.toDate()
      );
      const recordAt = (type, morning, last = false) => {
        const matches = dayRecords.filter((record) => {
          const timestamp = record.timestamp.toDate();
          return record.type === type && (timestamp.getHours() < 12) === morning;
        });
        return matches.length ? matches[last ? matches.length - 1 : 0] : null;
      };
      const amIn = recordAt("check_in", true);
      const amOut = recordAt("check_out", true, true);
      const pmIn = recordAt("check_in", false);
      const pmOut = recordAt("check_out", false, true);
      const intervals = [];
      let openCheckIn = null;
      let hasUnpairedRecord = false;

      dayRecords.forEach((record) => {
        if (record.type === "check_in") {
          if (openCheckIn) hasUnpairedRecord = true;
          else openCheckIn = record;
        } else if (record.type === "check_out") {
          if (openCheckIn) {
            intervals.push({ start: openCheckIn.timestamp.toDate(), end: record.timestamp.toDate() });
            openCheckIn = null;
          } else {
            hasUnpairedRecord = true;
          }
        }
      });
      if (openCheckIn) hasUnpairedRecord = true;

      const dayOfWeek = date.getDay();
      const isSaturday = dayOfWeek === 6;
      const isSunday = dayOfWeek === 0;
      const shiftStart = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 8);
      const shiftEnd = new Date(date.getFullYear(), date.getMonth(), date.getDate(), isSaturday ? 14 : 17);
      const scheduledMs = shiftEnd - shiftStart - (isSaturday ? 0 : 3600000);
      const complete = intervals.length > 0 && !hasUnpairedRecord;
      let workedMs = 0;
      let nightDiffMs = 0;

      if (complete) {
        intervals.forEach(({ start, end }) => {
          if (end <= start) return;
          workedMs += end - start;
          nightDiffMs += _dtrNightDiffMilliseconds(start, end);
          if (!isSaturday) {
            const lunchStart = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12);
            const lunchEnd = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 13);
            workedMs -= Math.max(0, Math.min(end, lunchEnd) - Math.max(start, lunchStart));
          }
        });
      }

      const regularHours = complete ? Math.round(Math.min(workedMs, scheduledMs) / 3600000) : 0;
      const lateMs = complete && intervals[0].start > shiftStart ? intervals[0].start - shiftStart : 0;
      const finalCheckout = intervals.length ? intervals[intervals.length - 1].end : null;
      const undertimeMs = complete && finalCheckout < shiftEnd ? shiftEnd - finalCheckout : 0;
      const regularOtMs = complete ? Math.max(0, workedMs - scheduledMs) : 0;
      let remark = "Regular Shift";
      if (isSunday) remark = "Rest Day";
      else if (!dayRecords.length) remark = "Absent / No Log";
      else if (!complete) remark = "Incomplete Log";
      else if (isSaturday) remark = "Full Day (Sat 8AM-2PM)";

      totalRegularHours += regularHours;
      totalLateMs += lateMs;
      totalUndertimeMs += undertimeMs;
      totalRegularOtMs += regularOtMs;
      totalNightDiffMs += nightDiffMs;
      if (complete) totalDaysWorked++;

      dayRows.push([
        new Date(date.getFullYear(), date.getMonth(), date.getDate()),
        dayNames[dayOfWeek],
        amIn ? _dtrTimeValue(amIn.timestamp.toDate()) : "-",
        amOut ? _dtrTimeValue(amOut.timestamp.toDate()) : "-",
        pmIn ? _dtrTimeValue(pmIn.timestamp.toDate()) : "-",
        pmOut ? _dtrTimeValue(pmOut.timestamp.toDate()) : "-",
        regularHours,
        _dtrDurationValue(lateMs),
        _dtrDurationValue(undertimeMs),
        _dtrDurationValue(regularOtMs),
        _dtrDurationValue(nightDiffMs),
        _dtrDurationValue(regularOtMs + nightDiffMs),
        remark
      ]);
    }

    rows.push(...dayRows);
    rows.push([
      "TOTAL", "", "", "", "", "", totalRegularHours,
      _dtrDurationValue(totalLateMs),
      _dtrDurationValue(totalUndertimeMs),
      _dtrDurationValue(totalRegularOtMs),
      _dtrDurationValue(totalNightDiffMs),
      _dtrDurationValue(totalRegularOtMs + totalNightDiffMs),
      ""
    ]);
    rows.push([
      "DECIMAL HOURS EQUIVALENT (FOR PAYROLL)", "", "", "", "", "", totalRegularHours,
      totalLateMs / 3600000,
      totalUndertimeMs / 3600000,
      totalRegularOtMs / 3600000,
      totalNightDiffMs / 3600000,
      (totalRegularOtMs + totalNightDiffMs) / 3600000,
      ""
    ]);
    rows.push([]);
    rows.push(["ATTENDANCE & PAYROLL SUMMARY"]);
    rows.push(["Total Days Worked (Complete Logs)", "", "", totalDaysWorked, "", "I certify on my honor that the above is a true and correct report of the hours of work performed."]);
    rows.push(["Total Regular Hours Worked (Whole Hrs)", "", "", totalRegularHours]);
    rows.push(["Total Late Duration", "", "", _dtrDurationValue(totalLateMs)]);
    rows.push(["Total Undertime Duration", "", "", _dtrDurationValue(totalUndertimeMs)]);
    rows.push(["Total Regular OT (125%) Duration", "", "", _dtrDurationValue(totalRegularOtMs)]);
    rows.push(["Payable Regular OT Hours (Decimal × 1.25)", "", "", (totalRegularOtMs / 3600000) * 1.25, "", "Employee Signature", "", "", "", "Verified By / Supervisor"]);
    rows.push(["Total Night Diff (10PM - 5AM) Duration", "", "", _dtrDurationValue(totalNightDiffMs)]);
    rows.push([]);
    rows.push(["", "", "____________________________", "", "", "", "", "____________________________"]);

    const worksheet = XLSX.utils.aoa_to_sheet(rows);
    const totalRow = 5 + dayRows.length;
    const decimalRow = totalRow + 1;
    worksheet["!cols"] = [
      { wch: 18 }, { wch: 7 }, { wch: 13 }, { wch: 13 }, { wch: 13 }, { wch: 13 },
      { wch: 17 }, { wch: 12 }, { wch: 12 }, { wch: 16 }, { wch: 18 }, { wch: 15 }, { wch: 25 }
    ];
    worksheet["!rows"] = rows.map((_, index) => ({
      hpt: index === 0 ? 24 : index === 4 ? 34 : index === 3 ? 8 : undefined
    }));
    worksheet["!merges"] = [
      { s: { r: 0, c: 0 }, e: { r: 0, c: 6 } },
      { s: { r: 0, c: 8 }, e: { r: 0, c: 12 } },
      { s: { r: 1, c: 1 }, e: { r: 1, c: 6 } },
      { s: { r: 1, c: 8 }, e: { r: 1, c: 12 } },
      { s: { r: 2, c: 1 }, e: { r: 2, c: 6 } },
      { s: { r: decimalRow, c: 0 }, e: { r: decimalRow, c: 5 } },
      { s: { r: decimalRow + 2, c: 0 }, e: { r: decimalRow + 2, c: 12 } },
      { s: { r: decimalRow + 3, c: 0 }, e: { r: decimalRow + 3, c: 2 } },
      { s: { r: decimalRow + 3, c: 5 }, e: { r: decimalRow + 3, c: 12 } },
      { s: { r: decimalRow + 4, c: 0 }, e: { r: decimalRow + 4, c: 2 } },
      { s: { r: decimalRow + 5, c: 0 }, e: { r: decimalRow + 5, c: 2 } },
      { s: { r: decimalRow + 6, c: 0 }, e: { r: decimalRow + 6, c: 2 } },
      { s: { r: decimalRow + 7, c: 0 }, e: { r: decimalRow + 7, c: 2 } },
      { s: { r: decimalRow + 8, c: 0 }, e: { r: decimalRow + 8, c: 2 } },
      { s: { r: decimalRow + 9, c: 0 }, e: { r: decimalRow + 9, c: 2 } }
    ];

    const thinBorder = {
      top: { style: "thin", color: { rgb: "D1D5DB" } },
      bottom: { style: "thin", color: { rgb: "D1D5DB" } },
      left: { style: "thin", color: { rgb: "D1D5DB" } },
      right: { style: "thin", color: { rgb: "D1D5DB" } }
    };
    const styleRange = (rowStart, rowEnd, colStart, colEnd, style) => {
      for (let row = rowStart; row <= rowEnd; row++) {
        for (let col = colStart; col <= colEnd; col++) {
          const cell = worksheet[XLSX.utils.encode_cell({ r: row, c: col })];
          if (cell) cell.s = style;
        }
      }
    };
    styleRange(0, 0, 0, 12, {
      font: { bold: true, color: { rgb: "FFFFFF" }, sz: 15 },
      fill: { patternType: "solid", fgColor: { rgb: "166534" } },
      alignment: { vertical: "center" }
    });
    styleRange(1, 2, 0, 0, { font: { bold: true } });
    styleRange(1, 1, 7, 7, { font: { bold: true } });
    styleRange(4, 4, 0, 12, {
      font: { bold: true, color: { rgb: "FFFFFF" } },
      fill: { patternType: "solid", fgColor: { rgb: "15803D" } },
      alignment: { horizontal: "center", vertical: "center", wrapText: true },
      border: thinBorder
    });
    styleRange(5, totalRow - 1, 0, 12, {
      border: thinBorder,
      alignment: { vertical: "center", horizontal: "center", wrapText: true }
    });
    styleRange(5, totalRow - 1, 12, 12, {
      border: thinBorder,
      alignment: { vertical: "center", horizontal: "left", wrapText: true }
    });
    styleRange(totalRow, totalRow, 0, 12, {
      font: { bold: true },
      fill: { patternType: "solid", fgColor: { rgb: "DCFCE7" } },
      border: thinBorder
    });
    styleRange(decimalRow, decimalRow, 0, 12, {
      font: { bold: true },
      fill: { patternType: "solid", fgColor: { rgb: "FEF3C7" } },
      border: thinBorder
    });
    styleRange(decimalRow + 2, decimalRow + 2, 0, 12, {
      font: { bold: true, color: { rgb: "FFFFFF" } },
      fill: { patternType: "solid", fgColor: { rgb: "15803D" } }
    });
    styleRange(decimalRow + 3, decimalRow + 9, 0, 12, { border: thinBorder });
    styleRange(decimalRow + 3, decimalRow + 9, 0, 0, { font: { bold: true } });
    styleRange(decimalRow + 3, decimalRow + 9, 3, 3, { alignment: { horizontal: "center" } });

    for (let row = 5; row < totalRow; row++) {
      worksheet[XLSX.utils.encode_cell({ r: row, c: 0 })].z = "yyyy-mm-dd";
      for (let col = 2; col <= 5; col++) {
        const cell = worksheet[XLSX.utils.encode_cell({ r: row, c: col })];
        if (cell && typeof cell.v === "number") cell.z = "hh:mm:ss";
      }
      for (let col = 7; col <= 11; col++) {
        const cell = worksheet[XLSX.utils.encode_cell({ r: row, c: col })];
        if (cell) cell.z = "[h]:mm:ss";
      }
    }
    for (let col = 7; col <= 11; col++) {
      worksheet[XLSX.utils.encode_cell({ r: totalRow, c: col })].z = "[h]:mm:ss";
      worksheet[XLSX.utils.encode_cell({ r: decimalRow, c: col })].z = "0.0000";
    }
    worksheet[XLSX.utils.encode_cell({ r: decimalRow, c: 6 })].z = "0.##";

    const workbook = workbookOverride || XLSX.utils.book_new();
    if (!workbookOverride) {
      workbook.Props = {
        Title: "Daily Time Record",
        Subject: `${employee.name || "Employee"} - ${_formatDtrDate(fromDate)} to ${_formatDtrDate(toDate)}`
      };
    }
    XLSX.utils.book_append_sheet(workbook, worksheet, sheetNameOverride || "DTR");
    if (!workbookOverride) {
      const safeName = (employee.name || "employee").replace(/[^\w-]+/g, "_");
      const fromLabel = `${fromDate.toLocaleDateString("en-US", { month: "short" })}${fromDay}`;
      const toLabel = `${toDate.toLocaleDateString("en-US", { month: "short" })}${toDay}`;
      XLSX.writeFile(workbook, `DTR_${safeName}_${fromLabel}_${toLabel}_${toYear}.xlsx`);
      showToast("DTR downloaded.", "success");
    }
    return workbook;
  } catch (err) {
    if (workbookOverride) throw err;
    console.error("DTR export error:", err);
    showToast(`Failed to download DTR: ${err.message || "Unknown error."}`, "error");
  } finally {
    if (!workbookOverride && button) button.disabled = false;
  }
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
