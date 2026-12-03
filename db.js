import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export function createDatabase(dbPath) {
  const resolvedPath = dbPath || process.env.DB_PATH || path.join(process.cwd(), 'data', 'smart_campus.db');
  if (resolvedPath !== ':memory:') {
    fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
  }

  const db = new DatabaseSync(resolvedPath);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA journal_mode = WAL;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS faculty (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      department TEXT NOT NULL,
      designation TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'faculty' CHECK (role IN ('admin', 'faculty')),
      password TEXT NOT NULL DEFAULT 'campus123',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS courses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      department TEXT NOT NULL,
      semester INTEGER NOT NULL CHECK (semester BETWEEN 1 AND 8),
      credits INTEGER NOT NULL DEFAULT 3 CHECK (credits BETWEEN 1 AND 6),
      faculty_id INTEGER REFERENCES faculty(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS students (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      roll_no TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      phone TEXT,
      department TEXT NOT NULL,
      semester INTEGER NOT NULL CHECK (semester BETWEEN 1 AND 8),
      section TEXT NOT NULL DEFAULT 'A',
      dob TEXT,
      gender TEXT DEFAULT 'Other',
      address TEXT,
      guardian_name TEXT,
      guardian_phone TEXT,
      enrollment_date TEXT NOT NULL DEFAULT (date('now')),
      status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Inactive', 'Graduated')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS attendance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('Present', 'Absent', 'Late', 'Excused')),
      marked_by INTEGER REFERENCES faculty(id) ON DELETE SET NULL,
      remarks TEXT DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(student_id, course_id, date)
    );

    CREATE TABLE IF NOT EXISTS marks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
      exam_type TEXT NOT NULL CHECK (exam_type IN ('Internal 1', 'Internal 2', 'Assignment', 'Lab', 'Final')),
      max_marks REAL NOT NULL CHECK (max_marks > 0),
      obtained_marks REAL NOT NULL CHECK (obtained_marks >= 0),
      graded_by INTEGER REFERENCES faculty(id) ON DELETE SET NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(student_id, course_id, exam_type)
    );

    CREATE TABLE IF NOT EXISTS notices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'Academic' CHECK (category IN ('Academic', 'Exam', 'Attendance', 'Event')),
      posted_by INTEGER REFERENCES faculty(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  return db;
}

export function computeGrade(percentage) {
  if (percentage >= 90) return { grade: 'O', points: 10, pass: true };
  if (percentage >= 80) return { grade: 'A+', points: 9, pass: true };
  if (percentage >= 70) return { grade: 'A', points: 8, pass: true };
  if (percentage >= 60) return { grade: 'B+', points: 7, pass: true };
  if (percentage >= 50) return { grade: 'B', points: 6, pass: true };
  if (percentage >= 40) return { grade: 'C', points: 5, pass: true };
  return { grade: 'F', points: 0, pass: false };
}
