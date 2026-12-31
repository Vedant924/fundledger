import { Link, useLocation } from 'react-router-dom';

export default function Layout({
  role,
  onRoleChange,
  theme = 'cinema',
  onToggleTheme,
  pendingCount = 0,
  onOpenPalette,
  children,
}) {
  const location = useLocation();
  const isEventsHome = location.pathname === '/';

  return (
    <div>
      <div className="dock-wrap">
        <header className="app-dock">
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
                {pendingCount > 0 && (
                  <span
                    className="nav-count num"
                    title={`${pendingCount} plan(s) waiting for faculty review`}
                  >
                    {pendingCount}
                  </span>
                )}
              </Link>
              <Link
                to="/insights"
                className={`nav-link${location.pathname === '/insights' ? ' active' : ''}`}
              >
                Insights
              </Link>
              <Link
                to="/events/new"
                className={`nav-link${location.pathname === '/events/new' ? ' active' : ''}`}
              >
                New event
              </Link>
            </nav>
          </div>

          <div className="dock-controls">
            <button
              type="button"
              className="theme-btn"
              onClick={onOpenPalette}
              aria-label="Open command palette"
            >
              <span>Search</span>
              <kbd className="kbd">Ctrl+K</kbd>
            </button>
            <button
              type="button"
              className="theme-btn"
              onClick={onToggleTheme}
              aria-label={`Switch to ${theme === 'cinema' ? 'Daylight Studio' : 'Cinema Dark'} color grade`}
            >
              <span aria-hidden="true">{theme === 'cinema' ? '☀' : '◐'}</span>
              {theme === 'cinema' ? 'Studio' : 'Cinema'}
            </button>

            <div
              className="role-toggle"
              role="group"
              aria-label="Demo role selector"
            >
              <div
                className={`role-thumb${role === 'faculty' ? ' faculty' : ''}`}
                aria-hidden="true"
              />
              <button
                type="button"
                className={`role-btn${role === 'organizer' ? ' active' : ''}`}
                onClick={() => onRoleChange('organizer')}
                aria-pressed={role === 'organizer'}
              >
                Organizer
              </button>
              <button
                type="button"
                className={`role-btn${role === 'faculty' ? ' active' : ''}`}
                onClick={() => onRoleChange('faculty')}
                aria-pressed={role === 'faculty'}
              >
                Faculty
              </button>
            </div>
          </div>
        </header>
      </div>

      <div className="demo-strip">
        <span>
          Single-instance demo using fictional data — demo roles carry no real
          institutional authority.
        </span>
        <span>
          Active role:{' '}
          <strong>
            {role === 'faculty' ? 'Faculty reviewer' : 'Student organizer'}
          </strong>
        </span>
      </div>

      <main key={location.pathname} className="page-shell slide-stage">
        {children}
      </main>
    </div>
  );
}
