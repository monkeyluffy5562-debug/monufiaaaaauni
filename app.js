// ==========================================
// نسخة LocalStorage (بدون سيرفر) - Mohamed Kamal
// ==========================================

const STORAGE_KEYS = {
    AUTH: "sas_auth",
    USERS: "sas_db_users",
    COURSES: "sas_db_courses",
    SESSIONS: "sas_db_sessions",
    ATTENDANCE: "sas_db_attendance"
};

const GEMINI_API_KEY = ""; // لو معاك مفتاح ضيفه هنا

// === 1. تهيئة الداتا الافتراضية (Seeding) ===
function initDB() {
    // 1. إنشاء مستخدمين افتراضيين لو مش موجودين
    if (!localStorage.getItem(STORAGE_KEYS.USERS)) {
        const defaultUsers = [
            { id: 1, username: "admin", password: "123", role: "developer", allowedSections: "all" },
            { id: 2, username: "dr_ahmed", password: "123", role: "lecturer", allowedSections: "all" },
            { id: 3, username: "student1", password: "123", role: "student", allowedSections: "all" }
        ];
        localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(defaultUsers));
        console.log("تم إنشاء مستخدمين افتراضيين: admin / 123");
    }

    // 2. إنشاء مواد افتراضية
    if (!localStorage.getItem(STORAGE_KEYS.COURSES)) {
        const defaultCourses = Array.from({ length: 5 }, (_, i) => ({
            id: `course_${i + 1}`,
            name: `مادة تكنولوجيا ${i + 1}`,
            sections: Array.from({ length: 3 }, (_, j) => ({
                id: `c${i + 1}_s${j + 1}`,
                name: `سيكشن ${j + 1}`
            }))
        }));
        localStorage.setItem(STORAGE_KEYS.COURSES, JSON.stringify(defaultCourses));
    }

    // 3. التأكد من وجود مصفوفات فارغة للجلسات والحضور
    if (!localStorage.getItem(STORAGE_KEYS.SESSIONS)) localStorage.setItem(STORAGE_KEYS.SESSIONS, "[]");
    if (!localStorage.getItem(STORAGE_KEYS.ATTENDANCE)) localStorage.setItem(STORAGE_KEYS.ATTENDANCE, "[]");
}

// === 2. دوال التعامل مع الداتا (Mock API) ===
const DB = {
    get: (key) => JSON.parse(localStorage.getItem(key) || "[]"),
    set: (key, val) => localStorage.setItem(key, JSON.stringify(val)),
    
    // محاكاة تسجيل الدخول
    login: async (username, password) => {
        const users = DB.get(STORAGE_KEYS.USERS);
        const user = users.find(u => u.username === username && u.password === password);
        if (!user) throw new Error("بيانات الدخول غير صحيحة");
        return { token: "mock_token_" + Date.now(), username: user.username, role: user.role };
    },

    // محاكاة جلب المواد
    getCourses: async () => {
        return { courses: DB.get(STORAGE_KEYS.COURSES) };
    },

    // محاكاة حالة الجلسة
    getSessionStatus: async (courseId, sectionId) => {
        const sessions = DB.get(STORAGE_KEYS.SESSIONS);
        // هات آخر جلسة نشطة لهذا السيكشن
        const session = sessions.find(s => s.courseId === courseId && s.sectionId === sectionId && s.active);
        return { session: session || null };
    },

    // بدء جلسة
    startSession: async (payload) => {
        const sessions = DB.get(STORAGE_KEYS.SESSIONS);
        // قفل أي جلسة قديمة لنفس السيكشن
        sessions.forEach(s => {
            if(s.courseId === payload.courseId && s.sectionId === payload.sectionId) s.active = false;
        });

        const newSession = {
            sessionId: "SESS_" + Date.now(),
            courseId: payload.courseId,
            sectionId: payload.sectionId,
            lecturer: payload.lecturer,
            startAt: new Date().toISOString(),
            active: true,
            payload: "SESS_" + Date.now() // الكود اللي في QR
        };
        sessions.push(newSession);
        DB.set(STORAGE_KEYS.SESSIONS, sessions);
        return newSession;
    },

    // إنهاء جلسة
    endSession: async (courseId, sectionId) => {
        const sessions = DB.get(STORAGE_KEYS.SESSIONS);
        sessions.forEach(s => {
            if(s.courseId === courseId && s.sectionId === sectionId) s.active = false;
        });
        DB.set(STORAGE_KEYS.SESSIONS, sessions);
        return { success: true };
    },

    // تسجيل حضور
    addAttendance: async (data) => {
        const attendance = DB.get(STORAGE_KEYS.ATTENDANCE);
        // التأكد من عدم التكرار
        const exists = attendance.find(a => a.sessionId === data.sessionId && a.username === data.username);
        if (exists) return { attendance: DB.getSessionAttendance(data.sessionId) }; // مسجل بالفعل

        const newRecord = {
            id: Date.now(),
            sessionId: data.sessionId,
            username: data.username,
            present: true,
            time: new Date().toISOString(),
            device: data.device,
            source: data.source
        };
        attendance.push(newRecord);
        DB.set(STORAGE_KEYS.ATTENDANCE, attendance);
        return { attendance: DB.getSessionAttendance(data.sessionId) };
    },

    // جلب حضور جلسة معينة
    getSessionAttendance: (sessionId) => {
        const all = DB.get(STORAGE_KEYS.ATTENDANCE);
        return all.filter(a => a.sessionId === sessionId);
    },

    // جلب حضور بناء على المادة والسيكشن (للعرض)
    getAttendanceBySection: async (courseId, sectionId) => {
        // لازم نجيب الجلسة النشطة الأول
        const status = await DB.getSessionStatus(courseId, sectionId);
        if (!status.session) return { attendance: [] };
        return { attendance: DB.getSessionAttendance(status.session.sessionId) };
    },
    
    // إنشاء حساب جديد
    createAccount: async (userData) => {
        const users = DB.get(STORAGE_KEYS.USERS);
        if(users.find(u => u.username === userData.username)) throw new Error("اسم المستخدم موجود بالفعل");
        users.push({ ...userData, id: Date.now() });
        DB.set(STORAGE_KEYS.USERS, users);
        return { success: true };
    }
};

// ==========================================
// كود الواجهة (Frontend Logic)
// ==========================================

let auth = null;
let courses = [];
let currentCourse = null;
let currentSection = null;
let currentSession = null;
let attendees = [];
let qrScanner = null;
let refreshTimer = null;

const $ = (id) => document.getElementById(id);

const toast = (msg, type = "success") => {
    const box = document.createElement("div");
    box.className = `toast ${type}`;
    box.textContent = msg;
    $("toastContainer").appendChild(box);
    setTimeout(() => box.remove(), 3200);
};

const saveAuth = () => localStorage.setItem(STORAGE_KEYS.AUTH, JSON.stringify(auth));
const loadAuth = () => (auth = JSON.parse(localStorage.getItem(STORAGE_KEYS.AUTH) || "null"));

// UI Helper
const renderAuth = () => {
    $("currentUser").textContent = auth ? auth.username : "—";
    $("currentRole").textContent = auth ? auth.role : "-";
    
    // إظهار/إخفاء العناصر حسب الدور
    const isDev = auth?.role === "developer";
    const isStudent = auth?.role === "student";
    
    $("devPanel").classList.toggle("hidden", !isDev);
    $("devSide").classList.toggle("hidden", !isDev);
    $("devActive").classList.toggle("hidden", !isDev);
    
    $("lecturerSide").classList.toggle("hidden", isStudent || !auth);
    $("studentSide").classList.toggle("hidden", !isStudent && !!auth); // يظهر للطالب فقط
    
    $("sideBar").classList.toggle("hidden", !auth);
    $("exportBtn").classList.toggle("hidden", !auth || isStudent);
    $("lecturerHistoryCard").classList.toggle("hidden", !auth || isStudent);
    
    $("loginGate").classList.toggle("hidden", !!auth);
    $("userBar").classList.toggle("hidden", !auth);
    $("coursesPanel").classList.toggle("hidden", !auth);
    $("sectionPanel").classList.toggle("hidden", !auth || !currentCourse);
};

const renderCourses = () => {
    const grid = $("coursesGrid");
    grid.innerHTML = "";
    courses.forEach((c) => {
        const card = document.createElement("div");
        card.className = "course-card glass soft";
        card.innerHTML = `<div class="inline"><strong>${c.name}</strong><span class="pill">3 سيكشن</span></div>`;
        const sections = document.createElement("div");
        sections.className = "sections-row";
        c.sections.forEach((s) => {
            const btn = document.createElement("button");
            btn.className = "section-btn";
            btn.textContent = s.name;
            btn.onclick = () => selectSection(c, s);
            sections.appendChild(btn);
        });
        card.appendChild(sections);
        grid.appendChild(card);
    });
};

const updateSessionUI = () => {
    $("selectedCourseName").textContent = currentCourse ? currentCourse.name : "—";
    $("selectedSectionName").textContent = currentSection ? currentSection.name : "—";
    const active = currentSession?.active;
    
    $("sessionStatusPill").textContent = active ? "محاضرة جارية" : "لا توجد محاضرة";
    $("sessionActiveChip").textContent = active ? "نشطة" : "متوقفة";
    
    if (active) {
        $("sessionCodeDisplay").textContent = currentSession.sessionId;
        $("sessionHint").textContent = "المحاضرة تعمل، يمكن للطلاب مسح الكود.";
    } else {
        $("sessionCodeDisplay").textContent = "—";
        $("sessionHint").textContent = "ابدأ المحاضرة لإنشاء كود حضور.";
    }

    // Hero Section Update
    $("heroSessionName").textContent = active ? `${currentCourse?.name}` : "لا توجد جلسة";
    const isStaff = auth && auth.role !== "student";
    $("heroAttendanceCount").textContent = isStaff ? attendees.length : "—";
    $("showAttendeesBtn").classList.toggle("hidden", !isStaff);
};

const renderAttendance = () => {
    $("attendeeCountChip").textContent = `${attendees.length} طالب`;
    const container = $("attendanceList");
    container.innerHTML = "";
    attendees.forEach((a) => {
        const item = document.createElement("div");
        item.className = "list-item";
        item.innerHTML = `<div>
            <strong>${a.username}</strong>
            <p class="tiny-label">${new Date(a.time).toLocaleTimeString()}</p>
        </div>
        <span class="badge">تم</span>`;
        container.appendChild(item);
    });
};

const ensureQr = async (text) => {
    const holder = $("qrCanvas");
    holder.innerHTML = "";
    if (!text) {
        holder.textContent = "لا يوجد QR";
        return;
    }
    const canvas = document.createElement("canvas");
    holder.appendChild(canvas);
    await QRCode.toCanvas(canvas, text, { width: 200, margin: 1 });
};

// === الوظائف الأساسية ===

const login = async () => {
    try {
        const u = $("loginUser").value.trim();
        const p = $("loginPass").value.trim();
        if (!u || !p) return toast("أدخل البيانات", "error");
        
        const data = await DB.login(u, p);
        auth = data;
        saveAuth();
        renderAuth();
        await loadCourses();
        toast(`مرحباً ${auth.username}`);
    } catch (e) {
        toast(e.message, "error");
    }
};

const logout = () => {
    auth = null;
    saveAuth();
    currentCourse = null;
    currentSection = null;
    currentSession = null;
    location.reload(); // أسهل لتنظيف الحالة
};

const loadCourses = async () => {
    const data = await DB.getCourses();
    courses = data.courses;
    renderCourses();
};

const selectSection = async (course, section) => {
    currentCourse = course;
    currentSection = section;
    $("sectionPanel").classList.remove("hidden");
    $("sectionPanel").scrollIntoView({behavior: "smooth"});
    
    await refreshStatus();
};

const refreshStatus = async () => {
    if(!currentCourse || !currentSection) return;
    const data = await DB.getSessionStatus(currentCourse.id, currentSection.id);
    currentSession = data.session;
    updateSessionUI();
    
    if(currentSession && currentSession.active) {
        await ensureQr(currentSession.payload);
        const attData = await DB.getAttendanceBySection(currentCourse.id, currentSection.id);
        attendees = attData.attendance;
        renderAttendance();
    } else {
        ensureQr(null);
        attendees = [];
        renderAttendance();
    }
};

const startSession = async () => {
    if (auth.role === "student") return toast("غير مصرح", "error");
    try {
        const newSess = await DB.startSession({
            courseId: currentCourse.id,
            sectionId: currentSection.id,
            lecturer: auth.username
        });
        currentSession = newSess;
        toast("تم بدء المحاضرة");
        await refreshStatus();
    } catch (e) { toast("خطأ", "error"); }
};

const endSession = async () => {
    if (!currentSession) return;
    await DB.endSession(currentCourse.id, currentSection.id);
    toast("تم إنهاء المحاضرة");
    await refreshStatus();
};

const manualScan = () => {
    const code = $("manualScanInput").value;
    if(code) handleScan(code);
};

const handleScan = async (code) => {
    if (!auth) return toast("سجل دخول أولاً", "error");
    
    // في حالة الطالب: نتأكد إن الكود يطابق جلسة (نظرياً هنا بنتحقق من الجلسات المسجلة)
    // لكن بما ان ده ديمو محلي، لازم الجلسة تكون مفتوحة على نفس المتصفح
    const sessions = DB.get(STORAGE_KEYS.SESSIONS);
    const validSession = sessions.find(s => s.payload === code && s.active);
    
    if (!validSession) return toast("كود غير صحيح أو جلسة منتهية", "error");

    const res = await DB.addAttendance({
        sessionId: validSession.sessionId,
        username: auth.username,
        device: navigator.userAgent,
        source: "manual/qr"
    });
    
    attendees = res.attendance;
    toast("تم تسجيل الحضور بنجاح!");
    // لو الطالب هو اللي فاتح، مش هيشوف التحديث لحظي عند الدكتور إلا لو عمل ريفرش
    // بس عشان ده ديمو، هنحدث الواجهة
    if(currentCourse && currentCourse.id === validSession.courseId) {
        await refreshStatus(); 
    }
};

// وظيفة التصدير (Excel/CSV) من المتصفح مباشرة
const exportCsv = () => {
    if (attendees.length === 0) return toast("لا يوجد حضور لتصديره", "error");
    
    let csvContent = "data:text/csv;charset=utf-8,\uFEFF"; // BOM للعربي
    csvContent += "اسم الطالب,وقت الحضور,الجهاز\n";
    
    attendees.forEach(row => {
        csvContent += `${row.username},${new Date(row.time).toLocaleString()},${row.device}\n`;
    });
    
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `attendance_${currentCourse.name}_${new Date().toISOString().slice(0,10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
};

const createAccount = async () => {
    try {
        const u = $("newUser").value;
        const p = $("newPass").value;
        const r = $("newRole").value;
        if(!u || !p) return;
        
        await DB.createAccount({username: u, password: p, role: r, allowedSections: "all"});
        toast("تم إنشاء الح