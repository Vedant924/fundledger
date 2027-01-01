import { useCallback, useEffect, useState } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { api } from './api/client';
import { ToastProvider } from './components/ToastProvider';
import CommandPalette from './components/CommandPalette';
import Layout from './components/Layout';
import EventsPage from './pages/EventsPage';
import EventEditorPage from './pages/EventEditorPage';
import PlanPage from './pages/PlanPage';
import RevisionPage from './pages/RevisionPage';
import ReviewPage from './pages/ReviewPage';
import ApprovedPage from './pages/ApprovedPage';
import ComparePage from './pages/ComparePage';
import InsightsPage from './pages/InsightsPage';
import SpendingPage from './pages/SpendingPage';

const ROLE_KEY = 'campusops_demo_role';
const THEME_KEY = 'campusops_theme';

export default function App() {
  const location = useLocation();
  const [role, setRole] = useState(() => {
    const saved = window.localStorage.getItem(ROLE_KEY);
    return saved === 'faculty' ? 'faculty' : 'organizer';
  });
  const [theme, setTheme] = useState(() => {
    const saved = window.localStorage.getItem(THEME_KEY);
    return saved === 'cinema' ? 'cinema' : 'studio';
  });
  const [pendingCount, setPendingCount] = useState(0);
  const [paletteOpen, setPaletteOpen] = useState(false);

  const refreshPendingCount = useCallback(async () => {
    try {
      const list = await api.listEvents();
      const count = list.filter((e) => e.latest_status === 'pending').length;
      setPendingCount(count);
    } catch {
      // Leave badge unchanged if transient fetch fails.
    }
  }, []);

  useEffect(() => {
    window.localStorage.setItem(ROLE_KEY, role);
  }, [role]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    window.localStorage.setItem(THEME_KEY, theme);
  }, [theme]);

  useEffect(() => {
    refreshPendingCount();
  }, [location.pathname, refreshPendingCount]);

  useEffect(() => {
    function onKeyDown(e) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  function handleToggleTheme() {
    setTheme((prev) => (prev === 'cinema' ? 'studio' : 'cinema'));
  }

  return (
    <ToastProvider>
      <Layout
        role={role}
        onRoleChange={setRole}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        pendingCount={pendingCount}
        onOpenPalette={() => setPaletteOpen(true)}
      >
        <Routes>
          <Route
            path="/"
            element={
              <EventsPage role={role} onEventsChanged={refreshPendingCount} />
            }
          />
          <Route
            path="/insights"
            element={<InsightsPage onEventsChanged={refreshPendingCount} />}
          />
          <Route path="/events/new" element={<EventEditorPage />} />
          <Route path="/events/:id/edit" element={<EventEditorPage />} />
          <Route path="/events/:id/compare" element={<ComparePage />} />
          <Route path="/events/:id/spending" element={<SpendingPage />} />
          <Route path="/events/:id" element={<PlanPage role={role} />} />
          <Route path="/plans/:id/revise" element={<RevisionPage />} />
          <Route
            path="/plans/:id/review"
            element={<ReviewPage role={role} onRoleChange={setRole} />}
          />
          <Route path="/plans/:id/approved" element={<ApprovedPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Layout>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        role={role}
        onRoleChange={setRole}
        onRefreshEvents={refreshPendingCount}
      />
    </ToastProvider>
  );
}
