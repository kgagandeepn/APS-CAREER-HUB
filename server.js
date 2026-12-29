const express = require("express");
const db = require("./db");
const XLSX = require("xlsx");
const bcrypt = require("bcryptjs");
const cors = require("cors");
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");

const app = express();
app.use(express.json());

// ==========================================
// MIDDLEWARE
// ==========================================

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, "public"), {
    index: false
}));

app.use(cors({
    origin: "http://127.0.0.1:5500",
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"]
}));

// ==========================================
// VERIFY OFFICER AUTHENTICATION
// ==========================================

function verifyOfficer(req, res, next) {

    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
        return res.status(401).json({
            status: "error",
            message: "Officer authentication required."
        });
    }

    if (!process.env.OFFICER_TOKEN_SECRET) {
        return res.status(500).json({
            status: "error",
            message: "Officer authentication is not configured."
        });
    }

    const token = authHeader.split(" ")[1];
    const parts = token.split(".");

    if (parts.length !== 2) {
        return res.status(401).json({
            status: "error",
            message: "Invalid authentication token."
        });
    }

    const [payload, signature] = parts;

    const expectedSignature = crypto
        .createHmac("sha256", process.env.OFFICER_TOKEN_SECRET)
        .update(payload)
        .digest("base64url");

    const signatureBuffer = Buffer.from(signature);
    const expectedBuffer = Buffer.from(expectedSignature);

    if (
        signatureBuffer.length !== expectedBuffer.length ||
        !crypto.timingSafeEqual(signatureBuffer, expectedBuffer)
    ) {
        return res.status(401).json({
            status: "error",
            message: "Invalid authentication token."
        });
    }

    try {

        const data = JSON.parse(
            Buffer.from(payload, "base64url").toString()
        );

        if (
            data.role !== "officer" ||
            !Number.isInteger(data.exp) ||
            data.exp <= Math.floor(Date.now() / 1000)
        ) {
            return res.status(401).json({
                status: "error",
                message: "Session expired. Please log in again."
            });
        }

        next();

    } catch (error) {

        return res.status(401).json({
            status: "error",
            message: "Invalid authentication token."
        });

    }
}
// ==========================================
// STUDENT AUTHENTICATION MIDDLEWARE
// ==========================================

function verifyStudent(req, res, next) {

    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
        return res.status(401).json({
            status: "error",
            message: "Student authentication required."
        });
    }

    if (!process.env.STUDENT_TOKEN_SECRET) {
        return res.status(500).json({
            status: "error",
            message: "Student authentication is not configured."
        });
    }

    const token = authHeader.split(" ")[1];
    const parts = token.split(".");

    if (parts.length !== 2) {
        return res.status(401).json({
            status: "error",
            message: "Invalid student token."
        });
    }

    const [payload, signature] = parts;

    const expectedSignature = crypto
        .createHmac("sha256", process.env.STUDENT_TOKEN_SECRET)
        .update(payload)
        .digest("base64url");

    const signatureBuffer = Buffer.from(signature);
    const expectedBuffer = Buffer.from(expectedSignature);

    if (
        signatureBuffer.length !== expectedBuffer.length ||
        !crypto.timingSafeEqual(signatureBuffer, expectedBuffer)
    ) {
        return res.status(401).json({
            status: "error",
            message: "Invalid student token."
        });
    }

    try {

        const data = JSON.parse(
            Buffer.from(payload, "base64url").toString()
        );

        if (
            data.role !== "student" ||
            !Number.isInteger(data.studentId) ||
            !Number.isInteger(data.exp) ||
            data.exp <= Math.floor(Date.now() / 1000)
        ) {
            return res.status(401).json({
                status: "error",
                message: "Student session expired. Please log in again."
            });
        }

        req.student = {
            id: data.studentId,
            usn: data.usn
        };

        next();

    } catch (error) {

        return res.status(401).json({
            status: "error",
            message: "Invalid student token."
        });

    }
}
// ==========================================
// RESUME UPLOAD CONFIGURATION
// ==========================================

const resumeFolder = path.join(__dirname, "uploads", "resumes");

if (!fs.existsSync(resumeFolder)) {
    fs.mkdirSync(resumeFolder, { recursive: true });
}

const storage = multer.diskStorage({

    destination: function (req, file, cb) {
        cb(null, resumeFolder);
    },

    filename: function (req, file, cb) {

        const uniqueName =
            Date.now() + "-" +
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

// ==========================================
// APSCE STU_PLACIFY HOME PAGE
// ==========================================

app.get("/", (req, res) => {
    res.sendFile(path.join(__dirname, "public", "index.html"));
});
const excelUpload = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: 10 * 1024 * 1024
    },
    fileFilter: function (req, file, cb) {

        const allowedExtensions = [".xlsx", ".xls"];

        const extension = path.extname(file.originalname).toLowerCase();

        if (allowedExtensions.includes(extension)) {
            cb(null, true);
        } else {
            cb(new Error("Only Excel files (.xlsx and .xls) are allowed."));
        }

    }
});
// ==========================================
// IMPORT STUDENTS FROM EXCEL
// ==========================================
console.log("NEW TEAM EXCEL IMPORT ROUTE LOADED");
app.post(
    "/api/officer/team-students/import",
    verifyOfficer,
    excelUpload.single("file"),
    async (req, res) => {

        let connection;

        try {

            if (!req.file) {
                return res.status(400).json({
                    status: "error",
                    message: "Please upload an Excel file."
                });
            }

            const workbook = XLSX.read(req.file.buffer, {
                type: "buffer"
            });

            const sheet = workbook.Sheets[workbook.SheetNames[0]];

            const rows = XLSX.utils.sheet_to_json(sheet, {
                defval: ""
            });

            if (rows.length === 0) {
                return res.status(400).json({
                    status: "error",
                    message: "Excel file contains no student records."
                });
            }

            function normalizeHeader(value) {
                return String(value)
                    .toLowerCase()
                    .replace(/[^a-z0-9]/g, "");
            }

            function normalizeBranch(value) {

                const branch = String(value)
                    .toUpperCase()
                    .replace(/[^A-Z0-9]/g, "");

               const branches = {
    CSE1: "CSE 1",
    CSE2: "CSE 2",
    AIML: "AIML",
    CY: "CY",
    CYBERSECURITY: "CY",
    ISE: "ISE"
};
                return branches[branch] || null;
            }
            const students = [];
const skippedStudents = [];
const seenUSNs = new Set();


            for (let i = 0; i < rows.length; i++) {

                const row = {};

                for (const key of Object.keys(rows[i])) {
                    row[normalizeHeader(key)] = rows[i][key];
                }

               const studentName = String(row.studentname || row.name || "").trim();
                const usn = String(
                    row.usn || ""
                ).trim().toUpperCase();

                const phone = String(
                    row.mobile || row.phonenumber || row.phone || ""
                ).trim();

               const email = String(row.emailid || row.emailaddress || row.email || "").trim();
                const branch = normalizeBranch(row.branch);
                if (!studentName || !branch) {
    skippedStudents.push({
        row: i + 2,
        reason: "Missing student name or invalid branch"
    });
    continue;
}

if (!/^[A-Z0-9]{8,20}$/.test(usn)) {
    skippedStudents.push({
        row: i + 2,
        name: studentName,
        reason: "Invalid or missing USN"
    });
    continue;
}

if (seenUSNs.has(usn)) {
    skippedStudents.push({
        row: i + 2,
        name: studentName,
        reason: "Duplicate USN: " + usn
    });
    continue;
}


                seenUSNs.add(usn);

                students.push([
                    studentName,
                    usn,
                    phone || null,
                    email || null,
                    branch
                ]);
            }

            connection = await db.getConnection();

            await connection.beginTransaction();

            for (const student of students) {

                await connection.query(
                    `INSERT INTO team_students
                    (student_name, usn, phone, email, branch)
                    VALUES (?, ?, ?, ?, ?)
                    ON DUPLICATE KEY UPDATE
                    student_name = VALUES(student_name),
                    phone = VALUES(phone),
                    email = VALUES(email),
                    branch = VALUES(branch)`,
                    student
                );

            }

            await connection.commit();
            console.log("FIRST STUDENT RECORD IMPORTED:", students[0] || "No valid students");
            res.json({
    status: "success",
    message: "Student Excel data imported successfully.",
    totalStudents: students.length,
    skippedCount: skippedStudents.length,
    skippedStudents: skippedStudents
});

           
        } catch (error) {

            if (connection) {
                await connection.rollback();
            }

            console.error("Excel Import Error:", error);
            console.log("CURRENT IMPORT CODE VERSION: DEC15-V2");

            res.status(500).json({
                status: "error",
               message: "DEC15 UPDATED ROUTE: " + (error.message || "Student import failed.")
            });

        } finally {

            if (connection) {
                connection.release();
            }

        }

    }
);

// ==========================================
// HEALTH CHECK API
// ==========================================

app.get("/api/health", (req, res) => {

    res.json({
        status: "success",
        message: "APSCE STU_PLACIFY. Backend Connected!"
    });

});

// ==========================================
// DATABASE TEST API
// ==========================================

app.get("/api/db-test", async (req, res) => {
    console.log("IMPORT ROUTE ENTERED DEC15");

    try {

        const [rows] = await db.query("SHOW TABLES");

        res.json({
            status: "success",
            message: "APSCE STU_PLACIFY. MySQL Database Connected!",
            tables: rows
        });

    } catch (error) {

        res.status(500).json({
            status: "error",
            message: error.message
        });

    }

});
// ==========================================
// OFFICER LOGIN
// ==========================================

app.post("/api/officer/login", async (req, res) => {
    try {
        const { id, password } = req.body;

        if (!id || !password) {
            return res.status(400).json({
                status: "error",
                message: "Please enter Officer ID and Password."
            });
        }

        if (
            !process.env.OFFICER_ID ||
            !process.env.OFFICER_PASSWORD_HASH ||
            !process.env.OFFICER_TOKEN_SECRET
        ) {
            return res.status(500).json({
                status: "error",
                message: "Officer login configuration is missing."
            });
        }

        const validID = id === process.env.OFFICER_ID;

        const validPassword = await bcrypt.compare(
            password,
            process.env.OFFICER_PASSWORD_HASH
        );

        if (!validID || !validPassword) {
            return res.status(401).json({
                status: "error",
                message: "Invalid Officer ID or Password."
            });
        }

        const payload = {
            role: "officer",
            exp: Math.floor(Date.now() / 1000) + (8 * 60 * 60)
        };

        const encodedPayload = Buffer
            .from(JSON.stringify(payload))
            .toString("base64url");

        const signature = crypto
            .createHmac("sha256", process.env.OFFICER_TOKEN_SECRET)
            .update(encodedPayload)
            .digest("base64url");

        const token = encodedPayload + "." + signature;

        res.json({
            status: "success",
            message: "Officer login successful!",
            token: token
        });

    } catch (error) {
        console.error("Officer login error:", error);

        res.status(500).json({
            status: "error",
            message: "Officer login failed."
        });
    }
});


// ==========================================
// STUDENT LOGIN
// ==========================================

app.post("/api/login", async (req, res) => {
    try {
        const { usn, password } = req.body;

        if (!usn || !password) {
            return res.status(400).json({
                status: "error",
                message: "Please enter USN and password."
            });
        }

        const [students] = await db.execute(
            "SELECT * FROM students WHERE usn = ?",
            [usn.trim()]
        );

        if (students.length === 0) {
            return res.status(401).json({
                status: "error",
                message: "Student not found."
            });
        }

        const student = students[0];

        const validPassword = await bcrypt.compare(
            password,
            student.password_hash
        );

        if (!validPassword) {
            return res.status(401).json({
                status: "error",
                message: "Incorrect password."
            });
        }

        if (!process.env.STUDENT_TOKEN_SECRET) {
            return res.status(500).json({
                status: "error",
                message: "Student authentication is not configured."
            });
        }

        const payload = {
            role: "student",
            studentId: student.id,
            usn: student.usn,
            exp: Math.floor(Date.now() / 1000) + (8 * 60 * 60)
        };

        const encodedPayload = Buffer
            .from(JSON.stringify(payload))
            .toString("base64url");

        const signature = crypto
            .createHmac("sha256", process.env.STUDENT_TOKEN_SECRET)
            .update(encodedPayload)
            .digest("base64url");

        const token = encodedPayload + "." + signature;

        res.json({
            status: "success",
            message: "Login successful!",
            token: token,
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
        console.error("Student login error:", error);

        res.status(500).json({
            status: "error",
            message: "Student login failed."
        });
    }
});


// ==========================================
// GET ALL COMPANIES
// ==========================================

app.get("/api/companies", async (req, res) => {
    try {
        const [rows] = await db.query(
            "SELECT * FROM companies ORDER BY id DESC"
        );

        res.json({
            status: "success",
            companies: rows
        });

    } catch (error) {
        console.error("Company Fetch Error:", error);

        res.status(500).json({
            status: "error",
            message: "Unable to fetch companies."
        });
    }
});
// ==========================================
// ADD NEW COMPANY - OFFICER ONLY
// ==========================================

app.post("/api/companies", verifyOfficer, async (req, res) => {

    try {

        const { name, email, role, cgpa } = req.body;

        if (
            !name || !email || !role ||
            cgpa === undefined ||
            Number(cgpa) < 0 ||
            Number(cgpa) > 10
        ) {
            return res.status(400).json({
                status: "error",
                message: "Please enter valid company details."
            });
        }

        const [result] = await db.execute(
            `INSERT INTO companies
             (company_name, email, job_role, min_cgpa)
             VALUES (?, ?, ?, ?)`,
            [
                name.trim(),
                email.trim(),
                role.trim(),
                Number(cgpa)
            ]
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

// ==========================================
// COMPANY REGISTRATION
// ==========================================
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
                message: "Please fill in all required fields."
            });
        }

        if (password.length < 8) {
            return res.status(400).json({
                message: "Password must contain at least 8 characters."
            });
        }

        const [existing] = await db.execute(
            "SELECT id FROM students WHERE usn = ? OR email = ?",
            [usn.trim(), email.trim().toLowerCase()]
        );

        if (existing.length > 0) {
            return res.status(409).json({
                message: "USN or email already registered."
            });
        }

        const passwordHash = await bcrypt.hash(password, 10);

        await db.execute(
            `INSERT INTO students
            (full_name, usn, branch, semester, email, phone, password_hash)
            VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [
                full_name.trim(),
                usn.trim(),
                branch,
                semester,
                email.trim().toLowerCase(),
                phone.trim(),
                passwordHash
            ]
        );

        res.status(201).json({
            status: "success",
            message: "Student registered successfully!"
        });

    } catch (error) {
        console.error("Student registration error:", error);

        res.status(500).json({
            message: "Unable to register student."
        });
    }
});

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
            [email.trim().toLowerCase()]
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

// ==========================================
// COMPANY LOGIN
// ==========================================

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
            `SELECT id, company_name, email, password_hash
             FROM companies
             WHERE email = ?`,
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

// ==========================================
// GET ALL PLACEMENT DRIVES
// ==========================================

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

// ==========================================
// CREATE PLACEMENT DRIVE - OFFICER ONLY
// ==========================================

app.post("/api/drives", verifyOfficer, async (req, res) => {

    try {

        const {
            company_id,
            role,
            description,
            cgpa,
            deadline
        } = req.body;

        if (
            !Number.isInteger(Number(company_id)) ||
            Number(company_id) <= 0 ||
            !role || !description ||
            cgpa === undefined ||
            !Number.isFinite(Number(cgpa)) ||
            Number(cgpa) < 0 ||
            Number(cgpa) > 10 ||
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

// ==========================================
// DELETE PLACEMENT DRIVE - OFFICER ONLY
// ==========================================

app.delete("/api/drives/:id", verifyOfficer, async (req, res) => {

    try {

        const driveId = Number(req.params.id);

        if (!Number.isInteger(driveId) || driveId <= 0) {
            return res.status(400).json({
                status: "error",
                message: "Invalid placement drive ID."
            });
        }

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

// ==========================================
// GET ACADEMIC DETAILS
// ==========================================

app.get("/api/academic/:studentId", async (req, res) => {

    try {

        const studentId = req.params.studentId;

        const [rows] = await db.execute(
            `SELECT cgpa, sgpa
             FROM academic_details
             WHERE student_id = ?`,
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

// ==========================================
// SAVE ACADEMIC DETAILS
// ==========================================

app.post("/api/academic", async (req, res) => {

    try {

        const { student_id, cgpa, sgpa } = req.body;

        if (
            !Number.isInteger(Number(student_id)) ||
            cgpa === undefined ||
            sgpa === undefined ||
            !Number.isFinite(Number(cgpa)) ||
            !Number.isFinite(Number(sgpa)) ||
            Number(cgpa) < 0 ||
            Number(cgpa) > 10 ||
            Number(sgpa) < 0 ||
            Number(sgpa) > 10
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
            [
                Number(student_id),
                Number(cgpa),
                Number(sgpa)
            ]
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

// ==========================================
// APPLY FOR PLACEMENT DRIVE
// ==========================================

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

        const [drives] = await db.execute(
            `SELECT id, min_cgpa, application_deadline
             FROM placement_drives
             WHERE id = ?`,
            [Number(drive_id)]
        );

        if (drives.length === 0) {
            return res.status(404).json({
                status: "error",
                message: "Placement drive not found."
            });
        }

        const requiredCGPA = Number(drives[0].min_cgpa);

        const deadline = new Date(drives[0].application_deadline);

        if (new Date() > deadline) {
            return res.status(403).json({
                status: "error",
                message: "Application deadline has passed. You cannot apply for this placement drive."
            });
        }

        if (studentCGPA < requiredCGPA) {
            return res.status(403).json({
                status: "error",
                message: `You are not eligible. Required CGPA: ${requiredCGPA}. Your CGPA: ${studentCGPA}.`
            });
        }

        const [existing] = await db.execute(
            `SELECT id FROM applications
             WHERE student_id = ? AND drive_id = ?`,
            [
                Number(student_id),
                Number(drive_id)
            ]
        );

        if (existing.length > 0) {
            return res.status(409).json({
                status: "error",
                message: "You have already applied for this placement drive!"
            });
        }

        await db.execute(
            `INSERT INTO applications
             (student_id, drive_id, application_status)
             VALUES (?, ?, 'Shortlisted')`,
            [
                Number(student_id),
                Number(drive_id)
            ]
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

// ==========================================
// GET STUDENT APPLICATION STATUS
// ==========================================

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

// ==========================================
// UPDATE APPLICATION STATUS - OFFICER ONLY
// ==========================================

app.put("/api/officer/applications/:id/status", verifyOfficer, async (req, res) => {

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

// ==========================================
// GET COMPANY APPLICATIONS
// ==========================================

app.get("/api/company/applications/:companyId", async (req, res) => {

    try {

        console.log("COMPANY APPLICATIONS API CALLED");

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

// ==========================================
// GET ALL APPLICATIONS - OFFICER ONLY
// ==========================================

app.get("/api/officer/applications", verifyOfficer, async (req, res) => {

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

// ==========================================
// GET ALL STUDENTS - OFFICER ONLY
// ==========================================

app.get("/api/students", verifyOfficer, async (req, res) => {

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
            [
                `%${search}%`,
                `%${search}%`
            ]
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

// ==========================================
// GET STUDENT TECHNICAL SKILLS
// ==========================================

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

// ==========================================
// SAVE STUDENT TECHNICAL SKILLS
// ==========================================

app.post("/api/skills", async (req, res) => {

    try {

        const studentId = Number(req.body.student_id);
        const skills = req.body.skills;

        if (
            !Number.isInteger(studentId) ||
            studentId <= 0 ||
            !Array.isArray(skills)
        ) {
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

// ==========================================
// UPLOAD STUDENT RESUME
// ==========================================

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
            [
                studentId,
                req.file.originalname,
                req.file.path
            ]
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

// ==========================================
// GET STUDENT RESUME DETAILS
// ==========================================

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

// ==========================================
// VIEW / DOWNLOAD STUDENT RESUME
// ==========================================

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

// ==========================================
// UPDATE STUDENT PROFILE
// ==========================================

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

        if (
            !full_name || !email || !phone ||
            !branch || !semester || !section
        ) {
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

// ==========================================
// CHANGE STUDENT PASSWORD
// ==========================================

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

// ==========================================
// REGISTERED ROUTES
// ==========================================

console.log("COMPANY APPLICATIONS ROUTE REGISTERED");
console.log("PROFILE UPDATE ROUTE REGISTERED");
console.log("CHANGE PASSWORD ROUTE REGISTERED");



// ==========================================
// START SERVER
// ==========================================
// ==========================================
// AUTOMATIC TEAM GENERATION
// ==========================================

app.post("/api/officer/generate-teams", verifyOfficer, async (req, res) => {

    let connection;

    try {

        connection = await db.getConnection();
        await connection.beginTransaction();

        // Check existing assignments and notifications
        const [assignmentCount] = await connection.query(
            "SELECT COUNT(*) AS total FROM team_assignments"
        );

        const [notificationCount] = await connection.query(
            "SELECT COUNT(*) AS total FROM team_notifications"
        );

        if (
            assignmentCount[0].total > 0 ||
            notificationCount[0].total > 0
        ) {
            await connection.rollback();

            return res.status(400).json({
                status: "error",
                message: "Cannot regenerate teams because assignments or notifications already exist."
            });
        }

        // Branch names
        const branches = ["CSE 1", "CSE 2", "AIML", "CY", "ISE"];

        const studentsByBranch = {};

        // Fetch students sorted by USN
        for (const branch of branches) {

            const [students] = await connection.query(
                `SELECT id, student_name, usn
                 FROM team_students
                 WHERE branch = ?
                 ORDER BY usn ASC`,
                [branch]
            );

            studentsByBranch[branch] = students;
        }

        // Check total student count
        const totalStudents = branches.reduce(
            (total, branch) =>
                total + studentsByBranch[branch].length,
            0
        );

        if (totalStudents === 0) {
            throw new Error("No students found in the student directory.");
        }

        // Distribute students branch-wise in round-robin order
        const allStudents = [];

        const maxBranchSize = Math.max(
            ...branches.map(branch =>
                studentsByBranch[branch].length
            )
        );

        for (let i = 0; i < maxBranchSize; i++) {

            for (const branch of branches) {

                const student = studentsByBranch[branch][i];

                if (student) {
                    allStudents.push(student);
                }

            }

        }

        // Remove old teams (team_members are deleted by CASCADE)
        await connection.query(
            "DELETE FROM student_teams"
        );

        // Create teams of maximum 10 students
        const teamSize = 10;

        const totalTeams = Math.ceil(
            allStudents.length / teamSize
        );

        const teamSizes = [];

        for (let i = 0; i < totalTeams; i++) {

            const teamName = `Team ${i + 1}`;

            const [teamResult] = await connection.query(
                "INSERT INTO student_teams (team_name) VALUES (?)",
                [teamName]
            );

            const teamId = teamResult.insertId;

            const members = allStudents.slice(
                i * teamSize,
                (i + 1) * teamSize
            );

            for (const student of members) {

                await connection.query(
                    `INSERT INTO team_members
                     (team_id, team_student_id)
                     VALUES (?, ?)`,
                    [teamId, student.id]
                );

            }

            teamSizes.push({
                teamName: teamName,
                students: members.length
            });

        }

        await connection.commit();

        res.json({
            status: "success",
            message: "All students have been assigned to teams successfully.",
            totalStudents: totalStudents,
            totalTeams: totalTeams,
            teamSizes: teamSizes
        });

    } catch (error) {

        if (connection) {
            await connection.rollback();
        }

        console.error("Team Generation Error:", error);

        res.status(500).json({
            status: "error",
            message: error.message
        });

    } finally {

        if (connection) {
            connection.release();
        }

    }

});
// ==========================================
// OFFICER - INDIVIDUAL TEAM TASK ALLOCATION
// ==========================================

// ==========================================
// OFFICER - ASSIGN ONE SHARED TASK TO A TEAM
// ==========================================

app.post("/api/officer/team-assignments", verifyOfficer, async (req, res) => {

    let connection;

    try {

        const {
            team_id,
            title,
            description,
            start_date,
            due_date
        } = req.body;

        if (!team_id || !title || !start_date) {
            return res.status(400).json({
                status: "error",
                message: "Team, task title and start date are required."
            });
        }

        if (due_date && due_date < start_date) {
            return res.status(400).json({
                status: "error",
                message: "Due date cannot be earlier than start date."
            });
        }

        connection = await db.getConnection();

        await connection.beginTransaction();

        // Get all members of the selected team
        const [members] = await connection.query(
            `SELECT team_student_id
             FROM team_members
             WHERE team_id = ?`,
            [team_id]
        );

        if (members.length === 0) {

            await connection.rollback();

            return res.status(400).json({
                status: "error",
                message: "No students found in this team."
            });

        }

        // Create ONE shared assignment for the entire team
        const [assignmentResult] = await connection.query(
            `INSERT INTO team_assignments
             (
                 team_id,
                 team_student_id,
                 title,
                 description,
                 start_date,
                 due_date,
                 status
             )
             VALUES (?, NULL, ?, ?, ?, ?, 'Not Started')`,
            [
                team_id,
                title.trim(),
                description || "",
                start_date,
                due_date || null
            ]
        );

        const assignmentId = assignmentResult.insertId;

        // Notify every team member
        for (const member of members) {

            await connection.query(
                `INSERT INTO team_notifications
                 (
                     team_student_id,
                     assignment_id,
                     notification_type,
                     title,
                     message
                 )
                 VALUES (?, ?, 'assignment', ?, ?)`,
                [
                    member.team_student_id,
                    assignmentId,
                    "New Team Task Assigned",
                    `A new task "${title.trim()}" has been assigned to your team.`
                ]
            );

        }

        await connection.commit();

        res.json({
            status: "success",
            message: "Shared team task assigned successfully.",
            assignment_id: assignmentId,
            team_id: team_id,
            notified_members: members.length
        });

    } catch (error) {

        if (connection) {
            await connection.rollback();
        }

        console.error("Team Task Allocation Error:", error);

        res.status(500).json({
            status: "error",
            message: error.message
        });

    } finally {

        if (connection) {
            connection.release();
        }

    }

});
// ==========================================
// OFFICER - GET ALL INDIVIDUAL TASKS
// ==========================================
// ==========================================
// OFFICER: VIEW TEAM TASKS AND MEMBER PROGRESS
// ==========================================

app.get("/api/officer/team-assignments", verifyOfficer, async (req, res) => {

    try {

        const [assignments] = await db.query(`
            SELECT
                ta.id AS assignment_id,
                ta.team_id,
                st.team_name,

                ta.team_student_id,

                ts.id AS member_id,
                ts.student_name,
                ts.usn,
                ts.branch,

                ta.title,
                ta.description,
                ta.start_date,
                ta.due_date,
                ta.status AS task_status,

                COALESCE(
                    tap.status,
                    'Not Started'
                ) AS member_status,

                tap.updated_at AS progress_updated_at,

                ta.created_at

            FROM team_assignments ta

            LEFT JOIN student_teams st
                ON ta.team_id = st.id

            LEFT JOIN team_members tm
                ON ta.team_student_id IS NULL
                AND tm.team_id = ta.team_id

            LEFT JOIN team_students ts
                ON ts.id = COALESCE(
                    ta.team_student_id,
                    tm.team_student_id
                )

            LEFT JOIN team_assignment_progress tap
                ON tap.assignment_id = ta.id
                AND tap.team_student_id = ts.id

            ORDER BY ta.id DESC, ts.usn ASC
        `);

        res.json({
            status: "success",
            assignments: assignments
        });

    } catch (error) {

        console.error("Fetch Team Progress Error:", error);

        res.status(500).json({
            status: "error",
            message: error.message
        });

    }

});
// ==========================================
// START APSCE STU_PLACIFY. SERVER
// ==========================================
// ==========================================
// STUDENT - GET MY TEAM TASKS
// ==========================================

app.get("/api/student/team-assignments", verifyStudent, async (req, res) => {

    try {

        const studentUSN = req.student.usn;

        const [assignments] = await db.query(
            `
            SELECT
                ta.id AS assignment_id,
                ta.team_id,
                st.team_name,
                ta.title,
                ta.description,
                ta.start_date,
                ta.due_date,
                ta.status AS task_status,

                COALESCE(
                    tap.status,
                    'Not Started'
                ) AS member_status,

                tap.updated_at AS progress_updated_at,
                ta.created_at

            FROM team_students ts

            INNER JOIN team_members tm
                ON tm.team_student_id = ts.id

            INNER JOIN student_teams st
                ON st.id = tm.team_id

            INNER JOIN team_assignments ta
                ON ta.team_id = tm.team_id
                AND (
                    ta.team_student_id IS NULL
                    OR ta.team_student_id = ts.id
                )

            LEFT JOIN team_assignment_progress tap
                ON tap.assignment_id = ta.id
                AND tap.team_student_id = ts.id

            WHERE ts.usn = ?

            ORDER BY ta.id DESC
            `,
            [studentUSN]
        );

        res.json({
            status: "success",
            assignments: assignments
        });

    } catch (error) {

        console.error("Student Team Tasks Error:", error);

        res.status(500).json({
            status: "error",
            message: "Unable to fetch team tasks."
        });

    }

});
// ==========================================
// GET ALL TEAMS FOR OFFICER DASHBOARD
// ==========================================
// ==========================================
// GET ALL TEAMS WITH STUDENT DETAILS
// ==========================================

app.get("/api/officer/teams", verifyOfficer, async (req, res) => {

    try {

        const [teams] = await db.query(`
            SELECT
                st.id AS team_id,
                st.team_name,

                ts.id AS team_student_id,
                ts.student_name,
                ts.usn,
                ts.branch,
                ts.phone,
                ts.email,

                COUNT(tm.id) OVER (
                    PARTITION BY st.id
                ) AS member_count

            FROM student_teams st

            LEFT JOIN team_members tm
                ON tm.team_id = st.id

            LEFT JOIN team_students ts
                ON ts.id = tm.team_student_id

            ORDER BY st.id ASC, ts.student_name ASC
        `);

        res.json({
            status: "success",
            totalTeams: [...new Set(teams.map(team => team.team_id))].length,
            teams: teams
        });

    } catch (error) {

        console.error("Officer Teams Loading Error:", error);

        res.status(500).json({
            status: "error",
            message: error.message
        });

    }

});
// ==========================================
// GENERAL OFFICER NOTIFICATIONS
// ==========================================

// GET: Display published notifications
app.get("/api/notifications", async (req, res) => {
    try {
        const [notifications] = await db.query(`
            SELECT id, title, message, created_at
            FROM notifications
            ORDER BY created_at DESC
        `);

        res.json({
            status: "success",
            notifications
        });

    } catch (error) {
        console.error("Fetch notifications error:", error);

        res.status(500).json({
            status: "error",
            message: error.message
        });
    }
});

// POST: Publish a notification
app.post("/api/notifications", async (req, res) => {
    try {
        const { title, message } = req.body;

        if (!title || !message) {
            return res.status(400).json({
                status: "error",
                message: "Title and message are required."
            });
        }

        if (title.length > 150) {
            return res.status(400).json({
                status: "error",
                message: "Title cannot exceed 150 characters."
            });
        }

        const [result] = await db.query(
            `INSERT INTO notifications (title, message)
             VALUES (?, ?)`,
            [title.trim(), message.trim()]
        );

        res.json({
            status: "success",
            message: "Notification published successfully!",
            notificationId: result.insertId
        });

    } catch (error) {
        console.error("Publish notification error:", error);

        res.status(500).json({
            status: "error",
            message: error.message
        });
    }
});
// ==========================================
// START APSCE STU_PLACIFY SERVER
// ==========================================

const PORT = process.env.PORT || 3000;

app.listen(PORT, "0.0.0.0", () => {
    console.log(`APSCE STU_PLACIFY Server running on port ${PORT}`);
});