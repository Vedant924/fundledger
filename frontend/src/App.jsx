import { useCallback, useEffect, useState } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { api } from './api/client';
import Layout from './components/Layout';
import EventsPage from './pages/EventsPage';
import EventEditorPage from './pages/EventEditorPage';
import PlanPage from './pages/PlanPage';
import RevisionPage from './pages/RevisionPage';
import ReviewPage from './pages/ReviewPage';
import ApprovedPage from './pages/ApprovedPage';
import ComparePage from './pages/ComparePage';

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
    return saved === 'studio' ? 'studio' : 'cinema';
  });
  const [pendingCount, setPendingCount] = useState(0);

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

  function handleToggleTheme() {
    setTheme((prev) => (prev === 'cinema' ? 'studio' : 'cinema'));
  }

  return (
    <Layout
      role={role}
      onRoleChange={setRole}
      theme={theme}
      onToggleTheme={handleToggleTheme}
      pendingCount={pendingCount}
    >
      <Routes>
        <Route
          path="/"
          element={
            <EventsPage role={role} onEventsChanged={refreshPendingCount} />
          }
        />
        <Route path="/events/new" element={<EventEditorPage />} />
        <Route path="/events/:id/edit" element={<EventEditorPage />} />
        <Route path="/events/:id/compare" element={<ComparePage />} />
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
  );
}
