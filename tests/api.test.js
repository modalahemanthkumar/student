import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { createApp } from '../server.js';

let server;
let tempDir;

test.before(async () => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'smart-campus-test-'));
  const dbPath = path.join(tempDir, 'test.db');
  server = createApp(dbPath);
});

test.after(async () => {
  if (server) {
    server.db.close();
  }
  if (tempDir) {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

async function request(pathname, options = {}) {
  const payload = options.body ? Buffer.from(options.body, 'utf8') : null;
  const req = Readable.from(payload ? [payload] : []);
  req.url = pathname;
  req.method = options.method || 'GET';
  req.headers = { host: 'localhost', 'content-type': 'application/json', ...(options.headers || {}) };

  return new Promise((resolve, reject) => {
    const chunks = [];
    let statusCode = 200;
    let headers = {};

    const res = {
      writeHead(code, hdrs = {}) {
        statusCode = code;
        headers = hdrs;
      },
      end(data) {
        if (data !== undefined) {
          chunks.push(Buffer.isBuffer(data) ? data : Buffer.from(String(data)));
        }
        const text = Buffer.concat(chunks).toString('utf8');
        let body = text;
        try {
          body = JSON.parse(text);
        } catch {
          // leave as raw text (e.g. CSV)
        }
        resolve({ status: statusCode, headers, body });
      },
    };

    server.handleRequest(req, res).catch(reject);
  });
}

test('health endpoint and faculty login', async () => {
  const health = await request('/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.body.ok, true);

  const loginOk = await request('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'ananya.rao@smartcampus.edu', password: 'campus123' }),
  });
  assert.equal(loginOk.status, 200);
  assert.equal(loginOk.body.faculty.employee_id, 'FAC-101');

  const loginBad = await request('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'ananya.rao@smartcampus.edu', password: 'wrong' }),
  });
  assert.equal(loginBad.status, 401);
});

test('dashboard KPIs and faculty-scoped filtering', async () => {
  const allRes = await request('/api/dashboard');
  assert.equal(allRes.status, 200);
  assert.ok(allRes.body.kpis.active_students >= 17);
  assert.ok(allRes.body.kpis.low_attendance_count >= 1);
  assert.ok(allRes.body.courses.length >= 7);

  const facRes = await request('/api/faculty');
  const ananya = facRes.body.faculty.find((f) => f.employee_id === 'FAC-101');
  const mineRes = await request(`/api/dashboard?faculty_id=${ananya.id}`);
  assert.equal(mineRes.status, 200);
  assert.equal(mineRes.body.courses.length, 3);
});

test('student registration CRUD, validation, transcript, and CSV export', async () => {
  const createRes = await request('/api/students', {
    method: 'POST',
    body: JSON.stringify({
      roll_no: '24CSE099',
      name: 'Neha Sharma',
      email: 'neha.sharma@student.smartcampus.edu',
      phone: '9988776655',
      department: 'CSE',
      semester: 3,
      section: 'A',
      guardian_name: 'Rakesh Sharma',
    }),
  });
  assert.equal(createRes.status, 201);
  const studentId = createRes.body.student.id;

  // Duplicate roll number rejected
  const dupRes = await request('/api/students', {
    method: 'POST',
    body: JSON.stringify({
      roll_no: '24CSE099',
      name: 'Duplicate',
      email: 'dup@student.smartcampus.edu',
      department: 'CSE',
      semester: 3,
    }),
  });
  assert.equal(dupRes.status, 409);

  // Search filter
  const searchRes = await request('/api/students?search=24CSE099');
  assert.equal(searchRes.status, 200);
  assert.equal(searchRes.body.students.length, 1);

  // Update
  const putRes = await request(`/api/students/${studentId}`, {
    method: 'PUT',
    body: JSON.stringify({ section: 'B', phone: '9000000001' }),
  });
  assert.equal(putRes.status, 200);
  assert.equal(putRes.body.student.section, 'B');

  // Detail & CSV export
  const detailRes = await request(`/api/students/${studentId}`);
  assert.equal(detailRes.status, 200);
  assert.equal(detailRes.body.student.roll_no, '24CSE099');

  const csvRes = await request('/api/students/export/csv');
  assert.equal(csvRes.status, 200);
  assert.ok(csvRes.body.includes('24CSE099'));

  // Cleanup delete
  const delRes = await request(`/api/students/${studentId}`, { method: 'DELETE' });
  assert.equal(delRes.status, 200);
  assert.equal(delRes.body.deleted, true);
});

test('attendance bulk save and summary', async () => {
  const coursesRes = await request('/api/courses?department=CSE&semester=3');
  const course = coursesRes.body.courses[0];

  const rosterRes = await request(`/api/attendance?course_id=${course.id}&date=2026-12-02`);
  assert.equal(rosterRes.status, 200);
  assert.ok(rosterRes.body.roster.length >= 6);

  const records = rosterRes.body.roster.map((r, i) => ({
    student_id: r.student_id,
    status: i === 0 ? 'Late' : 'Present',
    remarks: i === 0 ? 'Bus delay' : '',
  }));

  const saveRes = await request('/api/attendance/bulk', {
    method: 'POST',
    body: JSON.stringify({ course_id: course.id, date: '2026-12-02', records }),
  });
  assert.equal(saveRes.status, 200);
  assert.equal(saveRes.body.saved, records.length);

  const summaryRes = await request(`/api/attendance/summary?course_id=${course.id}`);
  assert.equal(summaryRes.status, 200);
  assert.ok(summaryRes.body.summary.length >= 6);
});

test('marks bulk upsert, validation, and consolidated gradebook', async () => {
  const coursesRes = await request('/api/courses?department=CSE&semester=3');
  const course = coursesRes.body.courses[0];

  const marksRes = await request(`/api/marks?course_id=${course.id}&exam_type=Internal%201`);
  assert.equal(marksRes.status, 200);
  const firstStudent = marksRes.body.rows[0];

  // Reject out-of-range marks
  const badRes = await request('/api/marks/bulk', {
    method: 'POST',
    body: JSON.stringify({
      course_id: course.id,
      exam_type: 'Internal 1',
      max_marks: 25,
      records: [{ student_id: firstStudent.student_id, obtained_marks: 30 }],
    }),
  });
  assert.equal(badRes.status, 400);

  // Valid marks save
  const okRes = await request('/api/marks/bulk', {
    method: 'POST',
    body: JSON.stringify({
      course_id: course.id,
      exam_type: 'Internal 1',
      max_marks: 25,
      records: [{ student_id: firstStudent.student_id, obtained_marks: 24 }],
    }),
  });
  assert.equal(okRes.status, 200);

  // Consolidated gradebook
  const gbRes = await request(`/api/marks?course_id=${course.id}`);
  assert.equal(gbRes.status, 200);
  const entry = gbRes.body.gradebook.find((g) => g.student_id === firstStudent.student_id);
  assert.equal(entry.exams['Internal 1'].obtained, 24);
});

test('courses and notices creation and deletion', async () => {
  const courseRes = await request('/api/courses', {
    method: 'POST',
    body: JSON.stringify({
      code: 'CS499',
      title: 'Cloud Native Systems',
      department: 'CSE',
      semester: 5,
      credits: 3,
    }),
  });
  assert.equal(courseRes.status, 201);
  assert.equal(courseRes.body.course.code, 'CS499');

  const noticeRes = await request('/api/notices', {
    method: 'POST',
    body: JSON.stringify({
      title: 'Lab Submission Reminder',
      category: 'Academic',
      body: 'Upload all lab files before Friday 5 PM.',
    }),
  });
  assert.equal(noticeRes.status, 201);
  const noticeId = noticeRes.body.notice.id;

  const delNotice = await request(`/api/notices/${noticeId}`, { method: 'DELETE' });
  assert.equal(delNotice.status, 200);
});
