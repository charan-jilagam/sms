import { lazy, useEffect } from 'react';
import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './lib/auth.jsx';
import { ChildProvider } from './lib/child.jsx';
import Layout from './components/Layout.jsx';
import { Loading } from './components/ui.jsx';
import Login from './pages/Login.jsx';
import { Suspense } from 'react';
import ResetPassword from './pages/ResetPassword.jsx';
import SiteApp from './site/SiteApp.jsx';
import { SITE_PATHS } from './site/content.js';
import Apply, { Track } from './pages/Apply.jsx';
import { FeaturesProvider, useFeatures } from './lib/features.jsx';

const P = (f) => lazy(f);
const Dashboard = P(() => import('./pages/Dashboard.jsx'));
const Students = P(() => import('./pages/Students.jsx'));
const StudentDetail = P(() => import('./pages/StudentDetail.jsx'));
const Academics = P(() => import('./pages/Academics.jsx'));
const Timetable = P(() => import('./pages/Timetable.jsx'));
const Attendance = P(() => import('./pages/Attendance.jsx'));
const Exams = P(() => import('./pages/Exams.jsx'));
const Papers = P(() => import('./pages/Papers.jsx'));
const Diary = P(() => import('./pages/Diary.jsx'));
const Fees = P(() => import('./pages/Fees.jsx'));
const Finance = P(() => import('./pages/Finance.jsx'));
const Reports = P(() => import('./pages/Reports.jsx'));
const Leaves = P(() => import('./pages/Leaves.jsx'));
const Requests = P(() => import('./pages/Requests.jsx'));
const Tickets = P(() => import('./pages/Tickets.jsx'));
const Notices = P(() => import('./pages/Notices.jsx'));
const Community = P(() => import('./pages/Community.jsx'));
const Transport = P(() => import('./pages/Transport.jsx'));
const Bus = P(() => import('./pages/Bus.jsx'));
const Drive = P(() => import('./pages/Drive.jsx'));
const HR = P(() => import('./pages/HR.jsx'));
const MyWork = P(() => import('./pages/MyWork.jsx'));
const Approvals = P(() => import('./pages/Approvals.jsx'));
const System = P(() => import('./pages/System.jsx'));
const Notifications = P(() => import('./pages/Notifications.jsx'));
const Profile = P(() => import('./pages/Profile.jsx'));
const Admissions = P(() => import('./pages/Admissions.jsx'));
const Schools = P(() => import('./pages/Schools.jsx'));
const Branches = P(() => import('./pages/Branches.jsx'));
const FeeDesk = P(() => import('./pages/FeeDesk.jsx'));
const Lessons = P(() => import('./pages/Lessons.jsx'));
const QuestionPapers = P(() => import('./pages/QuestionPapers.jsx'));
const Care = P(() => import('./pages/Care.jsx'));
const Uniforms = P(() => import('./pages/Uniforms.jsx'));
const Activities = P(() => import('./pages/Activities.jsx'));
const StaffAttendance = P(() => import('./pages/StaffAttendance.jsx'));
const FacultyLive = P(() => import('./pages/FacultyLive.jsx'));
const MyAttendance = P(() => import('./pages/MyAttendance.jsx'));
const HRLetters = P(() => import('./pages/HRLetters.jsx'));
const Kiosk = P(() => import('./pages/Kiosk.jsx'));
const Platform = P(() => import('./pages/Platform.jsx'));
const Help = P(() => import('./pages/Help.jsx'));

const ALL = ['admin', 'teacher', 'finance', 'parent', 'student', 'driver'];
const STAFF = ['admin', 'teacher'];
const FAMILY = ['parent', 'student'];

function Guard({ roles = ALL, children }) {
  const { user } = useAuth();
  const { pathOn } = useFeatures();
  const loc = useLocation();
  if (!roles.includes(user.role)) return <Navigate to="/" replace />;
  if (user.role !== 'superadmin' && !pathOn(loc.pathname)) return <FeatureOff />;
  return children;
}
/** A screen the group owner has not included in this school's plan. */
function FeatureOff() {
  return <div className="card" style={{ maxWidth: 560, margin: '40px auto', textAlign: 'center', padding: 32 }}><h2>This screen is not part of your plan</h2><p className="muted">VIDYORA has not switched this feature on for your school. Please contact VIDYORA if you would like it added.</p><Link className="btn btn-primary" to="/">Back to dashboard</Link></div>;
}
const R = (path, el, roles) => <Route path={path} element={<Guard roles={roles}>{el}</Guard>} />;

// Pages that work without signing in.
const PUBLIC_PATHS = ['/forgot-password', '/reset-password'];
const STAFF_ROLES = ['admin', 'teacher', 'finance', 'driver'];

/**
 * Home page. The first time a browser tab opens the app, it resumes the page the user was last on
 * (per account), so reopening the ERP starts where they left off. It only happens once per tab session,
 * so clicking "Dashboard" later always goes to the dashboard.
 */
function HomeOrResume() {
  const { user } = useAuth();
  const key = `erp_last_path:${user.id}`;
  let resumeTo = null;
  try {
    if (sessionStorage.getItem('erp_resumed') !== '1') {
      const last = localStorage.getItem(key);
      if (last && last !== '/') resumeTo = last;
    }
  } catch { /* storage unavailable: just show the dashboard */ }
  useEffect(() => { try { sessionStorage.setItem('erp_resumed', '1'); } catch { /* ignore */ } }, []);
  if (resumeTo) return <Navigate to={resumeTo} replace />;
  return <Dashboard />;
}

export default function App() {
  const { user, booting } = useAuth();
  const loc = useLocation();
  // The gate tablet is not signed in as a person: it carries a device key instead.
  if (loc.pathname === '/kiosk') return <Suspense fallback={<Loading />}><Kiosk /></Suspense>;
  if (booting) return <div style={{ display: 'grid', placeItems: 'center', height: '100vh' }}><Loading rows={2} /></div>;
  if (!user) {
    // Pages anyone can open: the landing page, the admission form and its tracker, then the sign-in page for everything else.
    if (PUBLIC_PATHS.includes(loc.pathname)) return <ResetPassword />;
    if (SITE_PATHS.includes(loc.pathname.replace(/\/+$/, '') || '/')) return <SiteApp />;
    if (loc.pathname === '/apply') return <Apply />;
    if (loc.pathname === '/apply/track') return <Track />;
    return <Login />;
  }
  if (user.role === 'superadmin') return (
    <Routes><Route element={<Layout />}><Route index element={<Schools />} /><Route path="features" element={<Platform tab="features" />} /><Route path="costs" element={<Platform tab="costs" />} /><Route path="announcements" element={<Platform tab="announcements" />} /><Route path="enquiries" element={<Platform tab="enquiries" />} /><Route path="help" element={<Help />} /><Route path="*" element={<Navigate to="/" replace />} /></Route></Routes>
  );
  if (user.must_change_password) return (
    <ChildProvider><Routes><Route element={<Layout />}><Route path="*" element={<Profile forced />} /></Route></Routes></ChildProvider>
  );
  // Suspense lives inside <Layout> (around its <Outlet/>), so the sidebar and header stay on screen while a page chunk loads.
  return (
    <ChildProvider><FeaturesProvider>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<HomeOrResume />} />
            {R('students', <Students />, ['admin', 'teacher', 'finance', 'parent', 'student'])}
            {R('students/:id', <StudentDetail />, ['admin', 'teacher', 'finance', 'parent', 'student'])}
            {R('academics', <Academics />, ['admin'])}
            {R('timetable', <Timetable />, ['admin', 'teacher', 'parent', 'student'])}
            {R('attendance', <Attendance />, ['admin', 'teacher', 'parent', 'student'])}
            {R('exams', <Exams />, ['admin', 'teacher', 'parent', 'student'])}
            {R('papers', <Papers />, ['admin', 'teacher', 'parent', 'student'])}
            {R('diary', <Diary />, ['admin', 'teacher', 'parent', 'student'])}
            {R('fees', <Fees />, ['admin', 'finance', 'parent', 'student'])}
            {R('finance', <Finance />, ['admin', 'finance'])}
            {R('reports', <Reports />, ['admin', 'finance'])}
            {R('leaves', <Leaves />, ['admin', 'teacher', 'parent', 'student'])}
            {R('requests', <Requests />, ['admin', 'teacher', 'parent'])}
            {R('tickets', <Tickets />, ['admin', 'teacher', 'parent', 'student'])}
            {R('tickets/:id', <Tickets />, ['admin', 'teacher', 'parent', 'student'])}
            {R('notices', <Notices />)}
            {R('community', <Community />, ['admin', 'teacher', 'parent', 'student'])}
            {R('transport', <Transport />, ['admin'])}
            {R('bus', <Bus />, FAMILY)}
            {R('drive', <Drive />, ['driver'])}
            {R('hr', <HR />, ['admin', 'finance'])}
            {R('admissions', <Admissions />, ['admin'])}
            {R('my-work', <MyWork />, ['teacher', 'finance', 'driver'])}
            {R('approvals', <Approvals />, ['admin'])}
            {R('branches', <Branches />, ['admin'])}
            {R('fee-desk', <FeeDesk />, ['admin', 'finance', 'teacher'])}
            {R('lessons', <Lessons />, ['admin', 'teacher'])}
            {R('question-papers', <QuestionPapers />, ['admin', 'teacher'])}
            {R('care', <Care />, ['admin', 'teacher', 'parent', 'student'])}
            {R('uniforms', <Uniforms />, ['admin', 'teacher', 'finance', 'parent', 'student'])}
            {R('activities', <Activities />, ['admin', 'teacher', 'finance', 'parent', 'student'])}
            {R('staff-attendance', <StaffAttendance />, ['admin', 'finance'])}
            {R('faculty-live', <FacultyLive />, ['admin'])}
            {R('my-attendance', <MyAttendance />, STAFF_ROLES)}
            {R('hr-letters', <HRLetters />, ['admin'])}
            {R('id-templates', <System tab="templates" />, ['admin'])}
            {R('jobs', <System tab="jobs" />, ['admin'])}
            {R('audit', <System tab="audit" />, ['admin'])}
            {R('settings', <System tab="settings" />, ['admin'])}
            {R('backups', <System tab="backups" />, ['admin'])}
            {R('outbox', <System tab="outbox" />, ['admin'])}
            {R('platform-charges', <System tab="charges" />, ['admin'])}
            {R('help', <Help />)}
            {R('notifications', <Notifications />)}
            {R('profile', <Profile />)}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
    </FeaturesProvider></ChildProvider>
  );
}
