/**
 * Application routes: the public portal, sign-in and account pages, the members' requests area and the staff
 * interface.
 * Pages are loaded on demand to keep the first download small, and staff pages are wrapped in the permission
 * guards.
 *
 * @author Kwasi Adabo Boakye
 */

import { lazy, Suspense } from 'react';
import { createBrowserRouter, Outlet, useRouteError, Link } from 'react-router-dom';
import { PublicLayout } from '../features/public/PublicLayout.jsx';
import { AdminLayout } from '../components/layout/AdminLayout.jsx';
import { RequireAuth, RequireStaff, RequirePerm } from './guards.jsx';
import { PageLoader, ErrorState, Button } from '../components/ui/index.js';

const RELOAD_KEY = 'marms:chunk-reload';

/**
 * Loads a page's code. If it fails, the usual cause is a new version of the application having been deployed while
 * this tab was open: the old code files no longer exist on the server. The page is then reloaded once to pick up the
 * new version. A second failure within a minute is shown as an error instead, so an unreachable server cannot cause
 * a reload loop.
 *
 * @param {() => Promise<object>} factory Dynamic import of the module.
 * @returns {Promise<object>} The module.
 */
async function importOrReload(factory) {
  try {
    const mod = await factory();
    try {
      sessionStorage.removeItem(RELOAD_KEY);
    } catch {
      // Storage unavailable: nothing to clear.
    }
    return mod;
  } catch (err) {
    try {
      const last = Number(sessionStorage.getItem(RELOAD_KEY)) || 0;
      if (Date.now() - last > 60_000) {
        sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
        window.location.reload();
        return new Promise(() => {}); // Keep showing the loading placeholder while the page reloads.
      }
    } catch {
      // Storage unavailable: show the error rather than risk reloading repeatedly.
    }
    throw err;
  }
}

/**
 * Creates a lazily loaded page component from a module, optionally from a named export.
 *
 * @param {() => Promise<object>} factory Dynamic import of the module.
 * @param {string} [name='default'] Export to use.
 * @returns {import('react').LazyExoticComponent}
 */
const lazyComponent = (factory, name = 'default') =>
  lazy(() => importOrReload(factory).then((m) => ({ default: m[name] })));

/**
 * Builds the element for a route: the page with a loading placeholder, wrapped in a permission check when
 * permissions are given.
 *
 * @param {import('react').ComponentType} Comp The page component.
 * @param {string[]} [any] Permissions, any one of which grants access.
 * @returns {JSX.Element}
 */
const pageElement = (Comp, any) => {
  const el = (
    <Suspense fallback={<PageLoader />}>
      <Comp />
    </Suspense>
  );
  return any ? <RequirePerm any={any}>{el}</RequirePerm> : el;
};

// Public, sign-in and members
const Home = lazyComponent(() => import('../features/public/HomePage.jsx'));
const Search = lazyComponent(() => import('../features/public/SearchPage.jsx'));
const PublicItem = lazyComponent(() => import('../features/public/ItemPage.jsx'));
const Request = lazyComponent(() => import('../features/public/RequestPage.jsx'));
const Help = lazyComponent(() => import('../features/public/HelpPage.jsx'));
const Login = lazyComponent(() => import('../features/authentication/LoginPage.jsx'));
const Register = lazyComponent(() => import('../features/authentication/RegisterPage.jsx'));
const Verify = lazyComponent(() => import('../features/authentication/TokenPages.jsx'), 'VerifyEmailPage');
const Activate = lazyComponent(() => import('../features/authentication/TokenPages.jsx'), 'ActivatePage');
const Forgot = lazyComponent(() => import('../features/authentication/TokenPages.jsx'), 'ForgotPasswordPage');
const Reset = lazyComponent(() => import('../features/authentication/TokenPages.jsx'), 'ResetPasswordPage');
const MyRequests = lazyComponent(() => import('../features/my/MyRequestsPage.jsx'));
const MyRequest = lazyComponent(() => import('../features/my/MyRequestPage.jsx'));
const Account = lazyComponent(() => import('../features/settings/AccountPage.jsx'));

// Staff
const Dashboard = lazyComponent(() => import('../features/dashboard/DashboardPage.jsx'));
const Items = lazyComponent(() => import('../features/items/ItemsPage.jsx'));
const RegisterItem = lazyComponent(() => import('../features/items/RegisterItemPage.jsx'));
const ItemDetail = lazyComponent(() => import('../features/items/ItemDetailPage.jsx'));
const Requests = lazyComponent(() => import('../features/requests/RequestsPage.jsx'));
const RequestDetail = lazyComponent(() => import('../features/requests/RequestDetailPage.jsx'));
const Audit = lazyComponent(() => import('../features/audit/AuditPage.jsx'));
const Users = lazyComponent(() => import('../features/settings/UsersPage.jsx'));
const UserDetail = lazyComponent(() => import('../features/settings/UserDetailPage.jsx'));
const Roles = lazyComponent(() => import('../features/settings/RolesPage.jsx'));
const Shelves = lazyComponent(() => import('../features/shelves/ShelvesPage.jsx'));
const Units = lazyComponent(() => import('../features/units/UnitsPage.jsx'));
const RecordGroup = lazyComponent(() => import('../features/units/RecordGroupPage.jsx'));
const Desk = lazyComponent(() => import('../features/searchroom/DeskPage.jsx'));
const Searchers = lazyComponent(() => import('../features/searchroom/SearchersPage.jsx'));
const Searcher = lazyComponent(() => import('../features/searchroom/SearcherPage.jsx'));
const Cashier = lazyComponent(() => import('../features/payments/CashierPage.jsx'));
const Receipt = lazyComponent(() => import('../features/payments/ReceiptPage.jsx'));
const Missing = lazyComponent(() => import('../features/safeguarding/MissingPage.jsx'));
const Stocktakes = lazyComponent(() => import('../features/safeguarding/StocktakesPage.jsx'));
const Stocktake = lazyComponent(() => import('../features/safeguarding/StocktakePage.jsx'));
const SearcherHistory = lazyComponent(() => import('../features/safeguarding/HistoryPage.jsx'));
const Accessions = lazyComponent(() => import('../features/accessions/AccessionsPage.jsx'));
const Accession = lazyComponent(() => import('../features/accessions/AccessionPage.jsx'));
const AccessionReceipt = lazyComponent(() => import('../features/accessions/AccessionReceiptPage.jsx'));
const DepositingBodies = lazyComponent(() => import('../features/accessions/DepositingBodiesPage.jsx'));
const Recordings = lazyComponent(() => import('../features/audiovisual/RecordingsPage.jsx'));
const RecordingDetail = lazyComponent(() => import('../features/audiovisual/RecordingPage.jsx'));
const Digitisation = lazyComponent(() => import('../features/digitisation/DigitisationPage.jsx'));
const DigProject = lazyComponent(() => import('../features/digitisation/ProjectDetailPage.jsx'));
const DigBatch = lazyComponent(() => import('../features/digitisation/BatchDetailPage.jsx'));
const OcrQueue = lazyComponent(() => import('../features/digitisation/OcrQueuePage.jsx'));
const OcrReview = lazyComponent(() => import('../features/digitisation/OcrReviewPage.jsx'));
const Settings = lazyComponent(() => import('../features/settings/SettingsPage.jsx'));
const System = lazyComponent(() => import('../features/settings/SystemPage.jsx'));

/**
 * Shown when a page fails to load or throws while rendering.
 *
 * @returns {JSX.Element}
 */
function RouteError() {
  const error = useRouteError();
  return (
    <div className="mx-auto max-w-lg px-4 py-24 text-center">
      <ErrorState error={{ message: error?.statusText || error?.message }} title="Something went wrong on this page" />
      <Button variant="secondary" to="/">
        Return home
      </Button>
    </div>
  );
}

/**
 * Shown for addresses that match no page; the message also covers material that is not publicly available.
 *
 * @returns {JSX.Element}
 */
function NotFound() {
  return (
    <div className="mx-auto max-w-lg px-4 py-24 text-center">
      <p className="label-eyebrow">404</p>
      <h1 className="mt-2 text-2xl font-extrabold">Page not found</h1>
      <p className="mt-2 text-ink-soft">The page may have moved, or the material may not be publicly available.</p>
      <Link to="/" className="mt-6 inline-block font-semibold text-brand-700 hover:underline">
        Go to the finding aids
      </Link>
    </div>
  );
}

// Anyone who takes part in digitisation.
const DIG = ['digitisation.manage', 'digitisation.capture', 'digitisation.qa'];
// Search-room staff, and everyone who handles payments.
const ROOM = ['searchers.register', 'searchers.approve', 'searchroom.desk', 'access.approve'];
const PAY = ['payments.receive', 'payments.report', 'payments.void'];
const ACC = ['accessions.create', 'accessions.approve'];
const AV = ['av.manage', 'av.transcribe', 'av.translate', 'av.review'];

export const router = createBrowserRouter([
  {
    element: <Outlet />,
    errorElement: <RouteError />,
    children: [
      { path: '/login', element: pageElement(Login) },
      { path: '/register', element: pageElement(Register) },
      { path: '/verify-email', element: pageElement(Verify) },
      { path: '/activate', element: pageElement(Activate) },
      { path: '/forgot-password', element: pageElement(Forgot) },
      { path: '/reset-password', element: pageElement(Reset) },
      {
        element: <PublicLayout />,
        children: [
          { path: '/', element: pageElement(Home) },
          { path: '/search', element: pageElement(Search) },
          { path: '/items/:id', element: pageElement(PublicItem) },
          { path: '/help', element: pageElement(Help) },
          { path: '/request', element: <RequireAuth>{pageElement(Request)}</RequireAuth> },
          { path: '/my', element: <RequireAuth>{pageElement(MyRequests)}</RequireAuth> },
          { path: '/my/requests/:id', element: <RequireAuth>{pageElement(MyRequest)}</RequireAuth> },
          {
            path: '/my/receipts/:id',
            element: (
              <RequireAuth>
                <div className="px-4">{pageElement(Receipt)}</div>
              </RequireAuth>
            ),
          },
          {
            path: '/account',
            element: (
              <RequireAuth>
                <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6">{pageElement(Account)}</div>
              </RequireAuth>
            ),
          },
          { path: '*', element: <NotFound /> },
        ],
      },
      {
        path: '/staff',
        element: (
          <RequireStaff>
            <AdminLayout />
          </RequireStaff>
        ),
        children: [
          { index: true, element: pageElement(Dashboard, ['dashboard.view']) },
          { path: 'account', element: pageElement(Account) },
          { path: 'items', element: pageElement(Items, ['items.read']) },
          { path: 'items/new', element: pageElement(RegisterItem, ['items.create']) },
          { path: 'items/:id', element: pageElement(ItemDetail, ['items.read']) },
          { path: 'requests', element: pageElement(Requests, ['requests.manage']) },
          { path: 'requests/:id', element: pageElement(RequestDetail, ['requests.manage']) },
          { path: 'audit', element: pageElement(Audit, ['audit.read']) },
          { path: 'users', element: pageElement(Users, ['users.manage']) },
          { path: 'users/:id', element: pageElement(UserDetail, ['users.manage']) },
          { path: 'roles', element: pageElement(Roles, ['users.manage', 'roles.manage']) },
          { path: 'accessions', element: pageElement(Accessions, ACC) },
          { path: 'accessions/bodies', element: pageElement(DepositingBodies, ACC) },
          { path: 'accessions/:id', element: pageElement(Accession, ACC) },
          { path: 'accessions/:id/receipt', element: pageElement(AccessionReceipt, ACC) },
          { path: 'shelves', element: pageElement(Shelves, ['shelves.manage']) },
          { path: 'units', element: pageElement(Units, ['units.manage']) },
          { path: 'units/:id', element: pageElement(RecordGroup, ['items.read']) },
          { path: 'searchroom', element: pageElement(Desk, ['searchroom.desk', 'access.approve']) },
          { path: 'searchers', element: pageElement(Searchers, ROOM) },
          { path: 'searchers/:id', element: pageElement(Searcher, ROOM) },
          { path: 'cashier', element: pageElement(Cashier, PAY) },
          { path: 'receipts/:id', element: pageElement(Receipt, PAY) },
          { path: 'missing', element: pageElement(Missing, ['stock.audit', 'searchroom.desk']) },
          { path: 'stocktakes', element: pageElement(Stocktakes, ['stock.audit']) },
          { path: 'stocktakes/:id', element: pageElement(Stocktake, ['stock.audit']) },
          { path: 'history', element: pageElement(SearcherHistory, ['stock.audit', 'audit.read']) },
          { path: 'recordings', element: pageElement(Recordings, AV) },
          { path: 'recordings/:id', element: pageElement(RecordingDetail, AV) },
          { path: 'digitisation', element: pageElement(Digitisation, DIG) },
          { path: 'digitisation/projects/:id', element: pageElement(DigProject, DIG) },
          { path: 'digitisation/batches/:id', element: pageElement(DigBatch, DIG) },
          { path: 'ocr', element: pageElement(OcrQueue, ['ocr.review']) },
          { path: 'ocr/:id', element: pageElement(OcrReview, ['ocr.review']) },
          { path: 'settings', element: pageElement(Settings, ['settings.manage']) },
          { path: 'system', element: pageElement(System, ['system.health']) },
          { path: '*', element: <NotFound /> },
        ],
      },
    ],
  },
]);
