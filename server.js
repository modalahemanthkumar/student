import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDatabase, computeGrade } from './db.js';
import { seedDatabase } from './seed.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.join(__dirname, 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function sendError(res, statusCode, message) {
  sendJson(res, statusCode, { error: message });
}

async function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 1_048_576) {
        reject(new Error('Request payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function csvEscape(val) {
  const s = val === null || val === undefined ? '' : String(val);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function getStudentAttendanceSummary(db, studentId) {
  const overall = db.prepare(`
    SELECT
      COUNT(*) AS total_classes,
      COALESCE(SUM(CASE WHEN status IN ('Present', 'Late', 'Excused') THEN 1 ELSE 0 END), 0) AS attended_classes,
      COALESCE(SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END), 0) AS present_count,
      COALESCE(SUM(CASE WHEN status = 'Absent' THEN 1 ELSE 0 END), 0) AS absent_count,
      COALESCE(SUM(CASE WHEN status = 'Late' THEN 1 ELSE 0 END), 0) AS late_count,
      COALESCE(SUM(CASE WHEN status = 'Excused' THEN 1 ELSE 0 END), 0) AS excused_count
    FROM attendance
    WHERE student_id = ?
  `).get(studentId);

  const byCourse = db.prepare(`
    SELECT
      c.id AS course_id,
      c.code,
      c.title,
      COUNT(a.id) AS total_classes,
      COALESCE(SUM(CASE WHEN a.status IN ('Present', 'Late', 'Excused') THEN 1 ELSE 0 END), 0) AS attended_classes,
      COALESCE(SUM(CASE WHEN a.status = 'Absent' THEN 1 ELSE 0 END), 0) AS absent_count
    FROM attendance a
    JOIN courses c ON c.id = a.course_id
    WHERE a.student_id = ?
    GROUP BY c.id
    ORDER BY c.code
  `).all(studentId).map((row) => ({
    ...row,
    percentage: row.total_classes > 0 ? Math.round((row.attended_classes / row.total_classes) * 1000) / 10 : 0,
  }));

  const percentage = overall.total_classes > 0
    ? Math.round((overall.attended_classes / overall.total_classes) * 1000) / 10
    : null;

  return {
    ...overall,
    percentage,
    by_course: byCourse,
  };
}

function getStudentAcademicReport(db, studentId) {
  const rows = db.prepare(`
    SELECT
      c.id AS course_id,
      c.code,
      c.title,
      c.credits,
      m.exam_type,
      m.max_marks,
      m.obtained_marks,
      m.updated_at
    FROM marks m
    JOIN courses c ON c.id = m.course_id
    WHERE m.student_id = ?
    ORDER BY c.code, m.exam_type
  `).all(studentId);

  const courseMap = new Map();
  for (const r of rows) {
    if (!courseMap.has(r.course_id)) {
      courseMap.set(r.course_id, {
        course_id: r.course_id,
        code: r.code,
        title: r.title,
        credits: r.credits,
        assessments: [],
        total_obtained: 0,
        total_max: 0,
      });
    }
    const entry = courseMap.get(r.course_id);
    entry.assessments.push({
      exam_type: r.exam_type,
      max_marks: r.max_marks,
      obtained_marks: r.obtained_marks,
      percentage: Math.round((r.obtained_marks / r.max_marks) * 1000) / 10,
    });
    entry.total_obtained += r.obtained_marks;
    entry.total_max += r.max_marks;
  }

  let totalCredits = 0;
  let weightedPoints = 0;
  let totalPctSum = 0;

  const courses = Array.from(courseMap.values()).map((c) => {
    const percentage = c.total_max > 0 ? Math.round((c.total_obtained / c.total_max) * 1000) / 10 : 0;
    const { grade, points, pass } = computeGrade(percentage);
    totalCredits += c.credits;
    weightedPoints += points * c.credits;
    totalPctSum += percentage;
    return {
      ...c,
      percentage,
      grade,
      grade_points: points,
      pass,
    };
  });

  const sgpa = totalCredits > 0 ? Math.round((weightedPoints / totalCredits) * 100) / 100 : null;
  const average_percentage = courses.length > 0 ? Math.round((totalPctSum / courses.length) * 10) / 10 : null;

  return {
    courses,
    total_credits: totalCredits,
    sgpa,
    average_percentage,
  };
}

export function createApp(dbPath) {
  const db = createDatabase(dbPath);
  seedDatabase(db);

  const handleRequest = async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname;
    const method = req.method;

    try {
      // Health check
      if (method === 'GET' && pathname === '/api/health') {
        return sendJson(res, 200, { ok: true, timestamp: new Date().toISOString() });
      }

      // Auth login (Faculty / Admin verification)
      if (method === 'POST' && pathname === '/api/auth/login') {
        const body = await readJsonBody(req);
        const { email, password } = body;
        if (!email || !password) {
          return sendError(res, 400, 'Email and password are required');
        }
        const faculty = db.prepare(`
          SELECT id, employee_id, name, email, department, designation, role
          FROM faculty
          WHERE lower(email) = lower(?) AND password = ?
        `).get(String(email).trim(), String(password));

        if (!faculty) {
          return sendError(res, 401, 'Invalid faculty credentials');
        }
        return sendJson(res, 200, { faculty });
      }

      // Faculty list
      if (method === 'GET' && pathname === '/api/faculty') {
        const faculty = db.prepare(`
          SELECT id, employee_id, name, email, department, designation, role
          FROM faculty
          ORDER BY name
        `).all();
        return sendJson(res, 200, { faculty });
      }

      // Courses list & creation
      if (method === 'GET' && pathname === '/api/courses') {
        const department = url.searchParams.get('department');
        const semester = url.searchParams.get('semester');
        const facultyId = url.searchParams.get('faculty_id');

        const conditions = [];
        const params = [];
        if (department) {
          conditions.push('c.department = ?');
          params.push(department);
        }
        if (semester) {
          conditions.push('c.semester = ?');
          params.push(Number(semester));
        }
        if (facultyId) {
          conditions.push('c.faculty_id = ?');
          params.push(Number(facultyId));
        }

        const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
        const courses = db.prepare(`
          SELECT
            c.*,
            f.name AS faculty_name,
            f.employee_id AS faculty_emp_id,
            (
              SELECT COUNT(*) FROM students s
              WHERE s.department = c.department AND s.semester = c.semester AND s.status = 'Active'
            ) AS enrolled_count
          FROM courses c
          LEFT JOIN faculty f ON f.id = c.faculty_id
          ${whereClause}
          ORDER BY c.department, c.semester, c.code
        `).all(...params);

        return sendJson(res, 200, { courses });
      }

      if (method === 'POST' && pathname === '/api/courses') {
        const body = await readJsonBody(req);
        const code = String(body.code || '').trim().toUpperCase();
        const title = String(body.title || '').trim();
        const department = String(body.department || '').trim();
        const semester = Number(body.semester);
        const credits = Number(body.credits || 3);
        const facultyId = body.faculty_id ? Number(body.faculty_id) : null;

        if (!code || !title || !department || !Number.isInteger(semester) || semester < 1 || semester > 8) {
          return sendError(res, 400, 'Valid code, title, department, and semester (1-8) are required');
        }
        if (!Number.isInteger(credits) || credits < 1 || credits > 6) {
          return sendError(res, 400, 'Credits must be an integer between 1 and 6');
        }

        try {
          const result = db.prepare(`
            INSERT INTO courses (code, title, department, semester, credits, faculty_id)
            VALUES (?, ?, ?, ?, ?, ?)
          `).run(code, title, department, semester, credits, facultyId);

          const course = db.prepare(`
            SELECT c.*, f.name AS faculty_name
            FROM courses c
            LEFT JOIN faculty f ON f.id = c.faculty_id
            WHERE c.id = ?
          `).get(result.lastInsertRowid);

          return sendJson(res, 201, { course });
        } catch (err) {
          if (String(err.message).includes('UNIQUE')) {
            return sendError(res, 409, `Course code ${code} already exists`);
          }
          throw err;
        }
      }

      // Dashboard analytics
      if (method === 'GET' && pathname === '/api/dashboard') {
        const facultyIdParam = url.searchParams.get('faculty_id');
        const facultyId = facultyIdParam ? Number(facultyIdParam) : null;

        const totalStudents = db.prepare(`SELECT COUNT(*) AS count FROM students`).get().count;
        const activeStudents = db.prepare(`SELECT COUNT(*) AS count FROM students WHERE status = 'Active'`).get().count;

        const courseFilter = facultyId ? 'WHERE c.faculty_id = ?' : '';
        const courseParams = facultyId ? [facultyId] : [];

        const courses = db.prepare(`
          SELECT
            c.id,
            c.code,
            c.title,
            c.department,
            c.semester,
            c.credits,
            f.name AS faculty_name,
            (
              SELECT COUNT(*) FROM students s
              WHERE s.department = c.department AND s.semester = c.semester AND s.status = 'Active'
            ) AS enrolled_count,
            (
              SELECT ROUND(
                100.0 * SUM(CASE WHEN a.status IN ('Present', 'Late', 'Excused') THEN 1 ELSE 0 END) / NULLIF(COUNT(a.id), 0),
                1
              )
              FROM attendance a WHERE a.course_id = c.id
            ) AS avg_attendance,
            (
              SELECT ROUND(
                100.0 * SUM(m.obtained_marks) / NULLIF(SUM(m.max_marks), 0),
                1
              )
              FROM marks m WHERE m.course_id = c.id
            ) AS avg_marks
          FROM courses c
          LEFT JOIN faculty f ON f.id = c.faculty_id
          ${courseFilter}
          ORDER BY c.department, c.semester, c.code
        `).all(...courseParams);

        const courseIds = courses.map((c) => c.id);
        let overallAttendancePct = 0;
        let avgMarksPct = 0;
        let passRatePct = 0;
        let lowAttendanceStudents = [];

        if (courseIds.length > 0) {
          const placeholders = courseIds.map(() => '?').join(',');

          const attAgg = db.prepare(`
            SELECT
              COUNT(*) AS total,
              COALESCE(SUM(CASE WHEN status IN ('Present', 'Late', 'Excused') THEN 1 ELSE 0 END), 0) AS attended
            FROM attendance
            WHERE course_id IN (${placeholders})
          `).get(...courseIds);

          overallAttendancePct = attAgg.total > 0
            ? Math.round((attAgg.attended / attAgg.total) * 1000) / 10
            : 0;

          const studentTotals = db.prepare(`
            SELECT
              s.id,
              s.roll_no,
              s.name,
              s.department,
              s.semester,
              SUM(m.obtained_marks) AS got,
              SUM(m.max_marks) AS max_m
            FROM marks m
            JOIN students s ON s.id = m.student_id
            WHERE m.course_id IN (${placeholders}) AND s.status = 'Active'
            GROUP BY s.id
          `).all(...courseIds);

          if (studentTotals.length > 0) {
            const pcts = studentTotals.map((r) => (r.max_m > 0 ? (r.got / r.max_m) * 100 : 0));
            avgMarksPct = Math.round((pcts.reduce((a, b) => a + b, 0) / pcts.length) * 10) / 10;
            const passed = pcts.filter((p) => p >= 40).length;
            passRatePct = Math.round((passed / pcts.length) * 1000) / 10;
          }

          lowAttendanceStudents = db.prepare(`
            SELECT
              s.id,
              s.roll_no,
              s.name,
              s.email,
              s.department,
              s.semester,
              COUNT(a.id) AS total_classes,
              SUM(CASE WHEN a.status IN ('Present', 'Late', 'Excused') THEN 1 ELSE 0 END) AS attended_classes,
              ROUND(100.0 * SUM(CASE WHEN a.status IN ('Present', 'Late', 'Excused') THEN 1 ELSE 0 END) / COUNT(a.id), 1) AS attendance_pct
            FROM attendance a
            JOIN students s ON s.id = a.student_id
            WHERE a.course_id IN (${placeholders}) AND s.status = 'Active'
            GROUP BY s.id
            HAVING attendance_pct < 75.0
            ORDER BY attendance_pct ASC, s.roll_no ASC
          `).all(...courseIds);
        }

        const departmentStats = db.prepare(`
          SELECT
            department,
            COUNT(*) AS student_count,
            SUM(CASE WHEN status = 'Active' THEN 1 ELSE 0 END) AS active_count
          FROM students
          GROUP BY department
          ORDER BY student_count DESC
        `).all();

        const notices = db.prepare(`
          SELECT n.*, f.name AS author_name, f.department AS author_department
          FROM notices n
          LEFT JOIN faculty f ON f.id = n.posted_by
          ORDER BY n.created_at DESC, n.id DESC
          LIMIT 8
        `).all();

        return sendJson(res, 200, {
          kpis: {
            total_students: totalStudents,
            active_students: activeStudents,
            course_count: courses.length,
            overall_attendance_pct: overallAttendancePct,
            avg_marks_pct: avgMarksPct,
            pass_rate_pct: passRatePct,
            low_attendance_count: lowAttendanceStudents.length,
          },
          courses,
          low_attendance_students: lowAttendanceStudents,
          department_stats: departmentStats,
          notices,
        });
      }

      // Export students CSV
      if (method === 'GET' && pathname === '/api/students/export/csv') {
        const rows = db.prepare(`
          SELECT
            s.roll_no, s.name, s.email, s.phone, s.department, s.semester, s.section,
            s.gender, s.dob, s.guardian_name, s.guardian_phone, s.enrollment_date, s.status,
            ROUND(
              100.0 * (SELECT COALESCE(SUM(CASE WHEN a.status IN ('Present','Late','Excused') THEN 1 ELSE 0 END), 0) FROM attendance a WHERE a.student_id = s.id)
              / NULLIF((SELECT COUNT(*) FROM attendance a WHERE a.student_id = s.id), 0),
              1
            ) AS attendance_pct,
            ROUND(
              100.0 * (SELECT COALESCE(SUM(m.obtained_marks), 0) FROM marks m WHERE m.student_id = s.id)
              / NULLIF((SELECT COALESCE(SUM(m.max_marks), 0) FROM marks m WHERE m.student_id = s.id), 0),
              1
            ) AS avg_marks_pct
          FROM students s
          ORDER BY s.department, s.semester, s.roll_no
        `).all();

        const headers = [
          'Roll No', 'Name', 'Email', 'Phone', 'Department', 'Semester', 'Section',
          'Gender', 'DOB', 'Guardian', 'Guardian Phone', 'Enrollment Date', 'Status',
          'Attendance %', 'Avg Marks %',
        ];
        const lines = [headers.join(',')];
        for (const r of rows) {
          lines.push([
            r.roll_no, r.name, r.email, r.phone, r.department, r.semester, r.section,
            r.gender, r.dob, r.guardian_name, r.guardian_phone, r.enrollment_date, r.status,
            r.attendance_pct ?? '', r.avg_marks_pct ?? '',
          ].map(csvEscape).join(','));
        }
        const csv = lines.join('\r\n');
        res.writeHead(200, {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename="smart_campus_students.csv"',
          'Content-Length': Buffer.byteLength(csv),
        });
        return res.end(csv);
      }

      // Students list & registration
      if (method === 'GET' && pathname === '/api/students') {
        const search = (url.searchParams.get('search') || '').trim().toLowerCase();
        const department = url.searchParams.get('department');
        const semester = url.searchParams.get('semester');
        const status = url.searchParams.get('status');

        const conditions = [];
        const params = [];
        if (search) {
          conditions.push('(lower(s.name) LIKE ? OR lower(s.roll_no) LIKE ? OR lower(s.email) LIKE ?)');
          params.push(`%${search}%`, `%${search}%`, `%${search}%`);
        }
        if (department) {
          conditions.push('s.department = ?');
          params.push(department);
        }
        if (semester) {
          conditions.push('s.semester = ?');
          params.push(Number(semester));
        }
        if (status) {
          conditions.push('s.status = ?');
          params.push(status);
        }

        const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
        const students = db.prepare(`
          SELECT
            s.*,
            ROUND(
              100.0 * (SELECT COALESCE(SUM(CASE WHEN a.status IN ('Present','Late','Excused') THEN 1 ELSE 0 END), 0) FROM attendance a WHERE a.student_id = s.id)
              / NULLIF((SELECT COUNT(*) FROM attendance a WHERE a.student_id = s.id), 0),
              1
            ) AS attendance_pct,
            ROUND(
              100.0 * (SELECT COALESCE(SUM(m.obtained_marks), 0) FROM marks m WHERE m.student_id = s.id)
              / NULLIF((SELECT COALESCE(SUM(m.max_marks), 0) FROM marks m WHERE m.student_id = s.id), 0),
              1
            ) AS avg_marks_pct
          FROM students s
          ${whereClause}
          ORDER BY s.department, s.semester, s.roll_no
        `).all(...params);

        return sendJson(res, 200, { students });
      }

      if (method === 'POST' && pathname === '/api/students') {
        const body = await readJsonBody(req);
        const roll_no = String(body.roll_no || '').trim().toUpperCase();
        const name = String(body.name || '').trim();
        const email = String(body.email || '').trim().toLowerCase();
        const phone = String(body.phone || '').trim();
        const department = String(body.department || '').trim();
        const semester = Number(body.semester);
        const section = String(body.section || 'A').trim().toUpperCase() || 'A';
        const dob = String(body.dob || '').trim();
        const gender = String(body.gender || 'Other').trim();
        const address = String(body.address || '').trim();
        const guardian_name = String(body.guardian_name || '').trim();
        const guardian_phone = String(body.guardian_phone || '').trim();
        const enrollment_date = String(body.enrollment_date || new Date().toISOString().slice(0, 10)).trim();
        const status = String(body.status || 'Active').trim();

        if (!roll_no || !name || !email || !department || !Number.isInteger(semester) || semester < 1 || semester > 8) {
          return sendError(res, 400, 'Roll number, name, email, department, and semester (1-8) are required');
        }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          return sendError(res, 400, 'Please enter a valid email address');
        }
        if (!['Active', 'Inactive', 'Graduated'].includes(status)) {
          return sendError(res, 400, 'Status must be Active, Inactive, or Graduated');
        }

        try {
          const result = db.prepare(`
            INSERT INTO students (
              roll_no, name, email, phone, department, semester, section, dob, gender,
              address, guardian_name, guardian_phone, enrollment_date, status
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(
            roll_no, name, email, phone, department, semester, section, dob, gender,
            address, guardian_name, guardian_phone, enrollment_date, status
          );

          const student = db.prepare('SELECT * FROM students WHERE id = ?').get(result.lastInsertRowid);
          return sendJson(res, 201, { student });
        } catch (err) {
          if (String(err.message).includes('UNIQUE')) {
            return sendError(res, 409, 'A student with that Roll Number or Email already exists');
          }
          throw err;
        }
      }

      // Student detail, update, delete
      const studentMatch = pathname.match(/^\/api\/students\/(\d+)$/);
      if (studentMatch) {
        const studentId = Number(studentMatch[1]);
        const existing = db.prepare('SELECT * FROM students WHERE id = ?').get(studentId);
        if (!existing) return sendError(res, 404, 'Student not found');

        if (method === 'GET') {
          const attendance = getStudentAttendanceSummary(db, studentId);
          const academics = getStudentAcademicReport(db, studentId);
          return sendJson(res, 200, { student: existing, attendance, academics });
        }

        if (method === 'PUT') {
          const body = await readJsonBody(req);
          const roll_no = body.roll_no !== undefined ? String(body.roll_no).trim().toUpperCase() : existing.roll_no;
          const name = body.name !== undefined ? String(body.name).trim() : existing.name;
          const email = body.email !== undefined ? String(body.email).trim().toLowerCase() : existing.email;
          const phone = body.phone !== undefined ? String(body.phone).trim() : existing.phone;
          const department = body.department !== undefined ? String(body.department).trim() : existing.department;
          const semester = body.semester !== undefined ? Number(body.semester) : existing.semester;
          const section = body.section !== undefined ? String(body.section).trim().toUpperCase() : existing.section;
          const dob = body.dob !== undefined ? String(body.dob).trim() : existing.dob;
          const gender = body.gender !== undefined ? String(body.gender).trim() : existing.gender;
          const address = body.address !== undefined ? String(body.address).trim() : existing.address;
          const guardian_name = body.guardian_name !== undefined ? String(body.guardian_name).trim() : existing.guardian_name;
          const guardian_phone = body.guardian_phone !== undefined ? String(body.guardian_phone).trim() : existing.guardian_phone;
          const status = body.status !== undefined ? String(body.status).trim() : existing.status;

          if (!roll_no || !name || !email || !department || !Number.isInteger(semester) || semester < 1 || semester > 8) {
            return sendError(res, 400, 'Roll number, name, email, department, and semester (1-8) are required');
          }
          if (!['Active', 'Inactive', 'Graduated'].includes(status)) {
            return sendError(res, 400, 'Invalid status');
          }

          try {
            db.prepare(`
              UPDATE students
              SET roll_no = ?, name = ?, email = ?, phone = ?, department = ?, semester = ?, section = ?,
                  dob = ?, gender = ?, address = ?, guardian_name = ?, guardian_phone = ?, status = ?
              WHERE id = ?
            `).run(
              roll_no, name, email, phone, department, semester, section,
              dob, gender, address, guardian_name, guardian_phone, status, studentId
            );
            const updated = db.prepare('SELECT * FROM students WHERE id = ?').get(studentId);
            return sendJson(res, 200, { student: updated });
          } catch (err) {
            if (String(err.message).includes('UNIQUE')) {
              return sendError(res, 409, 'Roll Number or Email conflicts with another student');
            }
            throw err;
          }
        }

        if (method === 'DELETE') {
          db.prepare('DELETE FROM students WHERE id = ?').run(studentId);
          return sendJson(res, 200, { deleted: true, id: studentId });
        }
      }

      // Attendance roster for course + date
      if (method === 'GET' && pathname === '/api/attendance') {
        const courseId = Number(url.searchParams.get('course_id'));
        const date = url.searchParams.get('date') || new Date().toISOString().slice(0, 10);

        if (!courseId) {
          return sendError(res, 400, 'course_id is required');
        }
        const course = db.prepare('SELECT * FROM courses WHERE id = ?').get(courseId);
        if (!course) return sendError(res, 404, 'Course not found');

        const roster = db.prepare(`
          SELECT
            s.id AS student_id,
            s.roll_no,
            s.name,
            s.section,
            a.status,
            a.remarks,
            (
              SELECT COUNT(*) FROM attendance a2
              WHERE a2.student_id = s.id AND a2.course_id = ?
            ) AS total_classes,
            (
              SELECT COALESCE(SUM(CASE WHEN a2.status IN ('Present','Late','Excused') THEN 1 ELSE 0 END), 0)
              FROM attendance a2
              WHERE a2.student_id = s.id AND a2.course_id = ?
            ) AS attended_classes
          FROM students s
          LEFT JOIN attendance a ON a.student_id = s.id AND a.course_id = ? AND a.date = ?
          WHERE s.department = ? AND s.semester = ? AND s.status = 'Active'
          ORDER BY s.section, s.roll_no
        `).all(courseId, courseId, courseId, date, course.department, course.semester).map((row) => ({
          ...row,
          attendance_pct: row.total_classes > 0
            ? Math.round((row.attended_classes / row.total_classes) * 1000) / 10
            : null,
        }));

        const recentDates = db.prepare(`
          SELECT DISTINCT date FROM attendance
          WHERE course_id = ?
          ORDER BY date DESC
          LIMIT 12
        `).all(courseId).map((d) => d.date);

        return sendJson(res, 200, { course, date, roster, recent_dates: recentDates });
      }

      if (method === 'POST' && pathname === '/api/attendance/bulk') {
        const body = await readJsonBody(req);
        const courseId = Number(body.course_id);
        const date = String(body.date || '').trim();
        const markedBy = body.marked_by ? Number(body.marked_by) : null;
        const records = Array.isArray(body.records) ? body.records : [];

        if (!courseId || !/^\d{4}-\d{2}-\d{2}$/.test(date) || records.length === 0) {
          return sendError(res, 400, 'course_id, valid YYYY-MM-DD date, and non-empty records array are required');
        }

        const validStatuses = new Set(['Present', 'Absent', 'Late', 'Excused']);
        for (const r of records) {
          if (!r.student_id || !validStatuses.has(r.status)) {
            return sendError(res, 400, 'Each attendance record needs student_id and valid status (Present, Absent, Late, Excused)');
          }
        }

        const upsert = db.prepare(`
          INSERT INTO attendance (student_id, course_id, date, status, marked_by, remarks, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
          ON CONFLICT(student_id, course_id, date) DO UPDATE SET
            status = excluded.status,
            marked_by = excluded.marked_by,
            remarks = excluded.remarks,
            updated_at = datetime('now')
        `);

        db.exec('BEGIN TRANSACTION');
        try {
          for (const r of records) {
            upsert.run(Number(r.student_id), courseId, date, r.status, markedBy, String(r.remarks || '').trim());
          }
          db.exec('COMMIT');
        } catch (err) {
          db.exec('ROLLBACK');
          throw err;
        }

        return sendJson(res, 200, { saved: records.length, course_id: courseId, date });
      }

      if (method === 'GET' && pathname === '/api/attendance/summary') {
        const department = url.searchParams.get('department');
        const courseId = url.searchParams.get('course_id');

        const conditions = ["s.status = 'Active'"];
        const params = [];
        if (department) {
          conditions.push('s.department = ?');
          params.push(department);
        }
        let joinFilter = '';
        if (courseId) {
          joinFilter = 'AND a.course_id = ?';
          params.unshift(Number(courseId));
        }

        const summary = db.prepare(`
          SELECT
            s.id AS student_id,
            s.roll_no,
            s.name,
            s.department,
            s.semester,
            s.section,
            COUNT(a.id) AS total_classes,
            COALESCE(SUM(CASE WHEN a.status IN ('Present', 'Late', 'Excused') THEN 1 ELSE 0 END), 0) AS attended_classes,
            COALESCE(SUM(CASE WHEN a.status = 'Absent' THEN 1 ELSE 0 END), 0) AS absent_count
          FROM students s
          LEFT JOIN attendance a ON a.student_id = s.id ${joinFilter}
          WHERE ${conditions.join(' AND ')}
          GROUP BY s.id
          HAVING total_classes > 0
          ORDER BY (1.0 * attended_classes / total_classes) ASC, s.roll_no ASC
        `).all(...params).map((r) => ({
          ...r,
          percentage: Math.round((r.attended_classes / r.total_classes) * 1000) / 10,
        }));

        return sendJson(res, 200, { summary });
      }

      // Marks endpoints
      if (method === 'GET' && pathname === '/api/marks') {
        const courseId = Number(url.searchParams.get('course_id'));
        const examType = url.searchParams.get('exam_type');

        if (!courseId) return sendError(res, 400, 'course_id is required');
        const course = db.prepare('SELECT * FROM courses WHERE id = ?').get(courseId);
        if (!course) return sendError(res, 404, 'Course not found');

        if (examType) {
          const rows = db.prepare(`
            SELECT
              s.id AS student_id,
              s.roll_no,
              s.name,
              s.section,
              m.exam_type,
              m.max_marks,
              m.obtained_marks,
              m.updated_at
            FROM students s
            LEFT JOIN marks m ON m.student_id = s.id AND m.course_id = ? AND m.exam_type = ?
            WHERE s.department = ? AND s.semester = ? AND s.status = 'Active'
            ORDER BY s.section, s.roll_no
          `).all(courseId, examType, course.department, course.semester).map((r) => {
            const pct = r.obtained_marks !== null && r.max_marks > 0
              ? Math.round((r.obtained_marks / r.max_marks) * 1000) / 10
              : null;
            return {
              ...r,
              percentage: pct,
              grade: pct !== null ? computeGrade(pct).grade : null,
              pass: pct !== null ? computeGrade(pct).pass : null,
            };
          });
          return sendJson(res, 200, { course, exam_type: examType, rows });
        }

        // Consolidated gradebook matrix for the course
        const students = db.prepare(`
          SELECT id AS student_id, roll_no, name, section
          FROM students
          WHERE department = ? AND semester = ? AND status = 'Active'
          ORDER BY section, roll_no
        `).all(course.department, course.semester);

        const allMarks = db.prepare(`
          SELECT student_id, exam_type, max_marks, obtained_marks
          FROM marks
          WHERE course_id = ?
        `).all(courseId);

        const marksByStudent = new Map();
        for (const m of allMarks) {
          if (!marksByStudent.has(m.student_id)) marksByStudent.set(m.student_id, []);
          marksByStudent.get(m.student_id).push(m);
        }

        const gradebook = students.map((s) => {
          const items = marksByStudent.get(s.student_id) || [];
          const byExam = {};
          let totalGot = 0;
          let totalMax = 0;
          for (const item of items) {
            byExam[item.exam_type] = { obtained: item.obtained_marks, max: item.max_marks };
            totalGot += item.obtained_marks;
            totalMax += item.max_marks;
          }
          const percentage = totalMax > 0 ? Math.round((totalGot / totalMax) * 1000) / 10 : null;
          const gradeInfo = percentage !== null ? computeGrade(percentage) : { grade: '-', points: 0, pass: null };
          return {
            ...s,
            exams: byExam,
            total_obtained: totalMax > 0 ? Math.round(totalGot * 10) / 10 : null,
            total_max: totalMax > 0 ? totalMax : null,
            percentage,
            grade: gradeInfo.grade,
            pass: gradeInfo.pass,
          };
        });

        return sendJson(res, 200, { course, gradebook });
      }

      if (method === 'POST' && pathname === '/api/marks/bulk') {
        const body = await readJsonBody(req);
        const courseId = Number(body.course_id);
        const examType = String(body.exam_type || '').trim();
        const maxMarks = Number(body.max_marks);
        const gradedBy = body.graded_by ? Number(body.graded_by) : null;
        const records = Array.isArray(body.records) ? body.records : [];

        const validExams = new Set(['Internal 1', 'Internal 2', 'Assignment', 'Lab', 'Final']);
        if (!courseId || !validExams.has(examType) || !Number.isFinite(maxMarks) || maxMarks <= 0 || records.length === 0) {
          return sendError(res, 400, 'course_id, valid exam_type, positive max_marks, and non-empty records array are required');
        }

        for (const r of records) {
          const obtained = Number(r.obtained_marks);
          if (!r.student_id || !Number.isFinite(obtained) || obtained < 0 || obtained > maxMarks) {
            return sendError(res, 400, `Each mark must be between 0 and ${maxMarks}`);
          }
        }

        const upsert = db.prepare(`
          INSERT INTO marks (student_id, course_id, exam_type, max_marks, obtained_marks, graded_by, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
          ON CONFLICT(student_id, course_id, exam_type) DO UPDATE SET
            max_marks = excluded.max_marks,
            obtained_marks = excluded.obtained_marks,
            graded_by = excluded.graded_by,
            updated_at = datetime('now')
        `);

        db.exec('BEGIN TRANSACTION');
        try {
          for (const r of records) {
            upsert.run(Number(r.student_id), courseId, examType, maxMarks, Number(r.obtained_marks), gradedBy);
          }
          db.exec('COMMIT');
        } catch (err) {
          db.exec('ROLLBACK');
          throw err;
        }

        return sendJson(res, 200, { saved: records.length, course_id: courseId, exam_type: examType });
      }

      // Notices endpoints
      if (method === 'GET' && pathname === '/api/notices') {
        const notices = db.prepare(`
          SELECT n.*, f.name AS author_name, f.department AS author_department
          FROM notices n
          LEFT JOIN faculty f ON f.id = n.posted_by
          ORDER BY n.created_at DESC, n.id DESC
        `).all();
        return sendJson(res, 200, { notices });
      }

      if (method === 'POST' && pathname === '/api/notices') {
        const body = await readJsonBody(req);
        const title = String(body.title || '').trim();
        const noticeBody = String(body.body || '').trim();
        const category = String(body.category || 'Academic').trim();
        const postedBy = body.posted_by ? Number(body.posted_by) : null;

        if (!title || !noticeBody || !['Academic', 'Exam', 'Attendance', 'Event'].includes(category)) {
          return sendError(res, 400, 'Title, body, and valid category are required');
        }

        const result = db.prepare(`
          INSERT INTO notices (title, body, category, posted_by)
          VALUES (?, ?, ?, ?)
        `).run(title, noticeBody, category, postedBy);

        const notice = db.prepare(`
          SELECT n.*, f.name AS author_name, f.department AS author_department
          FROM notices n
          LEFT JOIN faculty f ON f.id = n.posted_by
          WHERE n.id = ?
        `).get(result.lastInsertRowid);

        return sendJson(res, 201, { notice });
      }

      const noticeMatch = pathname.match(/^\/api\/notices\/(\d+)$/);
      if (noticeMatch && method === 'DELETE') {
        const id = Number(noticeMatch[1]);
        const info = db.prepare('DELETE FROM notices WHERE id = ?').run(id);
        if (info.changes === 0) return sendError(res, 404, 'Notice not found');
        return sendJson(res, 200, { deleted: true, id });
      }

      // Unknown API route
      if (pathname.startsWith('/api/')) {
        return sendError(res, 404, 'API endpoint not found');
      }

      // Static file serving
      if (method !== 'GET' && method !== 'HEAD') {
        return sendError(res, 405, 'Method not allowed');
      }

      let relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
      const safePath = path.resolve(PUBLIC_DIR, relPath);
      if (!safePath.startsWith(PUBLIC_DIR)) {
        res.writeHead(403);
        return res.end('Forbidden');
      }

      let filePath = safePath;
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(PUBLIC_DIR, 'index.html');
      }

      const ext = path.extname(filePath).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';
      const content = fs.readFileSync(filePath);
      res.writeHead(200, {
        'Content-Type': contentType,
        'Content-Length': content.length,
      });
      res.end(method === 'HEAD' ? undefined : content);
    } catch (err) {
      if (err.message === 'Invalid JSON body' || err.message === 'Request payload too large') {
        return sendError(res, 400, err.message);
      }
      console.error('Server error:', err);
      return sendError(res, 500, 'Internal server error');
    }
  };

  const server = http.createServer(handleRequest);
  server.db = db;
  server.handleRequest = handleRequest;
  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const port = Number(process.env.PORT || 3000);
  const server = createApp();
  server.listen(port, () => {
    console.log(`Smart Campus Student Management System running at http://localhost:${port}`);
  });
}
