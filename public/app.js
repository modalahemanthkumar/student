const state = {
  activeView: 'dashboard',
  dashboardScope: 'all',
  attTab: 'mark',
  marksTab: 'entry',
  facultyList: [],
  activeFaculty: null,
  courses: [],
  students: [],
  attRoster: [],
  marksRows: [],
};

const VIEW_META = {
  dashboard: {
    title: 'Faculty Dashboard',
    subtitle: 'Real-time academic overview, attendance alerts & class performance',
  },
  students: {
    title: 'Student Registration & Directory',
    subtitle: 'Register students, manage academic records, and print transcripts',
  },
  attendance: {
    title: 'Attendance Tracker',
    subtitle: 'Mark daily course attendance and monitor 75% eligibility standing',
  },
  marks: {
    title: 'Marks & Grading',
    subtitle: 'Record assessment scores and inspect consolidated course gradebooks',
  },
  courses: {
    title: 'Courses & Faculty',
    subtitle: 'Manage curriculum catalog, credit weights, and faculty assignments',
  },
};

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function computeClientGrade(pct) {
  if (pct >= 90) return { grade: 'O', pass: true };
  if (pct >= 80) return { grade: 'A+', pass: true };
  if (pct >= 70) return { grade: 'A', pass: true };
  if (pct >= 60) return { grade: 'B+', pass: true };
  if (pct >= 50) return { grade: 'B', pass: true };
  if (pct >= 40) return { grade: 'C', pass: true };
  return { grade: 'F', pass: false };
}

function toast(message, type = 'success') {
  const container = document.getElementById('toastContainer');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => el.remove(), 3400);
}

async function api(url, options = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

function openModal(id) {
  document.getElementById(id).classList.remove('hidden');
}

function closeModal(id) {
  document.getElementById(id).classList.add('hidden');
}

function setActiveView(view) {
  state.activeView = view;
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.view === view);
  });
  document.querySelectorAll('.view').forEach((sec) => {
    sec.classList.toggle('active', sec.id === `view-${view}`);
  });
  document.getElementById('pageTitle').textContent = VIEW_META[view].title;
  document.getElementById('pageSubtitle').textContent = VIEW_META[view].subtitle;
  document.getElementById('sidebar').classList.remove('open');

  if (view === 'dashboard') loadDashboard();
  if (view === 'students') loadStudents();
  if (view === 'attendance') {
    if (state.attTab === 'mark') loadAttendanceRoster();
    else loadAttendanceSummary();
  }
  if (view === 'marks') {
    if (state.marksTab === 'entry') loadMarksEntry();
    else loadCourseGradebook();
  }
  if (view === 'courses') loadCoursesView();
}

function renderFacultyCard() {
  const f = state.activeFaculty;
  if (!f) return;
  const initials = f.name
    .replace(/^(Dr\.|Prof\.)\s*/i, '')
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase();
  document.getElementById('sidebarAvatar').textContent = initials || 'FC';
  document.getElementById('sidebarFacultyName').textContent = f.name;
  document.getElementById('sidebarFacultyRole').textContent = `${f.department} · ${f.role === 'admin' ? 'HOD / Admin' : 'Faculty'}`;
  document.getElementById('facultySwitcher').value = String(f.id);
}

function populateCourseSelectors() {
  const selectIds = ['attCourseSelect', 'marksCourseSelect', 'gradebookCourseSelect'];
  for (const id of selectIds) {
    const sel = document.getElementById(id);
    const prev = sel.value;
    sel.innerHTML = state.courses
      .map((c) => `<option value="${c.id}">${esc(c.code)} — ${esc(c.title)} (${esc(c.department)} S${c.semester})</option>`)
      .join('');
    if (prev && state.courses.some((c) => String(c.id) === prev)) {
      sel.value = prev;
    }
  }

  const summaryCourse = document.getElementById('attSummaryCourseSelect');
  const prevSummary = summaryCourse.value;
  summaryCourse.innerHTML = `<option value="">All Courses</option>` + state.courses
    .map((c) => `<option value="${c.id}">${esc(c.code)} — ${esc(c.title)}</option>`)
    .join('');
  summaryCourse.value = prevSummary;
}

// ==========================================
// DASHBOARD
// ==========================================
async function loadDashboard() {
  const facultyParam = state.dashboardScope === 'mine' && state.activeFaculty
    ? `?faculty_id=${state.activeFaculty.id}`
    : '';

  const data = await api(`/api/dashboard${facultyParam}`);
  const { kpis, courses, low_attendance_students, department_stats, notices } = data;

  document.getElementById('dashboardKpis').innerHTML = `
    <div class="kpi-card">
      <div class="kpi-label"><span>Active Students</span><span class="badge badge-primary">${kpis.course_count} Courses</span></div>
      <div class="kpi-value">${kpis.active_students}</div>
      <div class="kpi-foot">${kpis.total_students} total registered on campus</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label"><span>Overall Attendance</span><span class="badge ${kpis.overall_attendance_pct >= 75 ? 'badge-success' : 'badge-warning'}">${kpis.overall_attendance_pct >= 75 ? 'Healthy' : 'Below Target'}</span></div>
      <div class="kpi-value">${kpis.overall_attendance_pct}%</div>
      <div class="kpi-foot">75% minimum eligibility benchmark</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label"><span>Avg Evaluation Score</span><span class="badge badge-success">${kpis.pass_rate_pct}% Pass</span></div>
      <div class="kpi-value">${kpis.avg_marks_pct}%</div>
      <div class="kpi-foot">Across recorded internals, labs &amp; finals</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label"><span>Attendance Alerts</span><span class="badge ${kpis.low_attendance_count > 0 ? 'badge-danger' : 'badge-success'}">${kpis.low_attendance_count > 0 ? 'Action Needed' : 'All Clear'}</span></div>
      <div class="kpi-value">${kpis.low_attendance_count}</div>
      <div class="kpi-foot">Active students under 75% attendance</div>
    </div>
  `;

  const chartContainer = document.getElementById('courseChartContainer');
  if (courses.length === 0) {
    chartContainer.innerHTML = `<div class="empty-state">No courses assigned to this faculty profile.</div>`;
  } else {
    chartContainer.innerHTML = courses.map((c) => {
      const att = c.avg_attendance ?? 0;
      const marks = c.avg_marks ?? 0;
      return `
        <div>
          <div class="chart-item-head">
            <span class="chart-item-title">${esc(c.code)} · ${esc(c.title)}</span>
            <span class="chart-item-meta">Att ${att}% · Score ${marks}% · ${c.enrolled_count} students</span>
          </div>
          <div class="dual-bar">
            <div class="bar-track" title="Attendance ${att}%"><div class="bar-fill-att" style="width:${att}%"></div></div>
            <div class="bar-track" title="Average Marks ${marks}%"><div class="bar-fill-marks" style="width:${marks}%"></div></div>
          </div>
        </div>
      `;
    }).join('');
  }

  const maxDept = Math.max(1, ...department_stats.map((d) => d.student_count));
  document.getElementById('deptDistributionContainer').innerHTML = department_stats.map((d) => `
    <div>
      <div class="dept-row-head">
        <span>${esc(d.department)}</span>
        <span>${d.active_count} Active / ${d.student_count} Total</span>
      </div>
      <div class="bar-track">
        <div class="bar-fill-att" style="width:${Math.round((d.student_count / maxDept) * 100)}%"></div>
      </div>
    </div>
  `).join('');

  document.getElementById('watchlistCountBadge').textContent = `${low_attendance_students.length} Alerts`;
  const watchlistBody = document.getElementById('watchlistTableBody');
  if (low_attendance_students.length === 0) {
    watchlistBody.innerHTML = `<tr><td colspan="6" class="empty-state">No students are currently below 75% attendance.</td></tr>`;
  } else {
    watchlistBody.innerHTML = low_attendance_students.map((s) => `
      <tr>
        <td class="mono">${esc(s.roll_no)}</td>
        <td><strong>${esc(s.name)}</strong></td>
        <td>${esc(s.department)} · S${s.semester}</td>
        <td>${s.attended_classes}/${s.total_classes}</td>
        <td><span class="badge badge-danger">${s.attendance_pct}%</span></td>
        <td class="text-right"><button class="btn btn-secondary btn-sm" data-profile-id="${s.id}">Profile</button></td>
      </tr>
    `).join('');
  }

  const noticesContainer = document.getElementById('noticesContainer');
  if (notices.length === 0) {
    noticesContainer.innerHTML = `<div class="empty-state">No campus notices published yet.</div>`;
  } else {
    const catBadge = {
      Exam: 'badge-danger',
      Attendance: 'badge-warning',
      Event: 'badge-info',
      Academic: 'badge-primary',
    };
    noticesContainer.innerHTML = notices.map((n) => `
      <div class="notice-item">
        <div class="notice-top">
          <span class="notice-title">${esc(n.title)}</span>
          <span class="badge ${catBadge[n.category] || 'badge-neutral'}">${esc(n.category)}</span>
        </div>
        <p class="notice-body">${esc(n.body)}</p>
        <div class="notice-foot">
          <span>Posted by ${esc(n.author_name || 'Administration')} · ${esc(n.created_at.slice(0, 10))}</span>
          <button class="btn btn-danger-ghost btn-sm" data-delete-notice="${n.id}">Remove</button>
        </div>
      </div>
    `).join('');
  }
}

// ==========================================
// STUDENTS
// ==========================================
async function loadStudents() {
  const params = new URLSearchParams();
  const search = document.getElementById('studentSearchInput').value.trim();
  const dept = document.getElementById('studentDeptFilter').value;
  const sem = document.getElementById('studentSemFilter').value;
  const status = document.getElementById('studentStatusFilter').value;
  if (search) params.set('search', search);
  if (dept) params.set('department', dept);
  if (sem) params.set('semester', sem);
  if (status) params.set('status', status);

  const data = await api(`/api/students?${params.toString()}`);
  state.students = data.students;

  const tbody = document.getElementById('studentsTableBody');
  if (state.students.length === 0) {
    tbody.innerHTML = `<tr><td colspan="8" class="empty-state">No matching students found.</td></tr>`;
    return;
  }

  tbody.innerHTML = state.students.map((s) => {
    const attBadge = s.attendance_pct === null
      ? `<span class="badge badge-neutral">N/A</span>`
      : `<span class="badge ${s.attendance_pct < 75 ? 'badge-danger' : 'badge-success'}">${s.attendance_pct}%</span>`;
    const scoreBadge = s.avg_marks_pct === null
      ? `<span class="badge badge-neutral">N/A</span>`
      : `<span class="badge ${s.avg_marks_pct < 40 ? 'badge-danger' : 'badge-primary'}">${s.avg_marks_pct}%</span>`;
    const statusBadge = s.status === 'Active'
      ? 'badge-success'
      : s.status === 'Graduated'
        ? 'badge-info'
        : 'badge-neutral';

    return `
      <tr>
        <td class="mono">${esc(s.roll_no)}</td>
        <td>
          <strong>${esc(s.name)}</strong>
          <div class="card-sub">${esc(s.email)}</div>
        </td>
        <td>${esc(s.department)}</td>
        <td>Sem ${s.semester} · Sec ${esc(s.section)}</td>
        <td>${attBadge}</td>
        <td>${scoreBadge}</td>
        <td><span class="badge ${statusBadge}">${esc(s.status)}</span></td>
        <td class="text-right">
          <button class="btn btn-secondary btn-sm" data-profile-id="${s.id}">Transcript</button>
          <button class="btn btn-secondary btn-sm" data-edit-student="${s.id}">Edit</button>
          <button class="btn btn-danger-ghost btn-sm" data-delete-student="${s.id}">Delete</button>
        </td>
      </tr>
    `;
  }).join('');
}

function openStudentModal(student = null) {
  document.getElementById('studentFormId').value = student ? student.id : '';
  document.getElementById('studentModalTitle').textContent = student ? `Edit Student · ${student.roll_no}` : 'Register New Student';
  document.getElementById('studentFormSubmitBtn').textContent = student ? 'Save Changes' : 'Register Student';

  document.getElementById('stRollNo').value = student?.roll_no || '';
  document.getElementById('stName').value = student?.name || '';
  document.getElementById('stEmail').value = student?.email || '';
  document.getElementById('stPhone').value = student?.phone || '';
  document.getElementById('stDepartment').value = student?.department || 'CSE';
  document.getElementById('stSemester').value = String(student?.semester || 3);
  document.getElementById('stSection').value = student?.section || 'A';
  document.getElementById('stStatus').value = student?.status || 'Active';
  document.getElementById('stDob').value = student?.dob || '';
  document.getElementById('stGender').value = student?.gender || 'Female';
  document.getElementById('stGuardianName').value = student?.guardian_name || '';
  document.getElementById('stGuardianPhone').value = student?.guardian_phone || '';
  document.getElementById('stAddress').value = student?.address || '';
  openModal('studentModal');
}

async function openStudentProfile(studentId) {
  const data = await api(`/api/students/${studentId}`);
  const { student: s, attendance, academics } = data;

  const body = document.getElementById('profileModalBody');
  body.innerHTML = `
    <div class="profile-header">
      <div>
        <div class="mono" style="color:var(--primary);font-weight:700">${esc(s.roll_no)}</div>
        <h3 style="margin:2px 0;font-size:20px">${esc(s.name)}</h3>
        <div class="card-sub">${esc(s.department)} · Semester ${s.semester} · Section ${esc(s.section)} · Status: <strong>${esc(s.status)}</strong></div>
      </div>
      <div class="profile-summary-pills">
        <div class="stat-box">
          <div class="stat-box-label">Attendance</div>
          <div class="stat-box-val" style="color:${attendance.percentage !== null && attendance.percentage < 75 ? 'var(--danger)' : 'var(--success)'}">
            ${attendance.percentage !== null ? `${attendance.percentage}%` : 'N/A'}
          </div>
        </div>
        <div class="stat-box">
          <div class="stat-box-label">Avg Score</div>
          <div class="stat-box-val">${academics.average_percentage !== null ? `${academics.average_percentage}%` : 'N/A'}</div>
        </div>
        <div class="stat-box">
          <div class="stat-box-label">SGPA</div>
          <div class="stat-box-val" style="color:var(--primary)">${academics.sgpa !== null ? academics.sgpa.toFixed(2) : 'N/A'}</div>
        </div>
      </div>
    </div>

    <div class="meta-grid">
      <div class="meta-item"><span>Email</span>${esc(s.email)}</div>
      <div class="meta-item"><span>Phone</span>${esc(s.phone || '—')}</div>
      <div class="meta-item"><span>Date of Birth / Gender</span>${esc(s.dob || '—')} · ${esc(s.gender || '—')}</div>
      <div class="meta-item"><span>Guardian</span>${esc(s.guardian_name || '—')} (${esc(s.guardian_phone || '—')})</div>
      <div class="meta-item"><span>Enrolled</span>${esc(s.enrollment_date)}</div>
      <div class="meta-item"><span>Address</span>${esc(s.address || '—')}</div>
    </div>

    <div class="profile-section">
      <h3>Course-wise Attendance Breakdown</h3>
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>Code</th><th>Course</th><th>Held</th><th>Attended</th><th>Absences</th><th>Attendance %</th></tr></thead>
          <tbody>
            ${attendance.by_course.length === 0
              ? `<tr><td colspan="6" class="empty-state">No attendance records recorded yet.</td></tr>`
              : attendance.by_course.map((c) => `
                <tr>
                  <td class="mono">${esc(c.code)}</td>
                  <td>${esc(c.title)}</td>
                  <td>${c.total_classes}</td>
                  <td>${c.attended_classes}</td>
                  <td>${c.absent_count}</td>
                  <td><span class="badge ${c.percentage < 75 ? 'badge-danger' : 'badge-success'}">${c.percentage}%</span></td>
                </tr>
              `).join('')}
          </tbody>
        </table>
      </div>
    </div>

    <div class="profile-section">
      <h3>Academic Marks &amp; Grade Report</h3>
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>Code</th><th>Course</th><th>Credits</th><th>Assessments</th><th>Total</th><th>%</th><th>Grade</th></tr></thead>
          <tbody>
            ${academics.courses.length === 0
              ? `<tr><td colspan="7" class="empty-state">No marks recorded yet.</td></tr>`
              : academics.courses.map((c) => `
                <tr>
                  <td class="mono">${esc(c.code)}</td>
                  <td>${esc(c.title)}</td>
                  <td>${c.credits}</td>
                  <td>${c.assessments.map((a) => `<span class="badge badge-neutral" style="margin:2px">${esc(a.exam_type)}: ${a.obtained_marks}/${a.max_marks}</span>`).join('')}</td>
                  <td><strong>${c.total_obtained} / ${c.total_max}</strong></td>
                  <td>${c.percentage}%</td>
                  <td><span class="badge ${c.pass ? 'badge-success' : 'badge-danger'}">${esc(c.grade)}</span></td>
                </tr>
              `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
  openModal('profileModal');
}

// ==========================================
// ATTENDANCE
// ==========================================
function updateAttendanceStrip() {
  const counts = { Present: 0, Absent: 0, Late: 0, Excused: 0, Unmarked: 0 };
  for (const row of state.attRoster) {
    if (counts[row.status] !== undefined) counts[row.status] += 1;
    else counts.Unmarked += 1;
  }
  document.getElementById('attRosterStrip').innerHTML = `
    <span>Roster: ${state.attRoster.length} students</span>
    <span style="color:var(--success)">Present: ${counts.Present}</span>
    <span style="color:var(--danger)">Absent: ${counts.Absent}</span>
    <span style="color:var(--warning)">Late: ${counts.Late}</span>
    <span style="color:var(--info)">Excused: ${counts.Excused}</span>
    ${counts.Unmarked > 0 ? `<span style="color:var(--text-muted)">Unmarked (defaults to Present on save): ${counts.Unmarked}</span>` : ''}
  `;
}

function renderAttendanceRoster() {
  const tbody = document.getElementById('attRosterBody');
  if (state.attRoster.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" class="empty-state">No active students enrolled in this course's department &amp; semester.</td></tr>`;
    updateAttendanceStrip();
    return;
  }

  const statuses = ['Present', 'Absent', 'Late', 'Excused'];
  tbody.innerHTML = state.attRoster.map((r, idx) => {
    const activeStatus = r.status || 'Present';
    r.status = activeStatus;
    const pctBadge = r.attendance_pct === null
      ? `<span class="badge badge-neutral">New</span>`
      : `<span class="badge ${r.attendance_pct < 75 ? 'badge-danger' : 'badge-success'}">${r.attendance_pct}% (${r.attended_classes}/${r.total_classes})</span>`;

    return `
      <tr>
        <td class="mono">${esc(r.roll_no)}</td>
        <td><strong>${esc(r.name)}</strong></td>
        <td>${esc(r.section)}</td>
        <td>${pctBadge}</td>
        <td>
          <div class="status-pills" data-row-idx="${idx}">
            ${statuses.map((st) => `
              <button type="button" class="pill-btn ${activeStatus === st ? 'active' : ''}" data-status="${st}">${st}</button>
            `).join('')}
          </div>
        </td>
        <td>
          <input type="text" class="att-remark-input" data-row-idx="${idx}" value="${esc(r.remarks || '')}" placeholder="Optional note..." style="width:100%" />
        </td>
      </tr>
    `;
  }).join('');

  updateAttendanceStrip();
}

async function loadAttendanceRoster() {
  const courseId = document.getElementById('attCourseSelect').value;
  const date = document.getElementById('attDateInput').value;
  if (!courseId || !date) return;

  const data = await api(`/api/attendance?course_id=${courseId}&date=${date}`);
  state.attRoster = data.roster;

  const chips = document.getElementById('recentDateChips');
  chips.innerHTML = data.recent_dates.slice(0, 5).map((d) => `
    <button type="button" class="date-chip ${d === date ? 'active' : ''}" data-pick-date="${d}">${d}</button>
  `).join('');

  renderAttendanceRoster();
}

async function loadAttendanceSummary() {
  const dept = document.getElementById('attSummaryDeptSelect').value;
  const courseId = document.getElementById('attSummaryCourseSelect').value;
  const params = new URLSearchParams();
  if (dept) params.set('department', dept);
  if (courseId) params.set('course_id', courseId);

  const data = await api(`/api/attendance/summary?${params.toString()}`);
  const tbody = document.getElementById('attSummaryBody');
  if (data.summary.length === 0) {
    tbody.innerHTML = `<tr><td colspan="8" class="empty-state">No attendance records match this filter.</td></tr>`;
    return;
  }

  tbody.innerHTML = data.summary.map((s) => `
    <tr>
      <td class="mono">${esc(s.roll_no)}</td>
      <td><strong>${esc(s.name)}</strong></td>
      <td>${esc(s.department)} · S${s.semester} (${esc(s.section)})</td>
      <td>${s.total_classes}</td>
      <td>${s.attended_classes}</td>
      <td>${s.absent_count}</td>
      <td><strong>${s.percentage}%</strong></td>
      <td><span class="badge ${s.percentage < 75 ? 'badge-danger' : 'badge-success'}">${s.percentage < 75 ? 'Defaulter (<75%)' : 'Eligible'}</span></td>
    </tr>
  `).join('');
}

// ==========================================
// MARKS & GRADING
// ==========================================
async function loadMarksEntry() {
  const courseId = document.getElementById('marksCourseSelect').value;
  const examType = document.getElementById('marksExamSelect').value;
  if (!courseId || !examType) return;

  const data = await api(`/api/marks?course_id=${courseId}&exam_type=${encodeURIComponent(examType)}`);
  state.marksRows = data.rows;

  const existingMax = data.rows.find((r) => r.max_marks)?.max_marks;
  if (existingMax) {
    document.getElementById('marksMaxInput').value = existingMax;
  } else {
    const defaults = { 'Internal 1': 25, 'Internal 2': 25, Assignment: 10, Lab: 20, Final: 100 };
    document.getElementById('marksMaxInput').value = defaults[examType] || 25;
  }

  renderMarksEntryRows();
}

function renderMarksEntryRows() {
  const maxMarks = Number(document.getElementById('marksMaxInput').value) || 25;
  const tbody = document.getElementById('marksEntryBody');
  if (state.marksRows.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" class="empty-state">No active students enrolled for this course.</td></tr>`;
    return;
  }

  tbody.innerHTML = state.marksRows.map((r, idx) => {
    const val = r.obtained_marks !== null && r.obtained_marks !== undefined ? r.obtained_marks : '';
    const hasVal = val !== '';
    const num = Number(val);
    const valid = hasVal && Number.isFinite(num) && num >= 0 && num <= maxMarks;
    const pct = valid ? Math.round((num / maxMarks) * 1000) / 10 : null;
    const g = pct !== null ? computeClientGrade(pct) : null;

    return `
      <tr>
        <td class="mono">${esc(r.roll_no)}</td>
        <td><strong>${esc(r.name)}</strong></td>
        <td>${esc(r.section)}</td>
        <td>
          <input
            type="number"
            class="marks-input ${hasVal && !valid ? 'invalid' : ''}"
            data-marks-idx="${idx}"
            min="0"
            max="${maxMarks}"
            step="0.5"
            value="${val}"
            placeholder="0 - ${maxMarks}"
          />
          <span class="card-sub">/ ${maxMarks}</span>
        </td>
        <td id="marksPct-${idx}">${pct !== null ? `${pct}%` : '—'}</td>
        <td id="marksGrade-${idx}">${g ? `<span class="badge ${g.pass ? 'badge-primary' : 'badge-danger'}">${g.grade}</span>` : '—'}</td>
        <td id="marksRes-${idx}">${g ? `<span class="badge ${g.pass ? 'badge-success' : 'badge-danger'}">${g.pass ? 'Pass' : 'Fail'}</span>` : '—'}</td>
      </tr>
    `;
  }).join('');
}

async function loadCourseGradebook() {
  const courseId = document.getElementById('gradebookCourseSelect').value;
  if (!courseId) return;

  const data = await api(`/api/marks?course_id=${courseId}`);
  const tbody = document.getElementById('gradebookBody');
  if (data.gradebook.length === 0) {
    tbody.innerHTML = `<tr><td colspan="10" class="empty-state">No active students enrolled for this course.</td></tr>`;
    return;
  }

  const fmt = (ex) => (ex ? `${ex.obtained}/${ex.max}` : '—');
  tbody.innerHTML = data.gradebook.map((row) => `
    <tr>
      <td class="mono">${esc(row.roll_no)}</td>
      <td><strong>${esc(row.name)}</strong></td>
      <td>${fmt(row.exams['Internal 1'])}</td>
      <td>${fmt(row.exams['Internal 2'])}</td>
      <td>${fmt(row.exams['Assignment'])}</td>
      <td>${fmt(row.exams['Lab'])}</td>
      <td>${fmt(row.exams['Final'])}</td>
      <td><strong>${row.total_max ? `${row.total_obtained}/${row.total_max}` : '—'}</strong></td>
      <td>${row.percentage !== null ? `${row.percentage}%` : '—'}</td>
      <td>${row.grade !== '-' ? `<span class="badge ${row.pass ? 'badge-success' : 'badge-danger'}">${row.grade}</span>` : '—'}</td>
    </tr>
  `).join('');
}

// ==========================================
// COURSES
// ==========================================
async function loadCoursesView() {
  const data = await api('/api/courses');
  state.courses = data.courses;
  populateCourseSelectors();

  const tbody = document.getElementById('coursesTableBody');
  tbody.innerHTML = state.courses.map((c) => `
    <tr>
      <td class="mono"><strong>${esc(c.code)}</strong></td>
      <td>${esc(c.title)}</td>
      <td>${esc(c.department)}</td>
      <td>Semester ${c.semester}</td>
      <td>${c.credits}</td>
      <td>${esc(c.faculty_name || 'Unassigned')}</td>
      <td><span class="badge badge-primary">${c.enrolled_count} students</span></td>
    </tr>
  `).join('');
}

// ==========================================
// INITIALIZATION & EVENT WIRING
// ==========================================
async function init() {
  const today = new Date().toISOString().slice(0, 10);
  document.getElementById('todayDatePill').textContent = new Date().toLocaleDateString('en-US', {
    weekday: 'short', month: 'short', day: 'numeric', year: 'numeric',
  });
  document.getElementById('attDateInput').value = today;

  const [facRes, courseRes] = await Promise.all([api('/api/faculty'), api('/api/courses')]);
  state.facultyList = facRes.faculty;
  state.courses = courseRes.courses;
  state.activeFaculty = state.facultyList[0] || null;

  const switcher = document.getElementById('facultySwitcher');
  switcher.innerHTML = state.facultyList
    .map((f) => `<option value="${f.id}">${esc(f.name)} (${esc(f.department)})</option>`)
    .join('');

  document.getElementById('cFaculty').innerHTML = `<option value="">Unassigned</option>` + state.facultyList
    .map((f) => `<option value="${f.id}">${esc(f.name)} (${esc(f.department)})</option>`)
    .join('');

  renderFacultyCard();
  populateCourseSelectors();
  await loadDashboard();

  // Sidebar navigation
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => setActiveView(btn.dataset.view));
  });
  document.getElementById('mobileMenuBtn').addEventListener('click', () => {
    document.getElementById('sidebar').classList.toggle('open');
  });

  // Faculty switcher & login
  switcher.addEventListener('change', () => {
    const id = Number(switcher.value);
    state.activeFaculty = state.facultyList.find((f) => f.id === id) || state.activeFaculty;
    renderFacultyCard();
    if (state.activeView === 'dashboard') loadDashboard();
    toast(`Switched active profile to ${state.activeFaculty.name}`);
  });

  document.getElementById('openLoginBtn').addEventListener('click', () => openModal('loginModal'));
  document.getElementById('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const email = document.getElementById('loginEmail').value;
      const password = document.getElementById('loginPassword').value;
      const res = await api('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      state.activeFaculty = res.faculty;
      renderFacultyCard();
      closeModal('loginModal');
      toast(`Authenticated as ${res.faculty.name}`);
      if (state.activeView === 'dashboard') loadDashboard();
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  // Dashboard scope & notices
  document.getElementById('scopeAllBtn').addEventListener('click', () => {
    state.dashboardScope = 'all';
    document.getElementById('scopeAllBtn').classList.add('active');
    document.getElementById('scopeMineBtn').classList.remove('active');
    loadDashboard();
  });
  document.getElementById('scopeMineBtn').addEventListener('click', () => {
    state.dashboardScope = 'mine';
    document.getElementById('scopeMineBtn').classList.add('active');
    document.getElementById('scopeAllBtn').classList.remove('active');
    loadDashboard();
  });

  document.getElementById('postNoticeBtn').addEventListener('click', () => openModal('noticeModal'));
  document.getElementById('noticeForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/notices', {
        method: 'POST',
        body: JSON.stringify({
          title: document.getElementById('nTitle').value,
          category: document.getElementById('nCategory').value,
          body: document.getElementById('nBody').value,
          posted_by: state.activeFaculty?.id,
        }),
      });
      document.getElementById('noticeForm').reset();
      closeModal('noticeModal');
      toast('Notice published to campus board');
      loadDashboard();
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  // Global delegated clicks (profile modal, edit/delete student, delete notice)
  document.body.addEventListener('click', async (e) => {
    const closeTarget = e.target.closest('[data-close-modal]');
    if (closeTarget) {
      closeModal(closeTarget.dataset.closeModal);
      return;
    }
    const profileBtn = e.target.closest('[data-profile-id]');
    if (profileBtn) {
      try {
        await openStudentProfile(Number(profileBtn.dataset.profileId));
      } catch (err) {
        toast(err.message, 'error');
      }
      return;
    }
    const editStudentBtn = e.target.closest('[data-edit-student]');
    if (editStudentBtn) {
      const id = Number(editStudentBtn.dataset.editStudent);
      const st = state.students.find((s) => s.id === id);
      if (st) openStudentModal(st);
      return;
    }
    const delStudentBtn = e.target.closest('[data-delete-student]');
    if (delStudentBtn) {
      const id = Number(delStudentBtn.dataset.deleteStudent);
      const st = state.students.find((s) => s.id === id);
      if (!st || !confirm(`Remove student ${st.name} (${st.roll_no}) and all their attendance/marks?`)) return;
      try {
        await api(`/api/students/${id}`, { method: 'DELETE' });
        toast(`Removed ${st.name}`);
        loadStudents();
      } catch (err) {
        toast(err.message, 'error');
      }
      return;
    }
    const delNoticeBtn = e.target.closest('[data-delete-notice]');
    if (delNoticeBtn) {
      try {
        await api(`/api/notices/${Number(delNoticeBtn.dataset.deleteNotice)}`, { method: 'DELETE' });
        toast('Notice removed');
        loadDashboard();
      } catch (err) {
        toast(err.message, 'error');
      }
    }
  });

  // Quick register & Students filters
  document.getElementById('quickRegisterBtn').addEventListener('click', () => openStudentModal());
  document.getElementById('openRegisterStudentBtn').addEventListener('click', () => openStudentModal());
  document.getElementById('printTranscriptBtn').addEventListener('click', () => window.print());

  ['studentSearchInput', 'studentDeptFilter', 'studentSemFilter', 'studentStatusFilter'].forEach((id) => {
    document.getElementById(id).addEventListener(id === 'studentSearchInput' ? 'input' : 'change', () => {
      loadStudents();
    });
  });

  document.getElementById('studentForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('studentFormId').value;
    const payload = {
      roll_no: document.getElementById('stRollNo').value,
      name: document.getElementById('stName').value,
      email: document.getElementById('stEmail').value,
      phone: document.getElementById('stPhone').value,
      department: document.getElementById('stDepartment').value,
      semester: Number(document.getElementById('stSemester').value),
      section: document.getElementById('stSection').value,
      status: document.getElementById('stStatus').value,
      dob: document.getElementById('stDob').value,
      gender: document.getElementById('stGender').value,
      guardian_name: document.getElementById('stGuardianName').value,
      guardian_phone: document.getElementById('stGuardianPhone').value,
      address: document.getElementById('stAddress').value,
    };

    try {
      if (id) {
        await api(`/api/students/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
        toast('Student record updated');
      } else {
        await api('/api/students', { method: 'POST', body: JSON.stringify(payload) });
        toast('New student registered');
      }
      closeModal('studentModal');
      if (state.activeView === 'students') loadStudents();
      if (state.activeView === 'dashboard') loadDashboard();
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  // Attendance handlers
  document.getElementById('attTabMarkBtn').addEventListener('click', () => {
    state.attTab = 'mark';
    document.getElementById('attTabMarkBtn').classList.add('active');
    document.getElementById('attTabSummaryBtn').classList.remove('active');
    document.getElementById('attMarkPane').classList.remove('hidden');
    document.getElementById('attSummaryPane').classList.add('hidden');
    loadAttendanceRoster();
  });
  document.getElementById('attTabSummaryBtn').addEventListener('click', () => {
    state.attTab = 'summary';
    document.getElementById('attTabSummaryBtn').classList.add('active');
    document.getElementById('attTabMarkBtn').classList.remove('active');
    document.getElementById('attSummaryPane').classList.remove('hidden');
    document.getElementById('attMarkPane').classList.add('hidden');
    loadAttendanceSummary();
  });

  document.getElementById('attCourseSelect').addEventListener('change', loadAttendanceRoster);
  document.getElementById('attDateInput').addEventListener('change', loadAttendanceRoster);
  document.getElementById('attSummaryDeptSelect').addEventListener('change', loadAttendanceSummary);
  document.getElementById('attSummaryCourseSelect').addEventListener('change', loadAttendanceSummary);

  document.getElementById('recentDateChips').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-pick-date]');
    if (!btn) return;
    document.getElementById('attDateInput').value = btn.dataset.pickDate;
    loadAttendanceRoster();
  });

  document.getElementById('attRosterBody').addEventListener('click', (e) => {
    const pill = e.target.closest('.pill-btn');
    if (!pill) return;
    const group = pill.closest('.status-pills');
    const idx = Number(group.dataset.rowIdx);
    state.attRoster[idx].status = pill.dataset.status;
    group.querySelectorAll('.pill-btn').forEach((b) => b.classList.toggle('active', b === pill));
    updateAttendanceStrip();
  });

  document.getElementById('attRosterBody').addEventListener('input', (e) => {
    const input = e.target.closest('.att-remark-input');
    if (!input) return;
    state.attRoster[Number(input.dataset.rowIdx)].remarks = input.value;
  });

  document.getElementById('markAllPresentBtn').addEventListener('click', () => {
    state.attRoster.forEach((r) => { r.status = 'Present'; });
    renderAttendanceRoster();
  });
  document.getElementById('markAllAbsentBtn').addEventListener('click', () => {
    state.attRoster.forEach((r) => { r.status = 'Absent'; });
    renderAttendanceRoster();
  });

  document.getElementById('saveAttendanceBtn').addEventListener('click', async () => {
    if (state.attRoster.length === 0) return toast('No students in roster', 'error');
    const course_id = Number(document.getElementById('attCourseSelect').value);
    const date = document.getElementById('attDateInput').value;
    try {
      await api('/api/attendance/bulk', {
        method: 'POST',
        body: JSON.stringify({
          course_id,
          date,
          marked_by: state.activeFaculty?.id,
          records: state.attRoster.map((r) => ({
            student_id: r.student_id,
            status: r.status || 'Present',
            remarks: r.remarks || '',
          })),
        }),
      });
      toast(`Saved attendance for ${state.attRoster.length} students (${date})`);
      loadAttendanceRoster();
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  // Marks handlers
  document.getElementById('marksTabEntryBtn').addEventListener('click', () => {
    state.marksTab = 'entry';
    document.getElementById('marksTabEntryBtn').classList.add('active');
    document.getElementById('marksTabGradebookBtn').classList.remove('active');
    document.getElementById('marksEntryPane').classList.remove('hidden');
    document.getElementById('marksGradebookPane').classList.add('hidden');
    loadMarksEntry();
  });
  document.getElementById('marksTabGradebookBtn').addEventListener('click', () => {
    state.marksTab = 'gradebook';
    document.getElementById('marksTabGradebookBtn').classList.add('active');
    document.getElementById('marksTabEntryBtn').classList.remove('active');
    document.getElementById('marksGradebookPane').classList.remove('hidden');
    document.getElementById('marksEntryPane').classList.add('hidden');
    loadCourseGradebook();
  });

  document.getElementById('marksCourseSelect').addEventListener('change', loadMarksEntry);
  document.getElementById('marksExamSelect').addEventListener('change', loadMarksEntry);
  document.getElementById('marksMaxInput').addEventListener('input', renderMarksEntryRows);
  document.getElementById('gradebookCourseSelect').addEventListener('change', loadCourseGradebook);

  document.getElementById('marksEntryBody').addEventListener('input', (e) => {
    const input = e.target.closest('.marks-input');
    if (!input) return;
    const idx = Number(input.dataset.marksIdx);
    const maxMarks = Number(document.getElementById('marksMaxInput').value) || 25;
    const raw = input.value.trim();

    if (raw === '') {
      state.marksRows[idx].obtained_marks = null;
      input.classList.remove('invalid');
      document.getElementById(`marksPct-${idx}`).textContent = '—';
      document.getElementById(`marksGrade-${idx}`).textContent = '—';
      document.getElementById(`marksRes-${idx}`).textContent = '—';
      return;
    }

    const num = Number(raw);
    state.marksRows[idx].obtained_marks = num;
    const valid = Number.isFinite(num) && num >= 0 && num <= maxMarks;
    input.classList.toggle('invalid', !valid);

    if (!valid) {
      document.getElementById(`marksPct-${idx}`).textContent = 'Invalid';
      document.getElementById(`marksGrade-${idx}`).textContent = '—';
      document.getElementById(`marksRes-${idx}`).textContent = '—';
      return;
    }

    const pct = Math.round((num / maxMarks) * 1000) / 10;
    const g = computeClientGrade(pct);
    document.getElementById(`marksPct-${idx}`).textContent = `${pct}%`;
    document.getElementById(`marksGrade-${idx}`).innerHTML = `<span class="badge ${g.pass ? 'badge-primary' : 'badge-danger'}">${g.grade}</span>`;
    document.getElementById(`marksRes-${idx}`).innerHTML = `<span class="badge ${g.pass ? 'badge-success' : 'badge-danger'}">${g.pass ? 'Pass' : 'Fail'}</span>`;
  });

  document.getElementById('saveMarksBtn').addEventListener('click', async () => {
    const course_id = Number(document.getElementById('marksCourseSelect').value);
    const exam_type = document.getElementById('marksExamSelect').value;
    const max_marks = Number(document.getElementById('marksMaxInput').value);

    const records = state.marksRows
      .filter((r) => r.obtained_marks !== null && r.obtained_marks !== undefined && r.obtained_marks !== '')
      .map((r) => ({ student_id: r.student_id, obtained_marks: Number(r.obtained_marks) }));

    if (records.length === 0) return toast('Enter marks for at least one student', 'error');

    try {
      await api('/api/marks/bulk', {
        method: 'POST',
        body: JSON.stringify({
          course_id,
          exam_type,
          max_marks,
          graded_by: state.activeFaculty?.id,
          records,
        }),
      });
      toast(`Saved ${exam_type} marks for ${records.length} students`);
      loadMarksEntry();
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  // Courses modal
  document.getElementById('openAddCourseBtn').addEventListener('click', () => openModal('courseModal'));
  document.getElementById('courseForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/courses', {
        method: 'POST',
        body: JSON.stringify({
          code: document.getElementById('cCode').value,
          title: document.getElementById('cTitle').value,
          department: document.getElementById('cDepartment').value,
          semester: Number(document.getElementById('cSemester').value),
          credits: Number(document.getElementById('cCredits').value),
          faculty_id: document.getElementById('cFaculty').value || null,
        }),
      });
      document.getElementById('courseForm').reset();
      closeModal('courseModal');
      toast('Course created');
      await loadCoursesView();
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  // Esc closes open modals
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      document.querySelectorAll('.modal-backdrop:not(.hidden)').forEach((m) => m.classList.add('hidden'));
    }
  });
}

init().catch((err) => {
  console.error(err);
  toast(`Failed to initialize app: ${err.message}`, 'error');
});
