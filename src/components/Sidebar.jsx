import {
  BarChart3,
  ChevronLeft,
  ChevronRight,
  History,
  LineChart,
  LogOut,
  Settings,
} from 'lucide-react';
import Brand from './Brand.jsx';

const NAV_ITEMS = [
  { id: 'lab', label: 'Backtest Lab', icon: LineChart },
  { id: 'history', label: 'History', icon: History },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'settings', label: 'Account & Settings', icon: Settings },
];

function initialsOf(name = '') {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'MB';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export default function Sidebar({
  user,
  activeTab,
  onTabChange,
  collapsed,
  onToggleCollapse,
  onSignOut,
}) {
  return (
    <aside className={`sidebar ${collapsed ? 'is-collapsed' : ''}`}>
      <div className="sidebar-brand">
        <Brand compact={collapsed} size={36} />
      </div>

      <div className="sidebar-section-label">{collapsed ? '•••' : 'Workspace'}</div>

      <nav className="sidebar-nav" aria-label="Primary">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              className={`nav-item ${active ? 'is-active' : ''}`}
              onClick={() => onTabChange(item.id)}
              aria-current={active ? 'page' : undefined}
              aria-label={item.label}
              title={item.label}
            >
              <span className="nav-icon">
                <Icon size={18} strokeWidth={active ? 2.1 : 1.7} />
              </span>
              <span className="nav-label">{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="sidebar-spacer" />

      <div className="sidebar-foot">
        <div className="sidebar-user" title={collapsed ? `${user.name} · ${user.email}` : undefined}>
          <span className="avatar">{initialsOf(user.name)}</span>
          <span className="sidebar-user-copy">
            <span className="sidebar-user-name">{user.name}</span>
            <span className="sidebar-user-email">{user.email}</span>
          </span>
        </div>

        <div className="sidebar-foot-actions">
          <button
            type="button"
            className="sidebar-icon-btn"
            onClick={onSignOut}
            aria-label="Log out"
            title="Log out"
          >
            <LogOut size={16} />
            <span className="sidebar-btn-label">Log out</span>
          </button>
          <button
            type="button"
            className="sidebar-icon-btn sidebar-collapse-btn"
            onClick={onToggleCollapse}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
            <span className="sidebar-btn-label">Collapse</span>
          </button>
        </div>
      </div>
    </aside>
  );
}
