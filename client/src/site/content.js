// Everything the public website says lives here, so the pages, the pre-rendered HTML, the sitemap and the structured data never disagree.
export const SITE = {
  name: 'VIDYORA',
  legalName: 'VIDYORA',
  tagline: 'The School Management System',
  logo: '/vidyora-logo.png',
  ogImage: '/og-image.png',
  locale: 'en_IN',
};

/** One entry per indexable page. `path` is the URL, `file` the pre-rendered HTML file. */
export const PAGES = [
  {
    path: '/', file: 'home.html', name: 'Home', priority: 1.0, changefreq: 'weekly',
    title: 'VIDYORA | School Management System (ERP) for Schools & School Groups',
    description: 'VIDYORA is a modern school ERP: online admissions, attendance, fees, exams, lesson plans, HR and payroll, transport and parent communication in one secure platform. Book a demo.',
  },
  {
    path: '/features', file: 'features.html', name: 'Features', priority: 0.9, changefreq: 'monthly',
    title: 'School ERP Features: Admissions, Fees, Attendance, Exams, HR | VIDYORA',
    description: 'Explore every VIDYORA module: online admissions, student records, attendance, exams and report cards, fee management, lesson planning, HR and payroll, transport tracking and more.',
  },
  {
    path: '/contact', file: 'contact.html', name: 'Contact', priority: 0.8, changefreq: 'yearly',
    title: 'Book a Demo or Contact the VIDYORA Team',
    description: 'Talk to the VIDYORA team: book a live demo of the school management system, ask about pricing for your school or group, or get support. We reply within one working day.',
  },
  {
    path: '/privacy', file: 'privacy.html', name: 'Privacy', priority: 0.3, changefreq: 'yearly',
    title: 'Privacy Policy | VIDYORA',
    description: 'How VIDYORA handles personal information: what the website collects, how school data is stored and protected, and how to contact us about your data.',
  },
];
export const pageFor = (path) => PAGES.find((p) => p.path === path) || PAGES[0];
export const SITE_PATHS = PAGES.map((p) => p.path);

export const ROLES = [
  { key: 'admin', title: 'Administrators', blurb: 'Run the whole school from one dashboard.', points: ['Admissions pipeline, student records and ID cards', 'Attendance, exams, timetable and lesson-plan coverage', 'Fees, cash book, budgets and reports', 'Staff attendance, HR and payroll, audit trail and backups'] },
  { key: 'teacher', title: 'Teachers', blurb: 'Less paperwork, more teaching.', points: ['Mark attendance and enter marks in a few taps', 'Plan every period on a weekly grid, print or copy it forward', 'Class diary and homework that families see at once', 'Build question papers from a reusable question bank'] },
  { key: 'finance', title: 'Accounts staff', blurb: 'Every rupee accounted for.', points: ['Invoices, monthly or term-wise plans and concessions', 'Counter collection with printed receipts', 'Dues list with one-tap reminders to parents', 'Cash book, bank deposits, expenses and payroll'] },
  { key: 'parent', title: 'Parents', blurb: 'Always know how your child is doing.', points: ['Attendance, marks and report cards on your phone', 'Fee dues, receipts and reminders', 'Leave requests and messages to the class teacher', 'Live school-bus tracking and school notices'] },
  { key: 'student', title: 'Students', blurb: 'Everything for the school day in one place.', points: ['Timetable, class diary and homework', 'Results and attendance record', 'Question papers released by teachers', 'Activities, clubs and school notices'] },
  { key: 'driver', title: 'Drivers', blurb: 'A simple console for every trip.', points: ['Start and end the morning or evening trip', 'Route, stops and the list of riders', 'Live location shared with parents', 'Own attendance, leave and payslips'] },
];

export const FEATURES = [
  { icon: 'UserPlus', title: 'Online admissions', text: 'Parents apply from a phone, upload documents and track the result with a reference number. The office runs a clear pipeline from application and interview to seat offered and admitted.' },
  { icon: 'GraduationCap', title: 'Student records & ID cards', text: 'Complete student profiles with photo, guardians, class and transport. Create parent and student logins in one step and print ID cards in batches.' },
  { icon: 'CalendarCheck', title: 'Attendance & alerts', text: 'The class teacher marks the daily register in seconds. Approved leave is filled in automatically and families see the record straight away.' },
  { icon: 'ClipboardList', title: 'Exams & report cards', text: 'Create exams, enter marks subject by subject, publish results to families and print question papers and report cards.' },
  { icon: 'NotebookPen', title: 'Lesson planning', text: 'A weekly grid built from the class timetable. Teachers plan each period, copy a week forward and print. Administrators see which teachers are behind.' },
  { icon: 'Wallet', title: 'Fees, dues & receipts', text: 'Fee structures with monthly or term-wise instalments, concessions, late fees, counter collection, printed receipts and reminders to parents and class teachers.' },
  { icon: 'Briefcase', title: 'HR & payroll', text: 'Employee records, leave types and balances, loss-of-pay, payroll runs linked to attendance, payslips, offer and relieving letters.' },
  { icon: 'Fingerprint', title: 'Face-recognition staff attendance', text: 'Teachers mark themselves in with a face scan at the gate. Late arrivals and missed check-outs are flagged for the administrator.' },
  { icon: 'Bus', title: 'Transport & live tracking', text: 'Vehicles, drivers, routes and stops on OpenStreetMap. Drivers run trips from a simple console and parents follow the bus live.' },
  { icon: 'HeartPulse', title: 'Student care', text: 'Health and growth records, medical camps, uniform stock and distribution, and activity clubs with their own fees.' },
  { icon: 'Megaphone', title: 'Notices & community', text: 'Announcements, events, holidays and posters for the right audience, plus a friendly community space for parents and teachers.' },
  { icon: 'Building2', title: 'Many branches, many schools', text: 'Run a single school, several branches, or a whole group. Every school keeps its own private database, logo and users.' },
];

export const STEPS = [
  { title: 'Set up your school', text: 'Add classes, subjects, periods and fee plans. Import or admit students and create staff accounts.' },
  { title: 'Everyone gets a login', text: 'Teachers, parents, students, drivers and accounts staff each see only the screens that belong to their role.' },
  { title: 'Run the school day', text: 'Attendance, lesson plans, fees, buses and notices flow through one system, with alerts to the right people.' },
  { title: 'Review and improve', text: 'Dashboards, coverage reports and the audit trail show what is happening across every class and branch.' },
];

export const FAQ = [
  { q: 'What is VIDYORA?', a: 'VIDYORA is a school management system (school ERP). It covers admissions, student records, attendance, exams, fees, lesson planning, HR and payroll, transport and communication with parents, in one web application.' },
  { q: 'Who is VIDYORA for?', a: 'Single schools, schools with several branches, and groups of schools. Each school keeps its own private data, logo and users, while the group owner can see and manage all of them.' },
  { q: 'Do parents and teachers need to install an app?', a: 'No. VIDYORA runs in the browser on phones, tablets and computers, so there is nothing to install. Parents sign in with their registered mobile number.' },
  { q: 'Is our school data kept separate from other schools?', a: 'Yes. Every school has its own database. Access is role-based, every important action is written to an audit trail, and nightly backups are supported.' },
  { q: 'How does lesson planning work?', a: 'Teachers see a weekly grid built from the class timetable. They plan each period with objectives, activities, resources and homework, mark it done afterwards, copy a week forward and print it. Administrators get a coverage report showing which teachers are behind.' },
  { q: 'Can we take fee payments at the school counter?', a: 'Yes. Accounts staff record cash, UPI, card, cheque or net-banking payments, print numbered receipts, track dues and send reminders to parents.' },
  { q: 'How does staff attendance work?', a: 'Staff mark attendance with a face scan on a gate tablet. VIDYORA records check-in and check-out, flags late arrivals and feeds the data into payroll. This uses an optional face-recognition service.' },
  { q: 'How do we get started?', a: 'Book a demo using the contact form. We will show you the system with sample data, discuss your school or group, and help you set up.' },
];

export const PRIVACY = [
  ['Who we are', 'VIDYORA provides school management software. This policy explains how we handle personal information collected through this website. Your school has its own notice for the data it keeps about students, parents and staff.'],
  ['What this website collects', 'When you use the contact form we collect the details you type: your name, e-mail address, optional phone number, school or organisation, role, approximate number of students, and your message. We also keep your IP address and browser type for a short time to prevent abuse and spam.'],
  ['How we use it', 'We use these details only to reply to your enquiry, arrange a demo and provide support. We do not sell your information and we do not use it for advertising.'],
  ['School data inside VIDYORA', 'Student, parent and staff records are entered by schools. Each school is the owner of its data and VIDYORA processes it on the school\'s behalf, in a database kept separate from every other school. Schools decide who in their team can see what.'],
  ['Cookies and storage', 'The public website does not use advertising or tracking cookies. After you sign in, the application keeps a sign-in token and your display preferences (such as light or dark theme) in your browser\'s local storage.'],
  ['How long we keep it', 'Enquiries are kept while we are in conversation with you and for a reasonable period afterwards. Ask us and we will delete them.'],
  ['Your choices', 'You can ask to see, correct or delete the personal information we hold about you from the contact form. Parents and staff should contact their school for questions about school records.'],
  ['Changes', 'If we change this policy we will update this page and the date below.'],
];
export const PRIVACY_UPDATED = '2026-12-26';

const abs = (base, p) => `${base}${p}`;

/** schema.org structured data for a page (a list of plain objects; `base` is the public site URL or the %SITE_URL% placeholder). */
export function jsonLd(page, base) {
  const org = { '@type': 'Organization', '@id': abs(base, '/#organization'), name: SITE.name, url: abs(base, '/'), logo: { '@type': 'ImageObject', url: abs(base, SITE.logo), width: 1440, height: 530 } };
  const website = { '@type': 'WebSite', '@id': abs(base, '/#website'), url: abs(base, '/'), name: SITE.name, description: PAGES[0].description, inLanguage: 'en', publisher: { '@id': abs(base, '/#organization') } };
  const app = {
    '@type': 'SoftwareApplication', '@id': abs(base, '/#software'), name: 'VIDYORA School Management System', applicationCategory: 'EducationalApplication', applicationSubCategory: 'School management software (ERP)',
    operatingSystem: 'Any (web browser)', url: abs(base, '/'), image: abs(base, SITE.ogImage), description: PAGES[0].description, publisher: { '@id': abs(base, '/#organization') },
    featureList: FEATURES.map((f) => f.title),
  };
  const crumbs = (items) => ({ '@type': 'BreadcrumbList', itemListElement: items.map((it, i) => ({ '@type': 'ListItem', position: i + 1, name: it.name, item: abs(base, it.path) })) });
  const webpage = (type) => ({ '@type': type, '@id': abs(base, `${page.path}#webpage`), url: abs(base, page.path), name: page.title, description: page.description, isPartOf: { '@id': abs(base, '/#website') }, about: { '@id': abs(base, '/#software') }, inLanguage: 'en' });
  const graph = [org, website];
  if (page.path === '/') {
    graph.push(app, webpage('WebPage'), { '@type': 'FAQPage', mainEntity: FAQ.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) });
  } else {
    graph.push(webpage(page.path === '/contact' ? 'ContactPage' : 'WebPage'), crumbs([{ name: 'Home', path: '/' }, { name: page.name, path: page.path }]));
    if (page.path === '/features') graph.push(app);
  }
  return { '@context': 'https://schema.org', '@graph': graph };
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
/** The <head> tags of a page, as an HTML string (used by the pre-render step). */
export function headHtml(page, base = '%SITE_URL%') {
  const url = abs(base, page.path); const img = abs(base, SITE.ogImage);
  const ld = JSON.stringify(jsonLd(page, base)).replace(/</g, '\\u003c');
  return [
    `<title>${esc(page.title)}</title>`,
    `<meta name="description" content="${esc(page.description)}" />`,
    '<meta name="robots" content="index,follow,max-image-preview:large,max-snippet:-1" />',
    `<link rel="canonical" href="${url}" />`,
    '<meta property="og:type" content="website" />', `<meta property="og:site_name" content="${SITE.name}" />`, `<meta property="og:locale" content="${SITE.locale}" />`,
    `<meta property="og:title" content="${esc(page.title)}" />`, `<meta property="og:description" content="${esc(page.description)}" />`, `<meta property="og:url" content="${url}" />`,
    `<meta property="og:image" content="${img}" />`, '<meta property="og:image:width" content="1200" />', '<meta property="og:image:height" content="630" />', `<meta property="og:image:alt" content="${SITE.name}: ${SITE.tagline}" />`,
    '<meta name="twitter:card" content="summary_large_image" />', `<meta name="twitter:title" content="${esc(page.title)}" />`, `<meta name="twitter:description" content="${esc(page.description)}" />`, `<meta name="twitter:image" content="${img}" />`,
    `<script type="application/ld+json">${ld}</script>`,
  ].join('\n    ');
}
