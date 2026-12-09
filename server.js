const express = require("express");
const db = require("./db");
const bcrypt = require("bcryptjs");
const cors = require("cors");
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const app = express();

const PORT = 3000;
// Resume Upload Configuration

const resumeFolder = path.join(__dirname, "uploads", "resumes");

if (!fs.existsSync(resumeFolder)) {
    fs.mkdirSync(resumeFolder, { recursive: true });
}

const storage = multer.diskStorage({
    destination: function (req, file, cb) {
        cb(null, resumeFolder);
    },

    filename: function (req, file, cb) {
        const uniqueName = Date.now() + "-" +
            Math.round(Math.random() * 1E9) + ".pdf";

        cb(null, uniqueName);
    }
});

const upload = multer({
    storage: storage,
    limits: {
        fileSize: 5 * 1024 * 1024
    },
    fileFilter: function (req, file, cb) {
        if (file.mimetype === "application/pdf") {
            cb(null, true);
        } else {
            cb(new Error("Only PDF files are allowed."));
        }
    }
});
// Middleware
app.use(express.json());

app.use(cors({
    origin: "http://127.0.0.1:5500",
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type"]
}));

// Home API
app.get("/", (req, res) => {
    res.send("APS CAREER HUB Backend is Running Successfully!");
});

// Test API
app.get("/api/health", (req, res) => {
    res.json({
        status: "success",
        message: "APS CAREER HUB Backend Connected!"
    });
});

// Test MySQL Database
app.get("/api/db-test", async (req, res) => {
    try {
        const [rows] = await db.query("SHOW TABLES");

        res.json({
            status: "success",
            message: "APS CAREER HUB MySQL Database Connected!",
            tables: rows
        });

    } catch (error) {
        res.status(500).json({
            status: "error",
            message: error.message
        });
    }
});
// Student Registration API
app.post("/api/register", async (req, res) => {
    try {
        const {
            full_name,
            usn,
            branch,
            semester,
            email,
            phone,
            password
        } = req.body;

        if (!full_name || !usn || !branch || !semester ||
            !email || !phone || !password) {
            return res.status(400).json({
                status: "error",
                message: "Please fill all required fields."
            });
        }

        const passwordHash = await bcrypt.hash(password, 10);

        await db.execute(
            `INSERT INTO students
            (full_name, usn, branch, semester, email, phone, password_hash)
            VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [
                full_name,
                usn,
                branch,
                semester,
                email,
                phone,
                passwordHash
            ]
        );

        res.status(201).json({
            status: "success",
            message: "Student registered successfully!"
        });

    } catch (error) {
        if (error.code === "ER_DUP_ENTRY") {
            return res.status(409).json({
                status: "error",
                message: "This USN or email is already registered."
            });
        }

        res.status(500).json({
            status: "error",
            message: "Registration failed."
        });
    }
});
// Student Login API
app.post("/api/login", async (req, res) => {
    try {
        const { usn, password } = req.body;

        if (!usn || !password) {
            return res.status(400).json({
                status: "error",
                message: "Please enter USN and password."
            });
        }

        const [rows] = await db.execute(
"SELECT id, full_name, usn, email, phone, branch, semester, section, password_hash FROM students WHERE usn = ? LIMIT 1",            [usn]
        );

        if (rows.length === 0) {
            return res.status(401).json({
                status: "error",
                message: "Student not found. Please check your USN."
            });
        }

        const student = rows[0];
        console.log("STUDENT DATA FROM DATABASE:", student);

        const passwordMatch = await bcrypt.compare(
            password,
            student.password_hash
        );

        if (!passwordMatch) {
            return res.status(401).json({
                status: "error",
                message: "Incorrect password."
            });
        }

        res.json({
            status: "success",
            message: "Login successful!",
            student: {
    id: student.id,
    full_name: student.full_name,
    usn: student.usn,
    email: student.email,
    phone: student.phone,
    branch: student.branch,
    semester: student.semester,
    section: student.section
}
        });

    } catch (error) {
        console.error("Login error:", error);

        res.status(500).json({
            status: "error",
            message: "Login failed. Please try again."
        });
    }
});
// Start Server
// GET ALL COMPANIES
app.get("/api/companies", async (req, res) => {
    try {
        const [rows] = await db.execute(
            `SELECT id,
                    company_name AS name,
                    email,
                    job_role AS role,
                    min_cgpa AS cgpa
             FROM companies
             ORDER BY id DESC`
        );

        res.json({
            status: "success",
            companies: rows
        });

    } catch (error) {
        console.error("Company fetch error:", error);

        res.status(500).json({
            status: "error",
            message: "Unable to fetch companies."
        });
    }
});


// ADD NEW COMPANY
app.post("/api/companies", async (req, res) => {
    try {
        const { name, email, role, cgpa } = req.body;

        if (!name || !email || !role ||
            cgpa === undefined ||
            Number(cgpa) < 0 || Number(cgpa) > 10) {

            return res.status(400).json({
                status: "error",
                message: "Please enter valid company details."
            });
        }

        const [result] = await db.execute(
            `INSERT INTO companies
             (company_name, email, job_role, min_cgpa)
             VALUES (?, ?, ?, ?)`,
            [name.trim(), email.trim(), role.trim(), Number(cgpa)]
        );

        res.json({
            status: "success",
            message: "Company added successfully!",
            companyId: result.insertId
        });

    } catch (error) {
        console.error("Company save error:", error);

        res.status(500).json({
            status: "error",
            message: "Unable to save company."
        });
    }
});
console.log("COMPANY APPLICATIONS ROUTE REGISTERED");
// COMPANY REGISTRATION
app.post("/api/company/register", async (req, res) => {

    try {
        const { company_name, email, password } = req.body;

        if (!company_name || !email || !password) {
            return res.status(400).json({
                status: "error",
                message: "Please fill in all required fields."
            });
        }

        if (password.length < 8) {
            return res.status(400).json({
                status: "error",
                message: "Password must contain at least 8 characters."
            });
        }

        const [existing] = await db.execute(
            "SELECT id FROM companies WHERE email = ?",
            [email.trim()]
        );

        if (existing.length > 0) {
            return res.status(409).json({
                status: "error",
                message: "Company email already registered."
            });
        }

        const passwordHash = await bcrypt.hash(password, 10);

        const [result] = await db.execute(
            `INSERT INTO companies
             (company_name, email, password_hash)
             VALUES (?, ?, ?)`,
            [
                company_name.trim(),
                email.trim().toLowerCase(),
                passwordHash
            ]
        );

        res.status(201).json({
            status: "success",
            message: "Company registered successfully!",
            companyId: result.insertId
        });

    } catch (error) {

        console.error("Company registration error:", error);

        res.status(500).json({
            status: "error",
            message: "Unable to register company."
        });
    }
});
// COMPANY LOGIN
app.post("/api/company/login", async (req, res) => {

    try {
        const { email, password } = req.body;

        if (!email || !password) {
            return res.status(400).json({
                status: "error",
                message: "Please enter email and password."
            });
        }

        const [companies] = await db.execute(
            "SELECT id, company_name, email, password_hash FROM companies WHERE email = ?",
            [email.trim().toLowerCase()]
        );

        if (companies.length === 0) {
            return res.status(401).json({
                status: "error",
                message: "Invalid email or password."
            });
        }

        const company = companies[0];

        if (!company.password_hash) {
            return res.status(401).json({
                status: "error",
                message: "Please register a company account first."
            });
        }

        const isValid = await bcrypt.compare(
            password,
            company.password_hash
        );

        if (!isValid) {
            return res.status(401).json({
                status: "error",
                message: "Invalid email or password."
            });
        }

        res.json({
            status: "success",
            message: "Company login successful!",
            company: {
                id: company.id,
                name: company.company_name,
                email: company.email
            }
        });

    } catch (error) {

        console.error("Company login error:", error);

        res.status(500).json({
            status: "error",
            message: "Unable to login."
        });
    }
});
// GET ALL PLACEMENT DRIVES
app.get("/api/drives", async (req, res) => {
    try {
        const [rows] = await db.execute(
            `SELECT
                d.id,
                d.company_id,
                c.company_name AS company,
                d.job_role AS role,
                d.description,
                d.min_cgpa AS cgpa,
                d.application_deadline AS deadline
             FROM placement_drives d
             INNER JOIN companies c
             ON d.company_id = c.id
             ORDER BY d.id DESC`
        );

        res.json({
            status: "success",
            drives: rows
        });

    } catch (error) {
        console.error("Drive fetch error:", error);

        res.status(500).json({
            status: "error",
            message: "Unable to fetch placement drives."
        });
    }
});


// CREATE NEW PLACEMENT DRIVE
app.post("/api/drives", async (req, res) => {
    try {
        const { company_id, role, description, cgpa, deadline } = req.body;

        if (
            !Number.isInteger(Number(company_id)) ||
            Number(company_id) <= 0 ||
            !role || !description ||
            cgpa === undefined ||
            !Number.isFinite(Number(cgpa)) ||
            Number(cgpa) < 0 || Number(cgpa) > 10 ||
            !deadline
        ) {
            return res.status(400).json({
                status: "error",
                message: "Please enter valid placement drive details."
            });
        }

        const [result] = await db.execute(
            `INSERT INTO placement_drives
            (company_id, job_role, description, min_cgpa, application_deadline)
            VALUES (?, ?, ?, ?, ?)`,
            [
                Number(company_id),
                role.trim(),
                description.trim(),
                Number(cgpa),
                deadline
            ]
        );

        res.json({
            status: "success",
            message: "Placement Drive Created Successfully!",
            driveId: result.insertId
        });

    } catch (error) {
        console.error("Drive creation error:", error);

        res.status(500).json({
            status: "error",
            message: "Unable to create placement drive."
        });
    }
});


// DELETE PLACEMENT DRIVE
app.delete("/api/drives/:id", async (req, res) => {
    try {
        const driveId = Number(req.params.id);

        const [result] = await db.execute(
            "DELETE FROM placement_drives WHERE id = ?",
            [driveId]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({
                status: "error",
                message: "Placement drive not found."
            });
        }

        res.json({
            status: "success",
            message: "Placement Drive Deleted Successfully!"
        });

    } catch (error) {
        console.error("Drive deletion error:", error);

        res.status(500).json({
            status: "error",
            message: "Unable to delete placement drive."
        });
    }
});
// GET Academic Details
app.get("/api/academic/:studentId", async (req, res) => {
    try {
        const studentId = req.params.studentId;

        const [rows] = await db.execute(
            "SELECT cgpa, sgpa FROM academic_details WHERE student_id = ?",
            [studentId]
        );

        res.json({
            status: "success",
            academic: rows.length > 0 ? rows[0] : null
        });

    } catch (error) {
        console.error("Academic fetch error:", error);
        res.status(500).json({
            status: "error",
            message: "Unable to fetch academic details."
        });
    }
});

// SAVE Academic Details
app.post("/api/academic", async (req, res) => {
    try {
        const { student_id, cgpa, sgpa } = req.body;

        if (
            !Number.isInteger(Number(student_id)) ||
            cgpa === undefined || sgpa === undefined ||
            !Number.isFinite(Number(cgpa)) ||
            !Number.isFinite(Number(sgpa)) ||
            Number(cgpa) < 0 || Number(cgpa) > 10 ||
            Number(sgpa) < 0 || Number(sgpa) > 10
        ) {
            return res.status(400).json({
                status: "error",
                message: "Enter valid Student ID, CGPA and SGPA (0–10)."
            });
        }

        await db.execute(
            `INSERT INTO academic_details (student_id, cgpa, sgpa)
             VALUES (?, ?, ?)
             ON DUPLICATE KEY UPDATE
             cgpa = VALUES(cgpa),
             sgpa = VALUES(sgpa)`,
            [Number(student_id), Number(cgpa), Number(sgpa)]
        );

        res.json({
            status: "success",
            message: "Academic details saved successfully!"
        });

    } catch (error) {
        console.error("Academic save error:", error);
        res.status(500).json({
            status: "error",
            message: "Unable to save academic details."
        });
    }
});
// APPLY FOR PLACEMENT DRIVE
app.post("/api/applications", async (req, res) => {

    try {

        const { student_id, drive_id } = req.body;

        if (
            !Number.isInteger(Number(student_id)) ||
            Number(student_id) <= 0 ||
            !Number.isInteger(Number(drive_id)) ||
            Number(drive_id) <= 0
        ) {
            return res.status(400).json({
                status: "error",
                message: "Invalid student or placement drive."
            });
        }

        // Check whether student exists
        const [students] = await db.execute(
            "SELECT id FROM students WHERE id = ?",
            [Number(student_id)]
        );

        if (students.length === 0) {
            return res.status(404).json({
                status: "error",
                message: "Student not found."
            });
        }

        // Get student's CGPA
        const [academic] = await db.execute(
            "SELECT cgpa FROM academic_details WHERE student_id = ?",
            [Number(student_id)]
        );

        if (
            academic.length === 0 ||
            academic[0].cgpa === null
        ) {
            return res.status(400).json({
                status: "error",
                message: "Please update your academic details before applying."
            });
        }

        const studentCGPA = Number(academic[0].cgpa);

        // Get placement drive requirement
        const [drives] = await db.execute(
            "SELECT id, min_cgpa, application_deadline FROM placement_drives WHERE id = ?",
            [Number(drive_id)]
        );

        if (drives.length === 0) {
            return res.status(404).json({
                status: "error",
                message: "Placement drive not found."
            });
        }
        

        const requiredCGPA = Number(drives[0].min_cgpa);

console.log("Student CGPA:", studentCGPA);
console.log("Required CGPA:", requiredCGPA);

// Check placement application deadline FIRST
const deadline = new Date(drives[0].application_deadline);
console.log("Raw deadline:", drives[0].application_deadline);
console.log("Parsed deadline:", deadline);
console.log("Current date:", new Date());
console.log("Deadline expired:", new Date() > deadline);
if (new Date() > deadline) {
    return res.status(403).json({
        status: "error",
        message: "Application deadline has passed. You cannot apply for this placement drive."
    });
}

// Check CGPA eligibility SECOND
if (studentCGPA < requiredCGPA) {
    return res.status(403).json({
        status: "error",
        message: `You are not eligible. Required CGPA: ${requiredCGPA}. Your CGPA: ${studentCGPA}.`
    });
}


        // Check duplicate application
        const [existing] = await db.execute(
            `SELECT id FROM applications
             WHERE student_id = ? AND drive_id = ?`,
            [Number(student_id), Number(drive_id)]
        );

        if (existing.length > 0) {
            return res.status(409).json({
                status: "error",
                message: "You have already applied for this placement drive!"
            });
        }

        // Save application in MySQL
        await db.execute(
            `INSERT INTO applications
             (student_id, drive_id, application_status)
             VALUES (?, ?, 'Shortlisted')`,
            [Number(student_id), Number(drive_id)]
        );

        res.json({
            status: "success",
            message: "Application submitted successfully!"
        });

    } catch (error) {

        console.error("Application error:", error);

        res.status(500).json({
            status: "error",
            message: "Unable to submit application."
        });

    }

});
// GET STUDENT APPLICATION STATUS
app.get("/api/applications/student/:studentId", async (req, res) => {

    try {

        const studentId = Number(req.params.studentId);

        if (!Number.isInteger(studentId) || studentId <= 0) {
            return res.status(400).json({
                status: "error",
                message: "Invalid student ID."
            });
        }

        const [applications] = await db.execute(
            `SELECT
                a.id,
                a.student_id,
                a.drive_id,
                a.application_status,
                a.applied_at,
                d.job_role,
                d.application_deadline,
                c.company_name
             FROM applications a
             JOIN placement_drives d ON a.drive_id = d.id
             JOIN companies c ON d.company_id = c.id
             WHERE a.student_id = ?
             ORDER BY a.applied_at DESC`,
            [studentId]
        );

        res.json({
            status: "success",
            applications: applications
        });

    } catch (error) {

        console.error("Student application fetch error:", error);

        res.status(500).json({
            status: "error",
            message: "Unable to fetch applications."
        });

    }

});
// UPDATE STUDENT APPLICATION STATUS
app.put("/api/officer/applications/:id/status", async (req, res) => {

    try {

        const applicationId = Number(req.params.id);
        const { status } = req.body;

        const allowedStatuses = [
            "Pending",
            "Shortlisted",
            "Rejected",
            "Selected"
        ];

        if (!Number.isInteger(applicationId) || applicationId <= 0) {
            return res.status(400).json({
                status: "error",
                message: "Invalid application ID."
            });
        }

        if (!allowedStatuses.includes(status)) {
            return res.status(400).json({
                status: "error",
                message: "Invalid application status."
            });
        }

        const [result] = await db.execute(
            `UPDATE applications
             SET application_status = ?
             WHERE id = ?`,
            [status, applicationId]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({
                status: "error",
                message: "Application not found."
            });
        }

        res.json({
            status: "success",
            message: "Application status updated successfully!"
        });

    } catch (error) {

        console.error("Application status update error:", error);

        res.status(500).json({
            status: "error",
            message: "Unable to update application status."
        });

    }

});
// GET APPLICATIONS FOR A COMPANY
app.get("/api/company/applications/:companyId", async (req, res) => {
console.log("COMPANY APPLICATIONS API CALLED");
    try {

        const companyId = Number(req.params.companyId);

        if (!Number.isInteger(companyId) || companyId <= 0) {
            return res.status(400).json({
                status: "error",
                message: "Invalid company ID."
            });
        }

        const [applications] = await db.execute(
            `SELECT
                a.id,
                a.student_id,
                a.drive_id,
                a.application_status,
                a.applied_at,
                s.full_name,
                s.usn,
                s.branch,
                s.semester,
                ac.cgpa,
                c.company_name,
                d.job_role
             FROM applications a
             JOIN students s ON a.student_id = s.id
             JOIN placement_drives d ON a.drive_id = d.id
             JOIN companies c ON d.company_id = c.id
             LEFT JOIN academic_details ac ON s.id = ac.student_id
             WHERE c.id = ?
             ORDER BY a.applied_at DESC`,
            [companyId]
        );

        res.json({
            status: "success",
            applications: applications
        });

    } catch (error) {

        console.error("Company applications error:", error);

        res.status(500).json({
            status: "error",
            message: "Unable to fetch company applicants."
        });

    }

});
// GET ALL APPLICATIONS FOR PLACEMENT OFFICER
app.get("/api/officer/applications", async (req, res) => {

    try {

        const [applications] = await db.execute(
            `SELECT
                a.id,
                a.student_id,
                a.drive_id,
                a.application_status,
                a.applied_at,
                s.full_name,
                s.usn,
                s.branch,
                s.semester,
                ac.cgpa,
                c.company_name,
                d.job_role
             FROM applications a
             JOIN students s ON a.student_id = s.id
             JOIN placement_drives d ON a.drive_id = d.id
             JOIN companies c ON d.company_id = c.id
             LEFT JOIN academic_details ac ON s.id = ac.student_id
             ORDER BY a.applied_at DESC`
        );

        res.json({
            status: "success",
            applications: applications
        });

    } catch (error) {

        console.error("Officer applications error:", error);

        res.status(500).json({
            status: "error",
            message: "Unable to fetch student applications."
        });

    }

});
/// GET ALL STUDENTS WITH ACADEMIC DETAILS
app.get("/api/students", async (req, res) => {

    try {

        const search = req.query.search || "";

        const [students] = await db.query(
            `SELECT
                s.id,
                s.usn,
                s.full_name,
                s.email,
                s.phone,
                s.branch,
                s.semester,
                s.section,
                a.cgpa,
                a.sgpa
             FROM students s
             LEFT JOIN academic_details a
             ON s.id = a.student_id
             WHERE s.full_name LIKE ? OR s.usn LIKE ?
             ORDER BY s.full_name`,
            [`%${search}%`, `%${search}%`]
        );

        res.json({
            status: "success",
            students: students
        });

    } catch (error) {

        console.error("Student fetch error:", error);

        res.status(500).json({
            status: "error",
            message: "Unable to fetch students."
        });

    }

});
// GET STUDENT TECHNICAL SKILLS
app.get("/api/skills/:studentId", async (req, res) => {

    try {

        const studentId = Number(req.params.studentId);

        const [rows] = await db.execute(
            "SELECT skills FROM student_skills WHERE student_id = ?",
            [studentId]
        );

        if (rows.length === 0) {
            return res.json({
                status: "success",
                skills: []
            });
        }

        const skills = typeof rows[0].skills === "string"
            ? JSON.parse(rows[0].skills)
            : rows[0].skills;

        res.json({
            status: "success",
            skills: skills
        });

    } catch (error) {

        console.error("Skills fetch error:", error);

        res.status(500).json({
            status: "error",
            message: "Unable to fetch skills."
        });

    }

});
// SAVE STUDENT TECHNICAL SKILLS
app.post("/api/skills", async (req, res) => {

    try {

        const studentId = Number(req.body.student_id);
        const skills = req.body.skills;

        if (!Number.isInteger(studentId) || studentId <= 0 || !Array.isArray(skills)) {
            return res.status(400).json({
                status: "error",
                message: "Invalid student ID or skills."
            });
        }

        const skillsJSON = JSON.stringify(skills);

        await db.execute(
            `INSERT INTO student_skills (student_id, skills)
             VALUES (?, ?)
             ON DUPLICATE KEY UPDATE skills = VALUES(skills)`,
            [studentId, skillsJSON]
        );

        res.json({
            status: "success",
            message: "Technical skills saved successfully!"
        });

    } catch (error) {

        console.error("Skills save error:", error);

        res.status(500).json({
            status: "error",
            message: "Unable to save technical skills."
        });

    }

});
// UPLOAD STUDENT RESUME
app.post("/api/resume", upload.single("resume"), async (req, res) => {

    try {

        const studentId = Number(req.body.student_id);

        if (!Number.isInteger(studentId) || studentId <= 0) {
            return res.status(400).json({
                status: "error",
                message: "Invalid student ID."
            });
        }

        if (!req.file) {
            return res.status(400).json({
                status: "error",
                message: "Please upload a PDF resume."
            });
        }

        const [student] = await db.execute(
            "SELECT id FROM students WHERE id = ?",
            [studentId]
        );

        if (student.length === 0) {
            fs.unlinkSync(req.file.path);

            return res.status(404).json({
                status: "error",
                message: "Student not found."
            });
        }

        await db.execute(
            `INSERT INTO student_resumes (student_id, file_name, file_path)
             VALUES (?, ?, ?)
             ON DUPLICATE KEY UPDATE
             file_name = VALUES(file_name),
             file_path = VALUES(file_path),
             uploaded_at = CURRENT_TIMESTAMP`,
            [studentId, req.file.originalname, req.file.path]
        );

        res.json({
            status: "success",
            message: "Resume uploaded successfully!"
        });

    } catch (error) {

        console.error("Resume upload error:", error);

        if (req.file && fs.existsSync(req.file.path)) {
            fs.unlinkSync(req.file.path);
        }

        res.status(500).json({
            status: "error",
            message: "Unable to upload resume."
        });

    }

});
// GET STUDENT RESUME DETAILS
app.get("/api/resume/:studentId", async (req, res) => {

    try {

        const studentId = Number(req.params.studentId);

        const [rows] = await db.execute(
            `SELECT file_name, uploaded_at
             FROM student_resumes
             WHERE student_id = ?`,
            [studentId]
        );

        if (rows.length === 0) {
            return res.json({
                status: "success",
                resume: null
            });
        }

        res.json({
            status: "success",
            resume: rows[0]
        });

    } catch (error) {

        console.error("Resume fetch error:", error);

        res.status(500).json({
            status: "error",
            message: "Unable to fetch resume."
        });

    }

});
// VIEW / DOWNLOAD STUDENT RESUME
app.get("/api/resume/file/:studentId", async (req, res) => {

    try {

        const studentId = Number(req.params.studentId);

        const [rows] = await db.execute(
            `SELECT file_name, file_path
             FROM student_resumes
             WHERE student_id = ?`,
            [studentId]
        );

        if (rows.length === 0) {
            return res.status(404).json({
                status: "error",
                message: "Resume not found."
            });
        }

        const resume = rows[0];

        if (!fs.existsSync(resume.file_path)) {
            return res.status(404).json({
                status: "error",
                message: "Resume file not found."
            });
        }

        if (req.query.download === "1") {

            return res.download(
                resume.file_path,
                resume.file_name
            );

        }

        res.setHeader("Content-Type", "application/pdf");

        res.setHeader(
            "Content-Disposition",
            `inline; filename="${path.basename(resume.file_name)}"`
        );

        res.sendFile(path.resolve(resume.file_path));

    } catch (error) {

        console.error("Resume file error:", error);

        res.status(500).json({
            status: "error",
            message: "Unable to open resume."
        });

    }

});
// UPDATE STUDENT PROFILE
app.put("/api/profile/:studentId", async (req, res) => {

    try {

        const studentId = Number(req.params.studentId);

        const {
            full_name,
            email,
            phone,
            branch,
            semester,
            section
        } = req.body;

        if (!Number.isInteger(studentId) || studentId <= 0) {
            return res.status(400).json({
                status: "error",
                message: "Invalid student ID."
            });
        }

        if (!full_name || !email || !phone || !branch || !semester || !section) {
            return res.status(400).json({
                status: "error",
                message: "All profile fields are required."
            });
        }

        const [result] = await db.execute(
            `UPDATE students
             SET full_name = ?,
                 email = ?,
                 phone = ?,
                 branch = ?,
                 semester = ?,
                 section = ?
             WHERE id = ?`,
            [
                full_name.trim(),
                email.trim(),
                phone.trim(),
                branch.trim(),
                semester,
                section.trim(),
                studentId
            ]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({
                status: "error",
                message: "Student not found."
            });
        }

        res.json({
            status: "success",
            message: "Profile updated successfully!"
        });

    } catch (error) {

        console.error("Profile update error:", error);

        if (error.code === "ER_DUP_ENTRY") {
            return res.status(409).json({
                status: "error",
                message: "Email address already exists."
            });
        }

        res.status(500).json({
            status: "error",
            message: "Unable to update profile."
        });

    }

});
console.log("PROFILE UPDATE ROUTE REGISTERED");
// CHANGE STUDENT PASSWORD
app.put("/api/change-password/:studentId", async (req, res) => {

    try {

        const studentId = Number(req.params.studentId);
        const { currentPassword, newPassword } = req.body;

        if (!Number.isInteger(studentId) || studentId <= 0) {
            return res.status(400).json({
                status: "error",
                message: "Invalid student ID."
            });
        }

        if (!currentPassword || !newPassword) {
            return res.status(400).json({
                status: "error",
                message: "Please fill in all password fields."
            });
        }

        if (newPassword.length < 8) {
            return res.status(400).json({
                status: "error",
                message: "New password must contain at least 8 characters."
            });
        }

        if (currentPassword === newPassword) {
            return res.status(400).json({
                status: "error",
                message: "New password must be different from current password."
            });
        }

        const [students] = await db.execute(
            "SELECT password_hash FROM students WHERE id = ?",
            [studentId]
        );

        if (students.length === 0) {
            return res.status(404).json({
                status: "error",
                message: "Student not found."
            });
        }

        const isValid = await bcrypt.compare(
            currentPassword,
            students[0].password_hash
        );

        if (!isValid) {
            return res.status(401).json({
                status: "error",
                message: "Current password is incorrect."
            });
        }

        const newPasswordHash = await bcrypt.hash(newPassword, 10);

        await db.execute(
            "UPDATE students SET password_hash = ? WHERE id = ?",
            [newPasswordHash, studentId]
        );

        res.json({
            status: "success",
            message: "Password changed successfully!"
        });

    } catch (error) {

        console.error("Change password error:", error);

        res.status(500).json({
            status: "error",
            message: "Unable to change password."
        });

    }

});
console.log("CHANGE PASSWORD ROUTE REGISTERED");
console.log("REGISTERED ROUTES:");
app.router.stack.forEach((r) => {
if (r.route) {
        console.log(r.route.path);
    }
});
app.listen(PORT, () => {
    console.log(`APS CAREER HUB Server running at http://localhost:${PORT}`);
});