import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, Link, useNavigate } from 'react-router-dom';
import { Menu, Search, User, Users, RotateCcw, ChevronDown, LogOut, Save, FileText } from 'lucide-react';
import { navItems } from './navItems';
import { CommandPalette } from './CommandPalette';
import { Avatar } from '../ui/Avatar';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { ThemeToggle } from '../ui/ThemeToggle';
import { useCalculator } from '../../context/CalculatorContext';
import { useAuth } from '../../context/AuthContext';

import { ClientQuickSwitcher } from './ClientQuickSwitcher';

interface TopBarProps {
  onMenuClick: () => void;
  mobileOpen?: boolean;
}

const isEditableTarget = (el: EventTarget | null): boolean => {
  if (!(el instanceof HTMLElement)) return false;
  return Boolean(
    el.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]'),
  );
};

export const TopBar = ({ onMenuClick, mobileOpen }: TopBarProps) => {
  const location = useLocation();
  const navigate = useNavigate();
  const { inputs, resetToDefaults, saveCurrentPlan } =
    useCalculator();
  const { user, organizationName, organizationId, memberships, logout } = useAuth();

  const [paletteOpen, setPaletteOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  const current = navItems.find((item) => item.path === location.pathname);
  const label = current?.label || 'Dashboard';
  const section = current?.section || 'Workspace';

  // Keyboard shortcuts stay out of fields, where their native behaviour wins.
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        if (isEditableTarget(e.target)) return;
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        if (isEditableTarget(e.target)) return;
        e.preventDefault();
        void saveCurrentPlan();
        return;
      }
      if (e.key === '/' && !isEditableTarget(e.target)) {
        e.preventDefault();
        setPaletteOpen(true);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [saveCurrentPlan]);

  // Close the profile menu on outside interaction.
  useEffect(() => {
    if (!menuOpen) return;
    const handlePointer = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener('pointerdown', handlePointer);
    return () => document.removeEventListener('pointerdown', handlePointer);
  }, [menuOpen]);

  const closeMenu = useCallback(() => setMenuOpen(false), []);

  type MenuItem = { label: string; icon: typeof User; run: () => void; shortcut?: string; danger?: boolean };
  const canManageTeam = memberships.some((m) => m.organizationId === organizationId && ['practice_owner', 'practice_admin', 'platform_admin'].includes(m.role));
  const menuGroups: MenuItem[][] = [
    [
      ...(canManageTeam ? [{ label: 'Practice team', icon: Users, run: () => navigate('/team') }] : []),
      { label: 'Client profile', icon: User, run: () => navigate('/master-plan') },
      { label: 'Wealth dossier', icon: FileText, run: () => navigate('/dossier') },
      { label: 'Save plan', icon: Save, run: () => saveCurrentPlan(), shortcut: /Mac|iPhone|iPad/.test(navigator.userAgent) ? '⌘S' : 'Ctrl+S' },
    ],
    [
      { label: 'Reset workspace…', icon: RotateCcw, run: () => setShowResetConfirm(true), danger: true },
      { label: 'Sign out', icon: LogOut, run: () => logout() },
    ],
  ];
  const displayName = user?.fullName?.trim() || user?.email?.split('@')[0] || 'Local workspace';

  const handleMenuKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      setMenuOpen(false);
      menuButtonRef.current?.focus();
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const buttons = Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [],
    );
    if (buttons.length === 0) return;
    const idx = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next =
      e.key === 'ArrowDown'
        ? (idx + 1) % buttons.length
        : (idx - 1 + buttons.length) % buttons.length;
    buttons[next]?.focus();
  };

  return (
    <>
      <header className="sticky top-0 z-30 glass-header px-4 sm:px-6 lg:px-10 py-2 text-ink">
        <div className="flex items-center gap-3 max-w-[1440px] mx-auto w-full min-w-0">
          {/* Mobile: hamburger + mark */}
          <div className="flex items-center gap-2 lg:hidden min-w-0 flex-1">
            <button
              onClick={onMenuClick}
              aria-label="Toggle menu"
              aria-expanded={mobileOpen}
              className="p-2 -ml-2 min-h-11 min-w-11 flex items-center justify-center text-muted hover:text-ink rounded-md hover:bg-sunken transition-colors shrink-0"
            >
              <Menu size={18} strokeWidth={1.7} />
            </button>
            <Link to="/" aria-label="SoundThesis Capital home" className="shrink-0 text-ink">
              <span className="inline-flex h-6 min-w-[28px] items-center justify-center font-display text-[13px] font-semibold leading-none tracking-[-0.08em]">
                ST.
              </span>
            </Link>
            <span className="hidden sm:inline text-[13px] font-medium text-ink truncate">{label}</span>
          </div>

          {/* Desktop: breadcrumb */}
          <div className="hidden lg:flex items-center gap-1.5 min-w-0">
            <Link to="/" className="text-xs font-medium text-muted hover:text-ink transition-colors">SoundThesis</Link>
            <span className="text-muted text-xs" aria-hidden="true">/</span>
            <span className="text-xs text-muted font-medium">{section}</span>
            <span className="text-muted text-xs" aria-hidden="true">/</span>
            <span className="text-sm font-semibold text-ink tracking-tight truncate">{label}</span>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5 ml-auto shrink-0 min-w-0">
            {/* Active household switcher */}
            <ClientQuickSwitcher />

            {/* Command palette trigger — quiet search pill */}
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="hidden md:flex items-center gap-2 pl-3 pr-2 py-1.5 min-h-8 w-44 lg:w-48 rounded-lg border border-border bg-surface/80 text-muted hover:text-ink hover:border-border-strong hover:bg-raised transition-colors"
              aria-label="Open search (Command K)"
            >
              <Search size={14} strokeWidth={1.7} className="shrink-0" />
              <span className="text-[13px] flex-1 text-left">Search</span>
              <kbd>⌘K</kbd>
            </button>

            <ThemeToggle variant="icon" className="hidden sm:inline-flex" />

            {/* Profile menu */}
            <div ref={menuRef} className="relative">
              <button
                ref={menuButtonRef}
                type="button"
                onClick={() => setMenuOpen((prev) => !prev)}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                aria-label="Workspace menu"
                className="flex items-center rounded-md transition-colors hover:bg-sunken"
              >
                <Avatar name={user?.fullName || inputs.client.advisor || 'SoundThesis Capital'} id={user?.email || inputs.client.email} size="sm" />
                <ChevronDown
                  size={13}
                  strokeWidth={1.7}
                  className="hidden sm:block text-faint ml-0.5 transition-transform duration-150"
                  style={{ transform: menuOpen ? 'rotate(180deg)' : undefined }}
                />
              </button>

              {menuOpen && (
                <div
                  role="menu"
                  aria-label="Workspace menu"
                  onKeyDown={handleMenuKeyDown}
                  className="absolute right-0 top-full z-50 mt-2 w-[17rem] overflow-hidden rounded-xl border border-border bg-raised shadow-popover"
                >
                  <div className="flex items-center gap-3 px-3.5 pt-3.5 pb-3">
                    <Avatar name={user?.fullName || displayName} id={user?.email} size="md" />
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-semibold leading-tight text-ink">{displayName}</p>
                      {user?.email && <p className="mt-0.5 truncate text-[11.5px] text-muted">{user.email}</p>}
                      <p className="mt-0.5 truncate text-[11.5px] text-faint">{organizationName ?? 'Personal practice'}</p>
                    </div>
                  </div>

                  {menuGroups.map((group, groupIndex) => (
                    <div key={groupIndex} className="border-t border-border-subtle p-1.5">
                      {group.map((item) => (
                        <button
                          key={item.label}
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            closeMenu();
                            item.run();
                          }}
                          className={`flex w-full items-center gap-2.5 rounded-md px-2 py-[7px] text-left text-[13px] transition-colors focus-visible:outline-none ${
                            item.danger
                              ? 'text-negative hover:bg-negative-soft focus-visible:bg-negative-soft'
                              : 'text-ink hover:bg-sunken focus-visible:bg-sunken'
                          }`}
                        >
                          <item.icon size={15} strokeWidth={1.6} className={item.danger ? 'shrink-0' : 'shrink-0 text-muted'} aria-hidden="true" />
                          <span className="flex-1">{item.label}</span>
                          {item.shortcut && <span className="font-mono text-[10.5px] text-faint">{item.shortcut}</span>}
                        </button>
                      ))}
                    </div>
                  ))}

                  <div className="border-t border-border-subtle bg-sunken/50 px-3.5 pt-2.5 pb-3">
                    <p className="mb-1.5 text-[11px] font-medium text-muted">Theme</p>
                    <ThemeToggle variant="segmented" block />
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onRequestReset={() => setShowResetConfirm(true)}
      />

      <ConfirmDialog
        open={showResetConfirm}
        onConfirm={() => {
          resetToDefaults();
          setShowResetConfirm(false);
        }}
        onCancel={() => setShowResetConfirm(false)}
        title="Reset this planning workspace?"
        description="This will clear current inputs and return the workspace to a blank planning state."
        confirmLabel="Reset"
        danger
      />
    </>
  );
};
