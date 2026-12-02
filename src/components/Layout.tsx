import React, { ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { flushSync } from 'react-dom';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useTheme } from 'next-themes';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/contexts/AuthContext';
import { usePermissions } from '@/contexts/PermissionContext';
import { useTour } from '@/contexts/TourContext';
import { prefetchTasks } from '@/hooks/useTasks';
import { Button } from '@/components/ui/button';
import { MaterialIcon } from '@/components/ui/material-icon';
import { BrandLogo } from '@/components/BrandLogo';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

interface LayoutProps {
  children: ReactNode;
}

interface NavItem {
  path: string;
  icon: string;
  label: string;
  shortLabel?: string;
  section: 'Workspace' | 'Operations' | 'Administration';
  resource: Parameters<ReturnType<typeof usePermissions>['hasAccess']>[0] | null;
}

const BrandMark = ({ compact = false }: { compact?: boolean }) => (
  <BrandLogo variant="horizontal" compact={compact} />
);

const Layout = ({ children }: LayoutProps) => {
  const { signOut, user, isAdmin, isManager, isSupervisor, isEmployee } = useAuth();
  const { canEdit, hasAccess } = usePermissions();
  const { startTour } = useTour();
  const { theme, resolvedTheme, setTheme } = useTheme();
  const queryClient = useQueryClient();
  const location = useLocation();
  const navigate = useNavigate();

  const isDark = (resolvedTheme ?? theme) === 'dark';

  const handleToggleTheme = useCallback(() => {
    const nextTheme = isDark ? 'light' : 'dark';
    const root = document.documentElement;
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const applyTheme = () => {
      root.classList.toggle('dark', nextTheme === 'dark');
      flushSync(() => {
        setTheme(nextTheme);
      });
    };

    const startViewTransition = (document as any).startViewTransition?.bind(document);
    if (startViewTransition && !prefersReducedMotion) {
      root.dataset.themeDirection = nextTheme === 'dark' ? 'to-dark' : 'to-light';
      try {
        const transition = startViewTransition(applyTheme);
        transition.finished
          .catch(() => {})
          .finally(() => {
            delete root.dataset.themeDirection;
          });
        return;
      } catch {
        delete root.dataset.themeDirection;
      }
    }

    // Smooth CSS fallback when View Transitions are unavailable
    root.classList.add('theme-transitioning');
    applyTheme();
    window.setTimeout(() => {
      root.classList.remove('theme-transitioning');
    }, 460);
  }, [isDark, setTheme]);

  const [isCollapsed, setIsCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [quickSearchOpen, setQuickSearchOpen] = useState(false);
  const [quickSearchQuery, setQuickSearchQuery] = useState('');

  const getDashboardRoute = () => {
    if (isAdmin) return '/dashboard/admin';
    if (isManager) return '/dashboard/manager';
    if (isSupervisor) return '/dashboard/supervisor';
    if (isEmployee) return '/dashboard/employee';
    return '/dashboard';
  };

  const navItems = useMemo<NavItem[]>(() => {
    const allItems: NavItem[] = [
      { path: getDashboardRoute(), icon: 'space_dashboard', label: 'Dashboard', shortLabel: 'Home', section: 'Workspace', resource: 'dashboard' },
      { path: '/tasks', icon: 'task_alt', label: 'Tasks', shortLabel: 'Tasks', section: 'Workspace', resource: 'tasks' },
      { path: '/jobs', icon: 'work', label: 'Jobs', shortLabel: 'Jobs', section: 'Workspace', resource: 'jobs' },
      { path: '/chat', icon: 'forum', label: 'Team Chat', shortLabel: 'Chat', section: 'Workspace', resource: 'chat' },
      { path: '/petty-cash', icon: 'account_balance_wallet', label: 'Petty Cash', shortLabel: 'Cash', section: 'Operations', resource: 'petty_cash' },
      { path: '/inventory', icon: 'inventory_2', label: 'Inventory', shortLabel: 'Stock', section: 'Operations', resource: 'inventory' },
      { path: '/invoices', icon: 'receipt_long', label: 'Invoices', shortLabel: 'Invoices', section: 'Operations', resource: 'invoices' },
      { path: '/geofences', icon: 'location_on', label: 'Geofences', shortLabel: 'Map', section: 'Operations', resource: 'geofences' },
      { path: '/reports', icon: 'bar_chart', label: 'Reports', shortLabel: 'Reports', section: 'Operations', resource: 'reports' },
      { path: '/admin-job-report', icon: 'assignment', label: 'Job Report', shortLabel: 'Job Rpt', section: 'Operations', resource: 'job_report' },
      { path: '/team', icon: 'groups', label: 'Team Management', shortLabel: 'Teams', section: 'Administration', resource: 'team' },
      { path: '/users', icon: 'manage_accounts', label: 'Users', shortLabel: 'Users', section: 'Administration', resource: 'users' },
      { path: '/permissions', icon: 'admin_panel_settings', label: 'Permissions', shortLabel: 'Access', section: 'Administration', resource: 'permissions' },
    ];

    return allItems.filter((item) => {
      if (item.resource === 'dashboard' || item.resource === null) return true;
      return hasAccess(item.resource);
    });
  }, [isAdmin, isManager, isSupervisor, isEmployee, hasAccess]);

  const groupedNavItems = useMemo(() => {
    const sections: Array<{ title: NavItem['section']; items: NavItem[] }> = [
      { title: 'Workspace', items: [] },
      { title: 'Operations', items: [] },
      { title: 'Administration', items: [] },
    ];
    navItems.forEach((item) => {
      const group = sections.find((s) => s.title === item.section);
      if (group) group.items.push(item);
    });
    return sections.filter((s) => s.items.length > 0);
  }, [navItems]);

  const mobileBottomItems = useMemo(() => navItems.slice(0, 4), [navItems]);

  const activeNavItem = useMemo(() => {
    return (
      navItems.find((item) => location.pathname === item.path) ||
      navItems.find((item) => item.path.startsWith('/dashboard') && location.pathname.startsWith('/dashboard')) ||
      null
    );
  }, [navItems, location.pathname]);

  const filteredQuickItems = useMemo(() => {
    const q = quickSearchQuery.trim().toLowerCase();
    if (!q) return navItems;
    return navItems.filter(
      (item) => item.label.toLowerCase().includes(q) || item.section.toLowerCase().includes(q),
    );
  }, [navItems, quickSearchQuery]);

  // Keyboard shortcut Ctrl+K / Cmd+K for quick Google-style navigation search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setQuickSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Background idle prefetch for Tasks route + task records so /tasks opens with zero delay
  useEffect(() => {
    if (!user?.id || !hasAccess('tasks') || location.pathname === '/tasks') return;

    const warmTasks = () => {
      void import('@/pages/Tasks');
      prefetchTasks(queryClient, user.id);
    };

    const win = window as any;
    if (typeof win.requestIdleCallback === 'function') {
      const idleId = win.requestIdleCallback(warmTasks, { timeout: 1200 });
      return () => win.cancelIdleCallback?.(idleId);
    }

    const timer = window.setTimeout(warmTasks, 350);
    return () => window.clearTimeout(timer);
  }, [user?.id, hasAccess, location.pathname, queryClient]);

  const prefetchRoute = (path: string) => {
    switch (path) {
      case '/dashboard/admin':
      case '/dashboard': import('@/pages/Dashboard'); break;
      case '/dashboard/manager': import('@/pages/dashboards/ManagerDashboard'); break;
      case '/dashboard/supervisor': import('@/pages/dashboards/SupervisorDashboard'); break;
      case '/dashboard/employee': import('@/pages/dashboards/EmployeeDashboard'); break;
      case '/jobs': import('@/pages/Jobs'); break;
      case '/tasks':
        import('@/pages/Tasks');
        prefetchTasks(queryClient, user?.id);
        break;
      case '/team': import('@/pages/AdminTeamManagement'); break;
      case '/chat': import('@/pages/Chat'); break;
      case '/petty-cash': import('@/pages/PettyCash'); break;
      case '/inventory': import('@/pages/Inventory'); break;
      case '/geofences': import('@/pages/Geofences'); break;
      case '/users': import('@/pages/UserManagement'); break;
      case '/reports': import('@/pages/Reports'); break;
      case '/admin-job-report': import('@/pages/AdminJobReport'); break;
      case '/invoices': import('@/pages/Invoices'); break;
      case '/permissions': import('@/pages/PermissionManagement'); break;
    }
  };

  const handleSignOut = async () => {
    setMobileMenuOpen(false);
    await signOut();
    navigate('/auth');
  };

  const userDisplayName =
    user?.user_metadata?.full_name ||
    user?.user_metadata?.name ||
    user?.email?.split('@')[0] ||
    'User';
  const userInitial = (userDisplayName.charAt(0) || 'U').toUpperCase();
  const roleLabel = isAdmin ? 'Admin' : isManager ? 'Manager' : isSupervisor ? 'Supervisor' : isEmployee ? 'Employee' : null;
  const roleVariant = isAdmin ? 'destructive' : isManager ? 'success' : isSupervisor ? 'warning' : 'default';

  const isRouteActive = (itemPath: string) => {
    if (itemPath.startsWith('/dashboard') && location.pathname.startsWith('/dashboard')) {
      return true;
    }
    return location.pathname === itemPath;
  };

  const renderNavSections = (collapsed: boolean, onSelectItem?: () => void) => (
    <div className="flex flex-col h-full">
      <nav className="flex-1 overflow-y-auto custom-scrollbar px-3 py-3 space-y-5">
        {groupedNavItems.map((group, groupIdx) => (
          <div key={group.title} className="space-y-1">
            {!collapsed ? (
              <div className="px-4 pb-1 pt-0.5 text-[11px] font-display font-semibold uppercase tracking-wider text-muted-foreground/80">
                {group.title}
              </div>
            ) : (
              groupIdx > 0 && <div className="mx-3 my-2 h-px bg-border/70" />
            )}

            {group.items.map((item) => {
              const active = isRouteActive(item.path);
              const linkEl = (
                <Link
                  key={item.path}
                  to={item.path}
                  onClick={onSelectItem}
                  onMouseEnter={() => prefetchRoute(item.path)}
                  onPointerDown={() => prefetchRoute(item.path)}
                  className={cn(
                    'group flex items-center rounded-full transition-all duration-200 select-none',
                    collapsed
                      ? 'justify-center h-11 w-14 mx-auto'
                      : 'gap-3.5 h-11 px-4 text-[15px]',
                    active
                      ? 'bg-primary-container text-primary-on-container font-semibold'
                      : 'text-sidebar-foreground hover:bg-surface-container font-medium',
                  )}
                >
                  <MaterialIcon
                    name={item.icon}
                    filled={active}
                    size={22}
                    className={cn(
                      'transition-transform duration-200 group-hover:scale-105',
                      active ? 'text-primary dark:text-primary-on-container' : 'text-muted-foreground group-hover:text-foreground',
                    )}
                  />
                  {!collapsed && <span className="truncate">{item.label}</span>}
                </Link>
              );

              if (collapsed) {
                return (
                  <Tooltip key={item.path}>
                    <TooltipTrigger asChild>{linkEl}</TooltipTrigger>
                    <TooltipContent side="right" className="rounded-xl font-medium">
                      {item.label}
                    </TooltipContent>
                  </Tooltip>
                );
              }

              return linkEl;
            })}
          </div>
        ))}
      </nav>

      {/* Bottom Account Card inside Sidebar / Drawer */}
      <div className="p-3 border-t border-sidebar-border/80 space-y-2">
        {!collapsed ? (
          <div className="flex items-center gap-3 p-2.5 rounded-2xl bg-surface-container/80">
            <Avatar className="h-10 w-10 shrink-0 ring-2 ring-primary/15">
              <AvatarFallback className="bg-primary text-primary-foreground font-display font-semibold text-sm">
                {userInitial}
              </AvatarFallback>
            </Avatar>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-foreground truncate">{userDisplayName}</p>
              <p className="text-xs text-muted-foreground truncate">{user?.email}</p>
              {roleLabel && (
                <Badge variant={roleVariant} className="mt-1 text-[11px] px-2 py-0">
                  {roleLabel}
                </Badge>
              )}
            </div>
          </div>
        ) : (
          <Tooltip>
            <TooltipTrigger asChild>
              <div className="flex justify-center py-1">
                <Avatar className="h-10 w-10 ring-2 ring-primary/15">
                  <AvatarFallback className="bg-primary text-primary-foreground font-display font-semibold text-sm">
                    {userInitial}
                  </AvatarFallback>
                </Avatar>
              </div>
            </TooltipTrigger>
            <TooltipContent side="right" className="rounded-xl">
              <p className="font-semibold">{userDisplayName}</p>
              <p className="text-xs text-muted-foreground">{user?.email}</p>
            </TooltipContent>
          </Tooltip>
        )}

        <Button
          onClick={() => {
            setMobileMenuOpen(false);
            startTour();
          }}
          variant="ghost"
          className={cn(
            'w-full h-10 text-sm text-primary hover:text-primary hover:bg-primary-container/60 font-medium',
            collapsed ? 'px-0 justify-center' : 'justify-start px-4',
          )}
          title={collapsed ? 'Interactive System Tour' : undefined}
        >
          <MaterialIcon name="play_circle" filled size={20} />
          {!collapsed && <span>Guided System Tour</span>}
        </Button>

        <Button
          onClick={handleSignOut}
          variant="ghost"
          className={cn(
            'w-full h-10 text-sm text-muted-foreground hover:text-destructive hover:bg-destructive-light/70',
            collapsed ? 'px-0 justify-center' : 'justify-start px-4',
          )}
          title={collapsed ? 'Sign Out' : undefined}
        >
          <MaterialIcon name="logout" size={20} />
          {!collapsed && <span>Sign Out</span>}
        </Button>
      </div>
    </div>
  );

  const currentResource = useMemo(() => {
    const path = location.pathname;
    if (path.startsWith('/dashboard')) return 'dashboard' as const;
    if (path.startsWith('/tasks')) return 'tasks' as const;
    if (path.startsWith('/jobs')) return 'jobs' as const;
    if (path.startsWith('/team')) return 'team' as const;
    if (path.startsWith('/chat')) return 'chat' as const;
    if (path.startsWith('/petty-cash')) return 'petty_cash' as const;
    if (path.startsWith('/locations')) return 'locations' as const;
    if (path.startsWith('/inventory')) return 'inventory' as const;
    if (path.startsWith('/geofences')) return 'geofences' as const;
    if (path.startsWith('/users')) return 'users' as const;
    if (path.startsWith('/reports')) return 'reports' as const;
    if (path.startsWith('/admin-job-report')) return 'reports' as const;
    if (path.startsWith('/invoices')) return 'invoices' as const;
    if (path.startsWith('/permissions')) return 'permissions' as const;
    return null;
  }, [location.pathname]);

  const isViewOnlyBanner = currentResource && hasAccess(currentResource) && !canEdit(currentResource);

  return (
    <div className="flex flex-col h-[100dvh] bg-background overflow-hidden">
      {/* ─── GOOGLE WORKSPACE TOP APP BAR (Desktop & Mobile) ─── */}
      <header
        data-tour="top-bar"
        className="sticky top-0 z-40 w-full bg-background/95 backdrop-blur-md border-b border-border/70 shrink-0"
        style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}
      >
        <div className="flex h-16 items-center justify-between gap-2 sm:gap-4 px-3 sm:px-5">
          {/* Left: Menu trigger + Brand + Page breadcrumb */}
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            {/* Desktop rail toggle */}
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setIsCollapsed((prev) => !prev)}
              className="hidden md:inline-flex h-10 w-10 rounded-full text-muted-foreground hover:text-foreground"
              aria-label="Toggle navigation drawer"
            >
              <MaterialIcon name="menu" size={23} />
            </Button>

            {/* Mobile drawer trigger */}
            <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
              <SheetTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="md:hidden h-9 w-9 rounded-full text-muted-foreground hover:text-foreground shrink-0"
                  aria-label="Open menu"
                >
                  <MaterialIcon name="menu" size={23} />
                </Button>
              </SheetTrigger>
              <SheetContent side="left" className="p-0 flex flex-col">
                <SheetHeader className="px-5 py-4 border-b border-border/70">
                  <SheetTitle className="sr-only">Navigation Menu</SheetTitle>
                  <BrandMark />
                </SheetHeader>
                <div className="flex-1 min-h-0">
                  {renderNavSections(false, () => setMobileMenuOpen(false))}
                </div>
              </SheetContent>
            </Sheet>

            <Link to={getDashboardRoute()} className="flex items-center min-w-0">
              <BrandMark />
            </Link>

            {activeNavItem && (
              <div className="hidden xl:flex items-center gap-2 pl-3 ml-1 border-l border-border/80">
                <MaterialIcon name={activeNavItem.icon} size={18} className="text-primary" filled />
                <span className="font-display text-sm font-semibold text-foreground">
                  {activeNavItem.label}
                </span>
              </div>
            )}
          </div>

          {/* Center: Google-style Quick Search Pill */}
          <div className="hidden md:flex flex-1 max-w-md mx-2" data-tour="quick-search">
            <button
              type="button"
              onClick={() => setQuickSearchOpen(true)}
              className="flex w-full items-center gap-3 h-11 rounded-full bg-surface-container hover:bg-surface-high/70 border border-transparent hover:border-border/80 px-4 text-sm text-muted-foreground transition-all text-left"
            >
              <MaterialIcon name="search" size={20} className="text-muted-foreground" />
              <span className="flex-1 truncate">Jump to workspace module...</span>
              <kbd className="hidden lg:inline-flex items-center rounded-md border border-border bg-card px-2 py-0.5 font-mono text-[11px] font-medium text-muted-foreground">
                Ctrl K
              </kbd>
            </button>
          </div>

          {/* Right: Tour Launch Pill, Quick Search (mobile), Theme Toggle, Account Menu */}
          <div className="flex items-center gap-1 sm:gap-2 shrink-0" data-tour="header-actions">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="accent"
                  size="sm"
                  onClick={() => startTour()}
                  aria-label="Start System Tour"
                  className="h-9 sm:h-10 w-9 sm:w-auto px-0 sm:px-4 rounded-full font-display font-semibold text-xs sm:text-sm gap-1.5 border border-primary/20 shadow-sm hover:shadow"
                >
                  <MaterialIcon name="play_circle" filled size={20} className="text-primary" />
                  <span className="hidden sm:inline">Tour</span>
                </Button>
              </TooltipTrigger>
              <TooltipContent className="rounded-xl">
                Start fullscreen interactive system tour with voice guide &amp; subtitles
              </TooltipContent>
            </Tooltip>

            <Button
              variant="ghost"
              size="icon"
              onClick={() => setQuickSearchOpen(true)}
              className="md:hidden h-9 w-9 rounded-full text-muted-foreground shrink-0"
              aria-label="Quick navigation search"
            >
              <MaterialIcon name="search" size={21} />
            </Button>

            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  role="switch"
                  aria-checked={isDark}
                  onClick={handleToggleTheme}
                  className={cn(
                    'relative inline-flex h-8 w-[52px] sm:h-9 sm:w-[62px] shrink-0 items-center rounded-full p-1 border transition-colors duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40',
                    isDark
                      ? 'bg-slate-800/90 border-slate-600/80 shadow-inner'
                      : 'bg-sky-100/90 border-sky-200/90 shadow-inner',
                  )}
                  aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
                >
                  {/* Background Track Icons */}
                  <span className="pointer-events-none flex w-full items-center justify-between px-1 sm:px-1.5">
                    <MaterialIcon
                      name="light_mode"
                      size={14}
                      className={cn(
                        'transition-opacity duration-300',
                        isDark ? 'text-amber-300/60 opacity-75' : 'opacity-0',
                      )}
                    />
                    <MaterialIcon
                      name="dark_mode"
                      size={14}
                      className={cn(
                        'transition-opacity duration-300',
                        isDark ? 'opacity-0' : 'text-slate-500/75 opacity-80',
                      )}
                    />
                  </span>

                  {/* Gliding Animated Thumb */}
                  <span
                    className={cn(
                      'pointer-events-none absolute left-1 top-1 flex h-6 w-6 sm:h-7 sm:w-7 items-center justify-center rounded-full shadow-md transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]',
                      isDark
                        ? 'translate-x-[20px] sm:translate-x-[26px] bg-[#1C86BE] text-white rotate-0'
                        : 'translate-x-0 bg-white text-amber-500 -rotate-90',
                    )}
                  >
                    <MaterialIcon
                      name={isDark ? 'dark_mode' : 'light_mode'}
                      filled
                      size={15}
                    />
                  </span>
                </button>
              </TooltipTrigger>
              <TooltipContent className="rounded-xl">
                {isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              </TooltipContent>
            </Tooltip>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="flex items-center gap-2 rounded-full p-0.5 sm:p-1 sm:pr-3 hover:bg-surface-container transition-colors focus:outline-none focus:ring-2 focus:ring-primary/30 shrink-0"
                  aria-label="Account menu"
                >
                  <Avatar className="h-8 w-8 sm:h-9 sm:w-9 ring-2 ring-primary/20">
                    <AvatarFallback className="bg-primary text-primary-foreground font-display font-semibold text-sm">
                      {userInitial}
                    </AvatarFallback>
                  </Avatar>
                  <div className="hidden sm:flex flex-col items-start leading-tight max-w-[140px]">
                    <span className="text-xs font-semibold text-foreground truncate max-w-full">
                      {userDisplayName}
                    </span>
                    {roleLabel && (
                      <span className="text-[11px] text-muted-foreground">{roleLabel}</span>
                    )}
                  </div>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64 rounded-2xl p-2 shadow-xl">
                <DropdownMenuLabel className="font-normal p-2.5">
                  <div className="flex items-center gap-3">
                    <Avatar className="h-10 w-10">
                      <AvatarFallback className="bg-primary text-primary-foreground font-display font-semibold">
                        {userInitial}
                      </AvatarFallback>
                    </Avatar>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-foreground truncate">{userDisplayName}</p>
                      <p className="text-xs text-muted-foreground truncate">{user?.email}</p>
                      {roleLabel && (
                        <Badge variant={roleVariant} className="mt-1 text-[11px] px-2 py-0">
                          {roleLabel}
                        </Badge>
                      )}
                    </div>
                  </div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={() => navigate(getDashboardRoute())}
                  className="rounded-xl cursor-pointer py-2.5 gap-2.5"
                >
                  <MaterialIcon name="space_dashboard" size={19} className="text-muted-foreground" />
                  <span>My Dashboard</span>
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => startTour()}
                  className="rounded-xl cursor-pointer py-2.5 gap-2.5 text-primary focus:text-primary"
                >
                  <MaterialIcon name="play_circle" filled size={19} className="text-primary" />
                  <span>Start System Tour</span>
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={handleToggleTheme}
                  className="rounded-xl cursor-pointer py-2.5 gap-2.5"
                >
                  <MaterialIcon name={isDark ? 'light_mode' : 'dark_mode'} size={19} className="text-muted-foreground" />
                  <span>{isDark ? 'Light Theme' : 'Dark Theme'}</span>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={handleSignOut}
                  className="rounded-xl cursor-pointer py-2.5 gap-2.5 text-destructive focus:text-destructive focus:bg-destructive-light/70"
                >
                  <MaterialIcon name="logout" size={19} />
                  <span>Sign Out</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </header>

      {/* ─── BODY SHELL: Desktop Navigation Rail + Main Content ─── */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* Desktop Collapsible Google Drawer / Rail */}
        <aside
          data-tour="sidebar-nav"
          className={cn(
            'hidden md:flex flex-col bg-sidebar border-r border-sidebar-border/70 flex-shrink-0 transition-[width] duration-300 ease-out overflow-hidden',
            isCollapsed ? 'w-[78px]' : 'w-[264px]',
          )}
        >
          {renderNavSections(isCollapsed)}
        </aside>

        {/* Floating PWA Install anchor */}
        <div id="pwa-install-anchor" className="hidden md:block pwa-floating" />

        {/* Main Workspace Canvas */}
        <main data-tour="main-workspace" className="flex-1 min-w-0 overflow-x-hidden overflow-y-auto custom-scrollbar">
          <div
            className="mx-auto w-full max-w-[1680px] px-3 sm:px-6 lg:px-8 pt-4 sm:pt-6 pb-24 md:pb-10 animate-fade-in"
          >
            {isViewOnlyBanner && (
              <div className="mb-5 rounded-2xl border border-amber-300/70 bg-warning-light px-4 py-3 text-amber-950 dark:text-amber-100 flex items-center gap-3 text-sm shadow-sm">
                <MaterialIcon name="visibility" size={20} className="text-amber-700 dark:text-amber-300" />
                <div className="flex flex-wrap items-center gap-x-2">
                  <span className="font-display font-semibold">View Only Access</span>
                  <span className="text-amber-800 dark:text-amber-200/80">
                    You can browse this page, but editing actions are disabled.
                  </span>
                </div>
              </div>
            )}
            {children}
          </div>
        </main>
      </div>

      {/* ─── MOBILE MATERIAL 3 BOTTOM NAVIGATION BAR ─── */}
      <nav
        data-tour="mobile-nav"
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-card/95 backdrop-blur-md border-t border-border/80 shadow-[0_-2px_12px_rgba(0,0,0,0.06)]"
        style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
      >
        <div className="grid grid-cols-5 h-[68px] items-center px-1">
          {mobileBottomItems.map((item) => {
            const active = isRouteActive(item.path);
            return (
              <Link
                key={item.path}
                to={item.path}
                onMouseEnter={() => prefetchRoute(item.path)}
                className="flex flex-col items-center justify-center gap-1 py-1.5 text-center"
              >
                <span
                  className={cn(
                    'inline-flex h-8 w-14 items-center justify-center rounded-full transition-colors duration-200',
                    active ? 'bg-primary-container text-primary-on-container' : 'text-muted-foreground',
                  )}
                >
                  <MaterialIcon
                    name={item.icon}
                    filled={active}
                    size={22}
                    className={active ? 'text-primary dark:text-primary-on-container' : ''}
                  />
                </span>
                <span
                  className={cn(
                    'text-[11px] leading-none truncate max-w-full px-1',
                    active ? 'font-semibold text-foreground' : 'font-medium text-muted-foreground',
                  )}
                >
                  {item.shortLabel || item.label}
                </span>
              </Link>
            );
          })}

          {/* More button opening full drawer */}
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className="flex flex-col items-center justify-center gap-1 py-1.5 text-center"
          >
            <span className="inline-flex h-8 w-14 items-center justify-center rounded-full text-muted-foreground hover:bg-surface-container transition-colors">
              <MaterialIcon name="apps" size={22} />
            </span>
            <span className="text-[11px] leading-none font-medium text-muted-foreground">
              More
            </span>
          </button>
        </div>
      </nav>

      {/* ─── GOOGLE QUICK NAVIGATION SEARCH DIALOG (Ctrl+K) ─── */}
      <Dialog open={quickSearchOpen} onOpenChange={(open) => { setQuickSearchOpen(open); if (!open) setQuickSearchQuery(''); }}>
        <DialogContent className="sm:max-w-lg p-0 overflow-hidden gap-0">
          <DialogHeader className="sr-only">
            <DialogTitle>Quick Navigation</DialogTitle>
          </DialogHeader>
          <div className="flex items-center gap-3 px-4 py-3 border-b border-border/80">
            <MaterialIcon name="search" size={22} className="text-primary" />
            <Input
              autoFocus
              value={quickSearchQuery}
              onChange={(e) => setQuickSearchQuery(e.target.value)}
              placeholder="Search pages (Tasks, Jobs, Invoices, Reports...)"
              className="border-0 shadow-none focus-visible:ring-0 px-0 h-10 text-base bg-transparent"
            />
          </div>
          <div className="max-h-[340px] overflow-y-auto p-2 space-y-1">
            {filteredQuickItems.length === 0 ? (
              <div className="py-10 text-center text-sm text-muted-foreground">
                No matching workspace modules found.
              </div>
            ) : (
              filteredQuickItems.map((item) => {
                const active = isRouteActive(item.path);
                return (
                  <button
                    key={item.path}
                    type="button"
                    onClick={() => {
                      setQuickSearchOpen(false);
                      setQuickSearchQuery('');
                      navigate(item.path);
                    }}
                    className={cn(
                      'w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl text-left transition-colors',
                      active
                        ? 'bg-primary-container text-primary-on-container font-semibold'
                        : 'hover:bg-surface-container text-foreground',
                    )}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <MaterialIcon
                        name={item.icon}
                        filled={active}
                        size={21}
                        className={active ? 'text-primary' : 'text-muted-foreground'}
                      />
                      <span className="text-sm truncate">{item.label}</span>
                    </div>
                    <span className="text-xs text-muted-foreground shrink-0">{item.section}</span>
                  </button>
                );
              })
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default Layout;
