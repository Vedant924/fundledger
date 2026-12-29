import { useEffect, useState } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import Layout from './components/Layout';
import EventsPage from './pages/EventsPage';
import EventEditorPage from './pages/EventEditorPage';
import PlanPage from './pages/PlanPage';
import RevisionPage from './pages/RevisionPage';
import ReviewPage from './pages/ReviewPage';
import ApprovedPage from './pages/ApprovedPage';

const ROLE_KEY = 'campusops_demo_role';

export default function App() {
  const [role, setRole] = useState(() => {
    const saved = window.localStorage.getItem(ROLE_KEY);
    return saved === 'faculty' ? 'faculty' : 'organizer';
  });

  useEffect(() => {
    window.localStorage.setItem(ROLE_KEY, role);
  }, [role]);

  return (
    <Layout role={role} onRoleChange={setRole}>
      <Routes>
        <Route path="/" element={<EventsPage role={role} />} />
        <Route path="/events/new" element={<EventEditorPage />} />
        <Route path="/events/:id/edit" element={<EventEditorPage />} />
        <Route path="/events/:id" element={<PlanPage role={role} />} />
        <Route path="/plans/:id/revise" element={<RevisionPage />} />
        <Route path="/plans/:id/review" element={<ReviewPage role={role} onRoleChange={setRole} />} />
        <Route path="/plans/:id/approved" element={<ApprovedPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  );
}
