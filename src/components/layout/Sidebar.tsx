import { Link, useLocation } from 'react-router-dom';
import { ChevronDown, PanelLeftClose, PanelLeftOpen, X, ArrowLeftRight } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { cn } from '../../lib/utils';
import { prefetchClientDirectory } from '../../lib/api';
import { chapterMenuItems, chapterNavItems, navItems, type ChapterNavItem, type NavItem } from './navItems';
import { BrandLogo } from './BrandMark';

const NAV_STORAGE_KEY = 'soundthesis_nav';
const EXPANDED_WIDTH = 248;
const COLLAPSED_WIDTH = 68;

const loadCollapsed = (): boolean => {
  try {
    return localStorage.getItem(NAV_STORAGE_KEY) === 'collapsed';
  } catch {
    return false;
  }
};

interface NavLinkProps {
  item: Pick<NavItem, 'path' | 'label' | 'icon'> | ChapterNavItem;
  collapsed?: boolean;
  onClick?: () => void;
  active?: boolean;
  /** Links sharing a pillId hand the active highlight to each other with a slide. */
  pillId?: string;
}

const NavLink = ({ item, collapsed, onClick, active: activeOverride, }: NavLinkProps) => {
  const location = useLocation();
  const Icon = item.icon;
  const active = activeOverride ?? location.pathname === item.path;
  const warmDestination = () => {
    if (item.path === '/clients') prefetchClientDirectory();
  };

  const link = (
    <Link
      to={item.path}
      onClick={onClick}
      onMouseEnter={warmDestination}
      onFocus={warmDestination}
      aria-current={active ? 'page' : undefined}
      title={collapsed ? item.label : undefined}
          className={cn(
        'nav-pill-host group relative flex items-center gap-2.5 min-h-9 rounded-md text-[13px] transition-all duration-150',
        collapsed ? 'justify-center px-0 py-2' : 'px-3 py-1.5',
        active ? 'text-ink' : 'text-ink-soft hover:text-ink font-medium',
      )}
    >
      <Icon
        size={17}
        strokeWidth={1.6}
        className={cn(
          'shrink-0 transition-colors',
          active ? 'text-ink' : 'text-muted group-hover:text-ink',
        )}
      />
      {!collapsed && <span className="truncate">{item.label}</span>}
    </Link>
  );

  return link;
};

const NavSections = ({ collapsed, onClick }: { collapsed?: boolean; onClick?: () => void }) => {
  const location = useLocation();
  const activeChapter = chapterNavItems.find((chapter) => chapter.paths.includes(location.pathname));
  const activeChapterItems = activeChapter
    ? (chapterMenuItems[activeChapter.label] ?? [])
      .map((path) => navItems.find((item) => item.path === path))
      .filter((item): item is NavItem => Boolean(item))
    : [];
  const toolItems = navItems.filter((item) => !chapterNavItems.some((chapter) => chapter.paths.includes(item.path)));
  const currentIsTool = toolItems.some((item) => item.path === location.pathname);
  const [toolsOpen, setToolsOpen] = useState(currentIsTool);
  const toolsGroupRef = useRef<HTMLDivElement>(null);

  const toggleTools = () => {
    const next = !toolsOpen;
    setToolsOpen(next);
    if (next) {
      // The navigation rail has its own scroll container. The expandable
      // items can otherwise render below the visible edge and make the
      // button appear to do nothing.
      requestAnimationFrame(() => toolsGroupRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
    }
  };

  return (
    <nav aria-label="Primary" className="flex-1 overflow-y-auto py-2" style={{ scrollbarWidth: 'none' }}>
      <ul className={cn('space-y-px', collapsed && 'space-y-1')}>
        {chapterNavItems.map((chapter) => (
          <li key={chapter.path}>
            <NavLink
              item={chapter}
              collapsed={collapsed}
              onClick={onClick}
              active={chapter.paths.includes(location.pathname)}
              pillId="nav-chapter"
            />
          </li>
        ))}
      </ul>
      {!collapsed && activeChapter && activeChapterItems.length > 0 && (
        <div className="mt-4 pt-3 border-t border-border-subtle">
          <div className="px-3 pb-1.5 text-[12px] font-medium text-muted">
            {activeChapter.label}
          </div>
          <ul className="space-y-px">
            {activeChapterItems.map((item) => (
              <li key={item.path}><NavLink item={item} onClick={onClick} pillId="nav-sub" /></li>
            ))}
          </ul>
        </div>
      )}
      <div className="mt-4 pt-3 border-t border-border-subtle">
        <div ref={toolsGroupRef} className="sidebar-tool-group">
            <button
              type="button"
              onClick={toggleTools}
              aria-expanded={toolsOpen}
              title={collapsed ? 'Tools & practice' : undefined}
              className={cn('sidebar-tool-group-button', collapsed && 'justify-center px-0', currentIsTool && 'text-accent-strong')}
            >
              <ArrowLeftRight size={16} strokeWidth={1.6} className="shrink-0" />
              {!collapsed && <><span className="flex-1 text-left">Tools & practice</span><ChevronDown size={14} className={cn('transition-transform duration-150', toolsOpen && 'rotate-180')} /></>}
            </button>
            {toolsOpen && <ul className={cn('mt-1 space-y-px', collapsed && 'space-y-1')}>
              {toolItems.map((item) => <li key={item.path}><NavLink item={item} collapsed={collapsed} onClick={onClick} pillId="nav-tools" /></li>)}
            </ul>}
        </div>
      </div>
    </nav>
  );
};

interface SidebarProps {
  mobileOpen: boolean;
  onClose: () => void;
}

export const Sidebar = ({ mobileOpen, onClose }: SidebarProps) => {
  const [collapsed, setCollapsed] = useState(loadCollapsed);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  const toggleCollapsed = useCallback(() => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(NAV_STORAGE_KEY, next ? 'collapsed' : 'expanded');
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && mobileOpen) onClose();
    };

    if (mobileOpen) {
      document.body.style.overflow = 'hidden';
      window.addEventListener('keydown', handleEscape);
      closeButtonRef.current?.focus();
    } else {
      document.body.style.overflow = '';
    }

    return () => {
      document.body.style.overflow = '';
      window.removeEventListener('keydown', handleEscape);
    };
  }, [mobileOpen, onClose]);

  return (
    <>
      {/* Desktop sidebar */}
      <aside
        className="brand-rail hidden lg:flex flex-col h-screen sticky top-0 shrink-0 border-r px-3 py-4 text-ink transition-[width] duration-200 ease-standard"
        style={{ width: collapsed ? COLLAPSED_WIDTH : EXPANDED_WIDTH }}
        aria-label="Sidebar navigation"
      >
        {/* Brand header */}
        <div className={cn('mb-3 flex items-center', collapsed ? 'justify-center' : 'justify-between gap-2 px-1')}>
          <Link
            to="/"
            className={cn('block', collapsed ? 'px-0' : 'px-1')}
            aria-label="SoundThesis Capital home"
          >
            {collapsed ? (
              <span className="inline-flex h-[26px] min-w-[30px] items-center justify-center font-display text-[13px] font-semibold leading-none tracking-[-0.08em] text-ink">
                ST.
              </span>
            ) : <BrandLogo height={24} />}
          </Link>
          {!collapsed && (
            <button
              type="button"
              onClick={toggleCollapsed}
              aria-label="Collapse sidebar"
              aria-expanded="true"
              title="Collapse sidebar"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted hover:bg-sunken hover:text-ink transition-colors cursor-pointer"
            >
              <PanelLeftClose size={17} strokeWidth={1.7} />
            </button>
          )}
        </div>

        {/* Scrollable navigation sections */}
        <NavSections collapsed={collapsed} />

        {/* Bottom rail actions — collapse toggle when collapsed */}
        {collapsed && (
          <div className="pt-2 mt-auto border-t border-border-subtle">
            <button
              type="button"
              onClick={toggleCollapsed}
              aria-label="Expand sidebar"
              aria-expanded="false"
              title="Expand sidebar"
              className="flex min-h-9 w-full items-center justify-center rounded-md text-muted hover:bg-sunken hover:text-ink transition-colors cursor-pointer"
            >
              <PanelLeftOpen size={17} strokeWidth={1.7} />
            </button>
          </div>
        )}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className="fixed inset-0 bg-overlay backdrop-blur-sm animate-overlay-in"
            onClick={onClose}
            aria-hidden="true"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
            className="brand-rail fixed inset-y-0 left-0 w-[280px] flex flex-col px-4 py-4 shadow-popover animate-drawer-in z-10 border-r text-ink"
          >
            <div className="flex items-center justify-between pb-3 mb-2 border-b border-border-subtle">
              <Link to="/" onClick={onClose} aria-label="SoundThesis Capital home">
                <BrandLogo height={24} />
              </Link>
              <button
                ref={closeButtonRef}
                onClick={onClose}
                className="p-2 min-h-11 min-w-11 flex items-center justify-center rounded-md text-muted hover:text-ink hover:bg-sunken transition-colors"
                aria-label="Close navigation menu"
              >
                <X size={18} strokeWidth={1.7} />
              </button>
            </div>

            <NavSections onClick={onClose} />
          </div>
        </div>
      )}
    </>
  );
};
