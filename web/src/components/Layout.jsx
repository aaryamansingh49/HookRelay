import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { LayoutDashboard, LogOut, Menu, Webhook, Plus } from 'lucide-react';
import { useAuth } from '../lib/auth.jsx';
import { useEndpoints } from '../lib/endpoints.jsx';
import { useLiveStatus } from '../lib/live.jsx';

export function Brand() {
  return (
    <span className="brand">
      <span className="brand-mark"><Webhook aria-hidden /></span>HookRelay
    </span>
  );
}

export function Layout() {
  const { user, logout } = useAuth();
  const { endpoints, openCreate } = useEndpoints();
  const live = useLiveStatus();
  const [open, setOpen] = useState(false);
  const location = useLocation();
  useEffect(() => setOpen(false), [location.pathname]);

  return (
    <div className="app-shell">
      {open && <div className="scrim" onClick={() => setOpen(false)} aria-hidden />}
      <aside className={`sidebar ${open ? 'open' : ''}`} aria-label="Main navigation">
        <NavLink to="/" style={{ textDecoration: 'none' }}><Brand /></NavLink>
        <div className="sidebar-scroll">
          <nav className="nav">
            <NavLink to="/" end className="nav-link"><LayoutDashboard aria-hidden />Overview</NavLink>
          </nav>
          <div className="nav-section row"><span style={{ flex: 1 }}>Endpoints</span>
            <button className="btn btn-ghost btn-icon btn-sm" onClick={openCreate} aria-label="Create endpoint" title="New endpoint"><Plus /></button>
          </div>
          <nav className="nav" aria-label="Endpoints">
            {endpoints === null && [0, 1].map((i) => <div key={i} className="skeleton" style={{ height: 30, margin: '2px 0' }} />)}
            {endpoints?.length === 0 && <p className="hint" style={{ padding: '4px 10px' }}>No endpoints yet.</p>}
            {endpoints?.map((ep) => (
              <NavLink key={ep.id} to={`/endpoints/${ep.id}`} className="nav-link">
                <span className="nav-dot" style={{ background: ep.isActive ? 'var(--st-success)' : 'var(--st-held)' }} aria-hidden />
                <span className="truncate" style={{ flex: 1 }}>{ep.name}</span>
                {!ep.isActive && <span className="sr-only">(paused)</span>}
              </NavLink>
            ))}
          </nav>
        </div>
        <div className="sidebar-footer">
          <span className="avatar" aria-hidden>{user?.name?.[0]?.toUpperCase()}</span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="truncate" style={{ fontWeight: 500, fontSize: 13 }}>{user?.name}</div>
            <div className={`live-indicator ${live ? '' : 'off'}`}><span className="pulse" aria-hidden />{live ? 'Live' : 'Reconnecting…'}</div>
          </div>
          <button className="btn btn-ghost btn-icon btn-sm" onClick={logout} aria-label="Sign out" title="Sign out"><LogOut /></button>
        </div>
      </aside>
      <div className="main">
        <header className="topbar">
          <button className="btn btn-ghost btn-icon" onClick={() => setOpen(true)} aria-label="Open navigation" aria-expanded={open}><Menu /></button>
          <Brand />
        </header>
        <Outlet />
      </div>
    </div>
  );
}
