export function seedDatabase(db) {
  const existing = db.prepare('SELECT COUNT(*) AS count FROM faculty').get();
  if (existing.count > 0) return false;

  db.exec('BEGIN TRANSACTION');
  try {
    const insertFaculty = db.prepare(`
      INSERT INTO faculty (employee_id, name, email, department, designation, role, password)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);

    const facultyRows = [
      ['FAC-101', 'Dr. Ananya Rao', 'ananya.rao@smartcampus.edu', 'CSE', 'Associate Professor', 'faculty', 'campus123'],
      ['FAC-102', 'Prof. Vikram Menon', 'vikram.menon@smartcampus.edu', 'ECE', 'Professor & HOD', 'admin', 'campus123'],
      ['FAC-103', 'Dr. Priya Nair', 'priya.nair@smartcampus.edu', 'AI&DS', 'Assistant Professor', 'faculty', 'campus123'],
      ['FAC-104', 'Prof. Karthik Iyer', 'karthik.iyer@smartcampus.edu', 'MECH', 'Associate Professor', 'faculty', 'campus123'],
    ];
    for (const row of facultyRows) insertFaculty.run(...row);

    const facultyList = db.prepare('SELECT id, employee_id, department FROM faculty').all();
    const facByEmp = Object.fromEntries(facultyList.map((f) => [f.employee_id, f.id]));

    const insertCourse = db.prepare(`
      INSERT INTO courses (code, title, department, semester, credits, faculty_id)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    const courseRows = [
      ['CS301', 'Data Structures & Algorithms', 'CSE', 3, 4, facByEmp['FAC-101']],
      ['CS302', 'Database Management Systems', 'CSE', 3, 4, facByEmp['FAC-101']],
      ['CS501', 'Distributed Systems', 'CSE', 5, 3, facByEmp['FAC-101']],
      ['AI301', 'Machine Learning Foundations', 'AI&DS', 3, 4, facByEmp['FAC-103']],
      ['AI501', 'Deep Learning & Neural Nets', 'AI&DS', 5, 4, facByEmp['FAC-103']],
      ['EC301', 'Digital Signal Processing', 'ECE', 3, 4, facByEmp['FAC-102']],
      ['ME301', 'Thermodynamics & Fluid Flow', 'MECH', 3, 3, facByEmp['FAC-104']],
    ];
    for (const row of courseRows) insertCourse.run(...row);

    const courses = db.prepare('SELECT id, code, department, semester, faculty_id FROM courses').all();

    const insertStudent = db.prepare(`
      INSERT INTO students (
        roll_no, name, email, phone, department, semester, section, dob, gender,
        address, guardian_name, guardian_phone, enrollment_date, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const studentRows = [
      ['24CSE001', 'Aarav Sharma', 'aarav.sharma@student.smartcampus.edu', '9876543201', 'CSE', 3, 'A', '2005-04-12', 'Male', '14 MG Road, Bengaluru', 'Rajesh Sharma', '9876500001', '2024-08-01', 'Active'],
      ['24CSE002', 'Diya Kulkarni', 'diya.kulkarni@student.smartcampus.edu', '9876543202', 'CSE', 3, 'A', '2005-07-19', 'Female', '22 Indiranagar, Bengaluru', 'Suresh Kulkarni', '9876500002', '2024-08-01', 'Active'],
      ['24CSE003', 'Rohan Verma', 'rohan.verma@student.smartcampus.edu', '9876543203', 'CSE', 3, 'A', '2005-01-25', 'Male', '88 Koramangala, Bengaluru', 'Meena Verma', '9876500003', '2024-08-01', 'Active'],
      ['24CSE004', 'Sneha Reddy', 'sneha.reddy@student.smartcampus.edu', '9876543204', 'CSE', 3, 'A', '2005-09-03', 'Female', '5 Jubilee Hills, Hyderabad', 'Prakash Reddy', '9876500004', '2024-08-01', 'Active'],
      ['24CSE005', 'Kabir Malhotra', 'kabir.malhotra@student.smartcampus.edu', '9876543205', 'CSE', 3, 'B', '2005-03-14', 'Male', '19 Whitefield, Bengaluru', 'Anil Malhotra', '9876500005', '2024-08-01', 'Active'],
      ['24CSE006', 'Ishita Chatterjee', 'ishita.c@student.smartcampus.edu', '9876543206', 'CSE', 3, 'B', '2005-11-28', 'Female', '41 Salt Lake, Kolkata', 'Debashis Chatterjee', '9876500006', '2024-08-01', 'Active'],
      ['23CSE011', 'Nikhil Deshmukh', 'nikhil.d@student.smartcampus.edu', '9876543207', 'CSE', 5, 'A', '2004-06-09', 'Male', '12 Kothrud, Pune', 'Sanjay Deshmukh', '9876500007', '2023-08-01', 'Active'],
      ['23CSE012', 'Tanvi Joshi', 'tanvi.joshi@student.smartcampus.edu', '9876543208', 'CSE', 5, 'A', '2004-08-21', 'Female', '7 Shivajinagar, Pune', 'Kavita Joshi', '9876500008', '2023-08-01', 'Active'],
      ['24AID001', 'Siddharth Pillai', 'siddharth.p@student.smartcampus.edu', '9876543209', 'AI&DS', 3, 'A', '2005-02-17', 'Male', '33 Panampilly Nagar, Kochi', 'Mohan Pillai', '9876500009', '2024-08-01', 'Active'],
      ['24AID002', 'Meera Krishnan', 'meera.k@student.smartcampus.edu', '9876543210', 'AI&DS', 3, 'A', '2005-10-05', 'Female', '9 Adyar, Chennai', 'Ramesh Krishnan', '9876500010', '2024-08-01', 'Active'],
      ['24AID003', 'Arjun Bhatia', 'arjun.bhatia@student.smartcampus.edu', '9876543211', 'AI&DS', 3, 'A', '2005-05-30', 'Male', '56 Sector 17, Chandigarh', 'Harish Bhatia', '9876500011', '2024-08-01', 'Active'],
      ['23AID010', 'Zoya Khan', 'zoya.khan@student.smartcampus.edu', '9876543212', 'AI&DS', 5, 'A', '2004-12-11', 'Female', '18 Banjara Hills, Hyderabad', 'Imran Khan', '9876500012', '2023-08-01', 'Active'],
      ['24ECE001', 'Vivaan Gupta', 'vivaan.gupta@student.smartcampus.edu', '9876543213', 'ECE', 3, 'A', '2005-07-07', 'Male', '44 Gomti Nagar, Lucknow', 'Alok Gupta', '9876500013', '2024-08-01', 'Active'],
      ['24ECE002', 'Anika Bose', 'anika.bose@student.smartcampus.edu', '9876543214', 'ECE', 3, 'A', '2005-01-16', 'Female', '62 Ballygunge, Kolkata', 'Subrata Bose', '9876500014', '2024-08-01', 'Active'],
      ['24ECE003', 'Devansh Patel', 'devansh.patel@student.smartcampus.edu', '9876543215', 'ECE', 3, 'A', '2005-08-23', 'Male', '28 Navrangpura, Ahmedabad', 'Kiran Patel', '9876500015', '2024-08-01', 'Active'],
      ['24MEC001', 'Harshvardhan Singh', 'harsh.singh@student.smartcampus.edu', '9876543216', 'MECH', 3, 'A', '2005-04-02', 'Male', '71 Civil Lines, Jaipur', 'Mahendra Singh', '9876500016', '2024-08-01', 'Active'],
      ['24MEC002', 'Nandini Rao', 'nandini.rao@student.smartcampus.edu', '9876543217', 'MECH', 3, 'A', '2005-06-27', 'Female', '15 Malleswaram, Bengaluru', 'Venkat Rao', '9876500017', '2024-08-01', 'Active'],
      ['22CSE099', 'Raghavendra Menon', 'raghav.m@student.smartcampus.edu', '9876543218', 'CSE', 7, 'A', '2003-09-14', 'Male', '3 HSR Layout, Bengaluru', 'Gopal Menon', '9876500018', '2022-08-01', 'Graduated'],
    ];
    for (const row of studentRows) insertStudent.run(...row);

    const students = db.prepare('SELECT id, roll_no, department, semester, status FROM students').all();

    // Generate 10 recent class dates leading up to today (2026-12-02)
    const dates = [
      '2026-11-18',
      '2026-11-20',
      '2026-11-21',
      '2026-11-24',
      '2026-11-25',
      '2026-11-27',
      '2026-11-28',
      '2026-11-30',
      '2026-12-01',
      '2026-12-02',
    ];

    const insertAttendance = db.prepare(`
      INSERT INTO attendance (student_id, course_id, date, status, marked_by, remarks)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    // Deliberately give a few students lower attendance so the <75% alert panel is meaningful
    const lowAttendanceRolls = new Set(['24CSE003', '24CSE005', '24AID003', '24ECE003']);

    for (const course of courses) {
      const matchingStudents = students.filter(
        (s) => s.department === course.department && s.semester === course.semester && s.status === 'Active'
      );
      matchingStudents.forEach((student, sIdx) => {
        const isLow = lowAttendanceRolls.has(student.roll_no);
        dates.forEach((date, dIdx) => {
          let status = 'Present';
          let remarks = '';
          if (isLow) {
            if ((dIdx + sIdx) % 3 === 0 || dIdx % 2 === 1) {
              status = 'Absent';
              remarks = 'Unexcused absence';
            } else if (dIdx === 4) {
              status = 'Late';
            }
          } else {
            if ((sIdx + dIdx) % 9 === 0) {
              status = 'Absent';
            } else if ((sIdx + dIdx) % 7 === 0) {
              status = 'Late';
            }
          }
          insertAttendance.run(student.id, course.id, date, status, course.faculty_id, remarks);
        });
      });
    }

    const insertMarks = db.prepare(`
      INSERT INTO marks (student_id, course_id, exam_type, max_marks, obtained_marks, graded_by)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    const examTemplates = [
      { type: 'Internal 1', max: 25 },
      { type: 'Internal 2', max: 25 },
      { type: 'Assignment', max: 10 },
      { type: 'Lab', max: 20 },
      { type: 'Final', max: 100 },
    ];

    for (const course of courses) {
      const matchingStudents = students.filter(
        (s) => s.department === course.department && s.semester === course.semester && s.status === 'Active'
      );
      matchingStudents.forEach((student, idx) => {
        // Vary performance deterministically across students
        const baseRatio = student.roll_no === '24CSE003'
          ? 0.37
          : student.roll_no === '24ECE003'
            ? 0.52
            : 0.68 + ((idx * 7) % 28) / 100;

        examTemplates.forEach((exam, eIdx) => {
          const jitter = ((idx + eIdx) % 5 - 2) * 0.03;
          const clamped = Math.max(0.25, Math.min(0.98, baseRatio + jitter));
          const obtained = Math.round(exam.max * clamped * 2) / 2;
          insertMarks.run(student.id, course.id, exam.type, exam.max, obtained, course.faculty_id);
        });
      });
    }

    const insertNotice = db.prepare(`
      INSERT INTO notices (title, body, category, posted_by)
      VALUES (?, ?, ?, ?)
    `);

    insertNotice.run(
      'End-Semester Practical Viva Schedule Released',
      'CSE and AI&DS Sem 3 lab evaluations run Dec 10–14. Students must carry signed lab records and achieve minimum 75% attendance.',
      'Exam',
      facByEmp['FAC-101']
    );
    insertNotice.run(
      'Attendance Deficiency Review – Action Required',
      'Students below 75% cumulative attendance by Dec 8 must meet their faculty advisor with medical/valid documentation.',
      'Attendance',
      facByEmp['FAC-102']
    );
    insertNotice.run(
      'Smart Campus AI & Robotics Symposium',
      'Guest lecture by industry architects this Friday at 2:00 PM in Auditorium B. Open to all Sem 3 & Sem 5 students.',
      'Event',
      facByEmp['FAC-103']
    );

    db.exec('COMMIT');
    return true;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
