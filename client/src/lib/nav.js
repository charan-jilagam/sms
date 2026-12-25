import { LayoutDashboard, Users, GraduationCap, CalendarCheck, ClipboardList, FileText, Wallet, Landmark, BarChart3, CalendarOff, MessageSquareWarning,
  LifeBuoy, Megaphone, BookOpen, MessagesSquare, Bus, UserCog, ShieldCheck, Settings, Clock, Bell, IdCard, FolderOpen, Receipt, Calendar, UserCheck, Activity, Timer, Briefcase,
  HeartPulse, Shirt, Trophy, NotebookPen, FileQuestion, Fingerprint, MapPinned, FileSignature, Building2, School, HandCoins, DatabaseBackup, Mail, CircleDollarSign, ToggleRight, Megaphone as Horn, CircleHelp, Inbox }
  from 'lucide-react';

// Each role gets its own grouped menu. Pages guard themselves on the server too: this only shapes the UI.
const common = [
  { to: '/notices', label: 'Notices & Events', icon: Megaphone },
  { to: '/community', label: 'Community', icon: MessagesSquare },
];
export const NAV = {
  admin: [
    { group: 'Overview', items: [{ to: '/', label: 'Dashboard', icon: LayoutDashboard }, { to: '/approvals', label: 'Accounts & Approvals', icon: UserCheck }] },
    { group: 'Students', items: [{ to: '/students', label: 'Students', icon: GraduationCap }, { to: '/admissions', label: 'Admissions', icon: Calendar }, { to: '/academics', label: 'Classes & Subjects', icon: BookOpen }, { to: '/timetable', label: 'Timetable', icon: Clock },
      { to: '/attendance', label: 'Attendance', icon: CalendarCheck }, { to: '/exams', label: 'Exams & Marks', icon: ClipboardList }, { to: '/papers', label: 'Question Papers', icon: FolderOpen }, { to: '/diary', label: 'Class Diary', icon: BookOpen },
      { to: '/lessons', label: 'Lesson Plans', icon: NotebookPen }, { to: '/question-papers', label: 'Question Bank & Papers', icon: FileQuestion }] },
    { group: 'Student Care', items: [{ to: '/care', label: 'Health & Growth', icon: HeartPulse }, { to: '/uniforms', label: 'Uniforms', icon: Shirt }, { to: '/activities', label: 'Activities & Clubs', icon: Trophy }] },
    { group: 'Requests', items: [{ to: '/leaves', label: 'Leave Requests', icon: CalendarOff }, { to: '/requests', label: 'Change Requests', icon: MessageSquareWarning }, { to: '/tickets', label: 'Support Tickets', icon: LifeBuoy }] },
    { group: 'Finance', items: [{ to: '/fees', label: 'Fees & Invoices', icon: Receipt }, { to: '/fee-desk', label: 'Dues, Plans & Reminders', icon: HandCoins }, { to: '/finance', label: 'Cash, Expenses, Budget', icon: Landmark }, { to: '/reports', label: 'Reports', icon: BarChart3 }] },
    { group: 'People', items: [{ to: '/hr', label: 'HRMS & Payroll', icon: Briefcase }, { to: '/staff-attendance', label: 'Staff Attendance', icon: Fingerprint }, { to: '/my-attendance', label: 'My Attendance (face)', icon: Fingerprint }, { to: '/faculty-live', label: 'Faculty Live View', icon: MapPinned }, { to: '/hr-letters', label: 'Offer & Relieving Letters', icon: FileSignature }, { to: '/transport', label: 'Transport', icon: Bus }] },
    { group: 'Communicate', items: [...common] },
    { group: 'System', items: [{ to: '/branches', label: 'Branches', icon: Building2 }, { to: '/id-templates', label: 'ID Card Templates', icon: IdCard }, { to: '/jobs', label: 'Scheduled Jobs', icon: Timer }, { to: '/backups', label: 'Backups', icon: DatabaseBackup }, { to: '/outbox', label: 'SMS & E-mail Outbox', icon: Mail }, { to: '/platform-charges', label: 'Platform Charges', icon: CircleDollarSign }, { to: '/audit', label: 'Audit Trail', icon: ShieldCheck }, { to: '/settings', label: 'Settings', icon: Settings }, { to: '/help', label: 'Help', icon: CircleHelp }] },
  ],
  teacher: [
    { group: 'Overview', items: [{ to: '/', label: 'Dashboard', icon: LayoutDashboard }, { to: '/timetable', label: 'My Timetable', icon: Clock }] },
    { group: 'My Classes', items: [{ to: '/students', label: 'Students', icon: GraduationCap }, { to: '/attendance', label: 'Attendance', icon: CalendarCheck }, { to: '/exams', label: 'Exams & Marks', icon: ClipboardList },
      { to: '/papers', label: 'Question Papers', icon: FolderOpen }, { to: '/diary', label: 'Class Diary', icon: BookOpen },
      { to: '/lessons', label: 'Lesson Plans', icon: NotebookPen }, { to: '/question-papers', label: 'Question Bank & Papers', icon: FileQuestion }, { to: '/care', label: 'Health & Growth', icon: HeartPulse }, { to: '/activities', label: 'Activities & Clubs', icon: Trophy }] },
    { group: 'Class Teacher Desk', items: [{ to: '/fee-desk', label: 'Fee Dues & Reminders', icon: HandCoins }, { to: '/uniforms', label: 'Uniforms', icon: Shirt }, { to: '/leaves', label: 'Leave Requests', icon: CalendarOff }, { to: '/requests', label: 'Change Requests', icon: MessageSquareWarning }, { to: '/tickets', label: 'Parent Support', icon: LifeBuoy }] },
    { group: 'Communicate', items: [...common] },
    { group: 'Me', items: [{ to: '/my-attendance', label: 'My Attendance', icon: Fingerprint }, { to: '/my-work', label: 'My Leave & Payslips', icon: Briefcase }, { to: '/help', label: 'Help', icon: CircleHelp }] },
  ],
  finance: [
    { group: 'Overview', items: [{ to: '/', label: 'Dashboard', icon: LayoutDashboard }] },
    { group: 'Fees', items: [{ to: '/fees', label: 'Fees & Collection', icon: Receipt }, { to: '/fee-desk', label: 'Dues, Plans & Reminders', icon: HandCoins }, { to: '/uniforms', label: 'Uniforms', icon: Shirt }, { to: '/activities', label: 'Activities & Clubs', icon: Trophy }, { to: '/finance', label: 'Cash, Expenses, Budget', icon: Landmark }, { to: '/reports', label: 'Reports', icon: BarChart3 }] },
    { group: 'People', items: [{ to: '/hr', label: 'Payroll & Staff', icon: Briefcase }, { to: '/staff-attendance', label: 'Staff Attendance', icon: Fingerprint }] },
    { group: 'Communicate', items: [{ to: '/notices', label: 'Notices & Events', icon: Megaphone }] },
    { group: 'Me', items: [{ to: '/my-attendance', label: 'My Attendance', icon: Fingerprint }, { to: '/my-work', label: 'My Leave & Payslips', icon: Briefcase }, { to: '/help', label: 'Help', icon: CircleHelp }] },
  ],
  parent: [
    { group: 'My Child', items: [{ to: '/', label: 'Dashboard', icon: LayoutDashboard }, { to: '/students', label: 'Profile & ID Card', icon: IdCard }, { to: '/attendance', label: 'Attendance', icon: CalendarCheck },
      { to: '/exams', label: 'Marks & Results', icon: ClipboardList }, { to: '/timetable', label: 'Timetable', icon: Clock }, { to: '/diary', label: 'Class Diary', icon: BookOpen }, { to: '/papers', label: 'Question Papers', icon: FolderOpen }] },
    { group: 'Fees & Care', items: [{ to: '/fees', label: 'Fees & Payments', icon: Wallet }, { to: '/care', label: 'Health & Growth', icon: HeartPulse }, { to: '/uniforms', label: 'Uniforms', icon: Shirt }, { to: '/activities', label: 'Activities & Clubs', icon: Trophy }] },
    { group: 'Requests', items: [{ to: '/leaves', label: 'Leave', icon: CalendarOff }, { to: '/requests', label: 'Change Details', icon: MessageSquareWarning }, { to: '/tickets', label: 'Talk to Class Teacher', icon: LifeBuoy }] },
    { group: 'School', items: [{ to: '/bus', label: 'Bus Tracking', icon: Bus }, ...common, { to: '/help', label: 'Help', icon: CircleHelp }] },
  ],
  student: [
    { group: 'Me', items: [{ to: '/', label: 'Dashboard', icon: LayoutDashboard }, { to: '/students', label: 'Profile & ID Card', icon: IdCard }, { to: '/attendance', label: 'Attendance', icon: CalendarCheck },
      { to: '/exams', label: 'Marks & Results', icon: ClipboardList }, { to: '/timetable', label: 'Timetable', icon: Clock }, { to: '/diary', label: 'Class Diary', icon: BookOpen }, { to: '/papers', label: 'Question Papers', icon: FolderOpen }] },
    { group: 'More', items: [{ to: '/fees', label: 'Fees (view)', icon: Wallet }, { to: '/care', label: 'Health & Growth', icon: HeartPulse }, { to: '/activities', label: 'Activities & Clubs', icon: Trophy }, { to: '/leaves', label: 'Leave', icon: CalendarOff }, { to: '/tickets', label: 'Support', icon: LifeBuoy }, { to: '/bus', label: 'Bus Tracking', icon: Bus }, ...common, { to: '/help', label: 'Help', icon: CircleHelp }] },
  ],
  superadmin: [
    { group: 'Group', items: [{ to: '/', label: 'All Schools', icon: School }, { to: '/features', label: 'Screens per School', icon: ToggleRight }, { to: '/costs', label: 'Costs & Expenses', icon: CircleDollarSign }, { to: '/announcements', label: 'Flyers & Notices', icon: Horn }, { to: '/enquiries', label: 'Website Enquiries', icon: Inbox }, { to: '/help', label: 'Help', icon: CircleHelp }] },
  ],
  driver: [
    { group: 'Driver', items: [{ to: '/', label: 'Dashboard', icon: LayoutDashboard }, { to: '/drive', label: 'Trip Console', icon: Bus }, { to: '/my-attendance', label: 'My Attendance', icon: Fingerprint }, { to: '/my-work', label: 'My Leave & Payslips', icon: Briefcase }] },
    { group: 'School', items: [{ to: '/notices', label: 'Notices', icon: Megaphone }, { to: '/help', label: 'Help', icon: CircleHelp }] },
  ],
};

// Links stored by older server versions (and notifications already in the database) that point at pages this app
// doesn't have. They are mapped to the page that now shows the same thing, so clicking them lands somewhere real.
const LEGACY_LINKS = [
  [/^\/results/, () => '/exams'],
  [/^\/admin\/approvals/, () => '/approvals'],
  [/^\/finance\//, () => '/finance'],
  [/^\/hr\/payroll/, () => '/hr'],
  [/^\/my\/payslips/, () => '/my-work'],
  [/^\/hr\/leaves/, (role) => (role === 'admin' ? '/hr' : '/my-work')],
];
/** Turns a notification link into a route this user can open. Unknown links are returned unchanged. */
export function resolveLink(link, role) {
  if (!link) return null;
  for (const [re, to] of LEGACY_LINKS) if (re.test(link)) return to(role);
  return link;
}
