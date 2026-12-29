import { Link, useLocation } from 'react-router-dom';

export default function Layout({ role, onRoleChange, children }) {
  const location = useLocation();
  const isEventsHome = location.pathname === '/';

  return (
    <div>
      <header className="app-header">
        <div className="header-inner">
          <div className="brand-group">
            <Link to="/" className="brand">
              <span className="brand-mark" aria-hidden="true">
                C
              </span>
              CampusOps
            </Link>
            <nav className="header-nav" aria-label="Main navigation">
              <Link
                to="/"
                className={`nav-link${isEventsHome ? ' active' : ''}`}
              >
                Events
              </Link>
              <Link
                to="/events/new"
                className={`nav-link${location.pathname === '/events/new' ? ' active' : ''}`}
              >
                New event
              </Link>
            </nav>
          </div>

          <div className="role-bar">
            <span className="role-label">Demo role</span>
            <div
              className="role-toggle"
              role="group"
              aria-label="Demo role selector"
            >
              <button
                type="button"
                className={`role-btn${role === 'organizer' ? ' active' : ''}`}
                onClick={() => onRoleChange('organizer')}
                aria-pressed={role === 'organizer'}
              >
                Student organizer
              </button>
              <button
                type="button"
                className={`role-btn${role === 'faculty' ? ' active' : ''}`}
                onClick={() => onRoleChange('faculty')}
                aria-pressed={role === 'faculty'}
              >
                Faculty reviewer
              </button>
            </div>
          </div>
        </div>
      </header>

      <div className="demo-strip">
        <div className="demo-strip-inner">
          <span>
            Single-instance demo using fictional data. Demo roles carry no real
            institutional authority.
          </span>
          <span>
            Viewing as:{' '}
            <strong>
              {role === 'faculty' ? 'Faculty reviewer' : 'Student organizer'}
            </strong>
          </span>
        </div>
      </div>

      <main className="page-shell">{children}</main>
    </div>
  );
}
