import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { Locale } from "@eui/shared";

/**
 * Bilingual by design (proposal Section 4): every UI string exists in both
 * languages from day one, and switching to Arabic flips the whole document
 * to right-to-left. Adding a string means adding it to BOTH maps — the
 * Messages type makes forgetting one a compile error.
 */
const en = {
  appName: "EUI App",
  tagline: "A learning and career platform built by EUI, for EUI",
  login: "Log in",
  register: "Create account",
  email: "University email",
  password: "Password",
  fullName: "Full name",
  needAccount: "New here? Create an account",
  haveAccount: "Already have an account? Log in",
  logout: "Log out",
  dashboard: "Dashboard",
  myCourses: "My courses",
  upcoming: "Upcoming",
  noCourses: "You are not enrolled in any course yet.",
  joinCourse: "Join a course",
  courseCode: "Course code",
  join: "Join",
  createCourse: "Create course",
  titleEnglish: "Title (English)",
  titleArabic: "Title (Arabic)",
  term: "Term",
  create: "Create",
  announcements: "Announcements",
  assignments: "Assignments",
  materials: "Materials",
  postAnnouncement: "Post announcement",
  title: "Title",
  body: "Body",
  post: "Post",
  due: "Due",
  points: "points",
  submitted: "Submitted",
  notSubmitted: "Not submitted",
  grade: "Grade",
  yourAnswer: "Your answer",
  submit: "Submit",
  resubmit: "Resubmit",
  addMaterial: "Add material",
  link: "Link",
  open: "Open",
  newAssignment: "New assignment",
  description: "Description",
  dueDate: "Due date",
  outcomes: "Learning outcomes",
  loading: "Loading…",
  noAnnouncements: "No announcements yet.",
  noAssignments: "No assignments yet.",
  noMaterials: "No materials yet.",
  nothingUpcoming: "Nothing scheduled.",
  deadline: "Deadline",
  lecture: "Lecture",
  lab: "Lab",
  exam: "Exam",
  other: "Event",
  feedback: "Feedback",
  late: "Late",
  errorGeneric: "Something went wrong. Try again.",
};

const ar: Messages = {
  appName: "تطبيق EUI",
  tagline: "منصة تعلم ومسار مهني من EUI، لأجل EUI",
  login: "تسجيل الدخول",
  register: "إنشاء حساب",
  email: "البريد الجامعي",
  password: "كلمة المرور",
  fullName: "الاسم الكامل",
  needAccount: "جديد هنا؟ أنشئ حسابًا",
  haveAccount: "لديك حساب بالفعل؟ سجّل الدخول",
  logout: "تسجيل الخروج",
  dashboard: "الرئيسية",
  myCourses: "مقرراتي",
  upcoming: "القادم",
  noCourses: "أنت غير مسجل في أي مقرر بعد.",
  joinCourse: "الانضمام إلى مقرر",
  courseCode: "كود المقرر",
  join: "انضمام",
  createCourse: "إنشاء مقرر",
  titleEnglish: "العنوان (بالإنجليزية)",
  titleArabic: "العنوان (بالعربية)",
  term: "الفصل الدراسي",
  create: "إنشاء",
  announcements: "الإعلانات",
  assignments: "التكليفات",
  materials: "المواد",
  postAnnouncement: "نشر إعلان",
  title: "العنوان",
  body: "النص",
  post: "نشر",
  due: "التسليم",
  points: "درجة",
  submitted: "تم التسليم",
  notSubmitted: "لم يتم التسليم",
  grade: "الدرجة",
  yourAnswer: "إجابتك",
  submit: "تسليم",
  resubmit: "إعادة التسليم",
  addMaterial: "إضافة مادة",
  link: "رابط",
  open: "فتح",
  newAssignment: "تكليف جديد",
  description: "الوصف",
  dueDate: "موعد التسليم",
  outcomes: "مخرجات التعلم",
  loading: "جارٍ التحميل…",
  noAnnouncements: "لا توجد إعلانات بعد.",
  noAssignments: "لا توجد تكليفات بعد.",
  noMaterials: "لا توجد مواد بعد.",
  nothingUpcoming: "لا توجد مواعيد قادمة.",
  deadline: "موعد تسليم",
  lecture: "محاضرة",
  lab: "معمل",
  exam: "امتحان",
  other: "حدث",
  feedback: "الملاحظات",
  late: "متأخر",
  errorGeneric: "حدث خطأ ما. حاول مرة أخرى.",
};

export type Messages = typeof en;
export type MessageKey = keyof Messages;

const messages: Record<Locale, Messages> = { en, ar };

interface I18nContextValue {
  locale: Locale;
  t: (key: MessageKey) => string;
  setLocale: (locale: Locale) => void;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocale] = useState<Locale>(
    () => (localStorage.getItem("eui.locale") as Locale) ?? "en",
  );

  useEffect(() => {
    localStorage.setItem("eui.locale", locale);
    document.documentElement.lang = locale;
    document.documentElement.dir = locale === "ar" ? "rtl" : "ltr";
  }, [locale]);

  const t = useCallback((key: MessageKey) => messages[locale][key], [locale]);
  const value = useMemo(() => ({ locale, t, setLocale }), [locale, t]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be used inside I18nProvider");
  return ctx;
}
