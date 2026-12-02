import { createContext, useContext, useEffect, useState, useMemo, useCallback, useRef } from 'react';
import { User, Session } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import { useNavigate } from 'react-router-dom';
import { clearCachedTasks } from '@/hooks/useTasks';

interface UserRole {
  role: 'admin' | 'manager' | 'supervisor' | 'employee';
}

interface AuthContextType {
  user: User | null;
  session: Session | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<{ error: any }>;
  signUp: (email: string, password: string, fullName: string) => Promise<{ error: any }>;
  signOut: () => Promise<void>;
  isAdmin: boolean;
  isManager: boolean;
  isSupervisor: boolean;
  isEmployee: boolean;
  userRole: string | null;
  userRoles: UserRole[];
  getDashboardRoute: (userRole: string | null) => string;
  prefetchDashboard: (role: string) => void;
}

const AuthContext: React.Context<AuthContextType | undefined> =
  ((globalThis as any).__DAG_AUTH_CONTEXT__ as React.Context<AuthContextType | undefined> | undefined) ??
  ((globalThis as any).__DAG_AUTH_CONTEXT__ = createContext<AuthContextType | undefined>(undefined));

export const AuthProvider = ({ children }: { children: React.ReactNode }) => {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [roleLoading, setRoleLoading] = useState(false);
  const [userRole, setUserRole] = useState<string | null>(() => localStorage.getItem('taskvision_user_role'));
  const [userRoles, setUserRoles] = useState<UserRole[]>([]);
  const navigate = useNavigate();

  // Refs to prevent tab-focus / token-refresh events from reloading pages or resetting UI state
  const rolePromiseRef = useRef<Promise<string | null> | null>(null);
  const currentUserIdRef = useRef<string | null>(null);
  const userRoleRef = useRef<string | null>(userRole);

  useEffect(() => {
    userRoleRef.current = userRole;
  }, [userRole]);

  const prefetchDashboard = useCallback((role: string) => {
    switch (role) {
      case 'admin': import('@/pages/Dashboard'); break;
      case 'manager': import('@/pages/dashboards/ManagerDashboard'); break;
      case 'supervisor': import('@/pages/dashboards/SupervisorDashboard'); break;
      case 'employee': import('@/pages/dashboards/EmployeeDashboard'); break;
    }
  }, []);

  const checkUserRole = useCallback(async (userId: string, email?: string, silent = false): Promise<string | null> => {
    if (rolePromiseRef.current) return rolePromiseRef.current;

    // Never flip roleLoading to true if we already have a role cached or silent refresh is requested
    const shouldShowLoading = !silent && !userRoleRef.current;
    if (shouldShowLoading) {
      setRoleLoading(true);
    }

    const fetchRole = (async () => {
      try {
        const { data, error } = await supabase
          .from('user_roles')
          .select('role')
          .eq('user_id', userId);

        if (!error && data && data.length > 0) {
          const roles = data as UserRole[];
          setUserRoles(roles);

          const rolesList = roles.map(r => r.role);
          let primaryRole: string | null = null;

          if (rolesList.includes('admin')) primaryRole = 'admin';
          else if (rolesList.includes('manager')) primaryRole = 'manager';
          else if (rolesList.includes('supervisor')) primaryRole = 'supervisor';
          else if (rolesList.includes('employee')) primaryRole = 'employee';

          if (primaryRole) {
            if (primaryRole !== userRoleRef.current) {
              setUserRole(primaryRole);
            }
            userRoleRef.current = primaryRole;
            localStorage.setItem('taskvision_user_role', primaryRole);

            if (email) {
              const roleMap = JSON.parse(localStorage.getItem('taskvision_role_hints') || '{}');
              roleMap[email.toLowerCase()] = primaryRole;
              localStorage.setItem('taskvision_role_hints', JSON.stringify(roleMap));
            }
          }
          return primaryRole;
        } else {
          const { count } = await supabase
            .from('user_roles')
            .select('*', { count: 'exact', head: true });

          if (count === 0) {
            const { error: insertError } = await supabase
              .from('user_roles')
              .insert([{ user_id: userId, role: 'admin' }]);

            if (!insertError) {
              setUserRole('admin');
              userRoleRef.current = 'admin';
              setUserRoles([{ role: 'admin' }]);
              localStorage.setItem('taskvision_user_role', 'admin');
              return 'admin';
            }
          }
          return userRoleRef.current;
        }
      } catch (error) {
        console.error('Error in checkUserRole:', error);
        return userRoleRef.current;
      } finally {
        rolePromiseRef.current = null;
        if (shouldShowLoading) {
          setRoleLoading(false);
        }
      }
    })();

    rolePromiseRef.current = fetchRole;
    return fetchRole;
  }, []);

  useEffect(() => {
    // Check for existing session once on initial mount
    supabase.auth.getSession().then(async ({ data: { session: initialSession } }) => {
      const currentUser = initialSession?.user ?? null;
      currentUserIdRef.current = currentUser?.id ?? null;
      setSession(initialSession);
      setUser(currentUser);

      if (currentUser) {
        if (userRoleRef.current) {
          // Role is already cached locally — unblock rendering immediately and refresh role silently
          void checkUserRole(currentUser.id, currentUser.email, true);
        } else {
          await checkUserRole(currentUser.id, currentUser.email, false);
        }
      }
      setLoading(false);
    });

    // Listen to auth changes WITHOUT refreshing pages on tab focus / token refresh for the same user
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      async (event, nextSession) => {
        const nextUser = nextSession?.user ?? null;
        const nextUserId = nextUser?.id ?? null;

        if (event === 'SIGNED_OUT' || !nextUser) {
          currentUserIdRef.current = null;
          userRoleRef.current = null;
          setSession(null);
          setUser(null);
          setUserRole(null);
          setUserRoles([]);
          localStorage.removeItem('taskvision_user_role');
          clearCachedTasks();
          return;
        }

        // Same user returning from another browser tab / app or silent token refresh:
        // Keep the existing `user` reference and DO NOT re-trigger loading spinners or page reloads!
        if (currentUserIdRef.current === nextUserId) {
          setSession((prev) =>
            prev?.access_token === nextSession?.access_token ? prev : nextSession,
          );
          if (!userRoleRef.current) {
            void checkUserRole(nextUser.id, nextUser.email, true);
          }
          return;
        }

        // Genuine new user sign-in
        currentUserIdRef.current = nextUserId;
        setSession(nextSession);
        setUser(nextUser);
        void checkUserRole(nextUser.id, nextUser.email, Boolean(userRoleRef.current));
      },
    );

    return () => subscription.unsubscribe();
  }, [checkUserRole]);

  const getDashboardRoute = useCallback((role: string | null): string => {
    switch (role) {
      case 'admin': return '/dashboard/admin';
      case 'manager': return '/dashboard/manager';
      case 'supervisor': return '/dashboard/supervisor';
      case 'employee': return '/dashboard/employee';
      default: return '/dashboard';
    }
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    const roleHints = JSON.parse(localStorage.getItem('taskvision_role_hints') || '{}');
    const hintedRole = roleHints[email.toLowerCase()];
    if (hintedRole) {
      prefetchDashboard(hintedRole);
    }

    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (!error && data.user) {
      currentUserIdRef.current = data.user.id;
      const savedRedirect = sessionStorage.getItem('taskvision_post_login_redirect');
      const validRedirect =
        savedRedirect && savedRedirect.startsWith('/') && !savedRedirect.startsWith('/auth')
          ? savedRedirect
          : null;

      if (validRedirect) {
        sessionStorage.removeItem('taskvision_post_login_redirect');
        navigate(validRedirect, { replace: true });
        void checkUserRole(data.user.id, email, true);
      } else if (hintedRole) {
        userRoleRef.current = hintedRole;
        setUserRole(hintedRole);
        navigate(getDashboardRoute(hintedRole), { replace: true });
        void checkUserRole(data.user.id, email, true);
      } else {
        const role = await checkUserRole(data.user.id, email);
        navigate(getDashboardRoute(role), { replace: true });
      }
    }

    return { error };
  }, [navigate, getDashboardRoute, prefetchDashboard, checkUserRole]);

  const signUp = useCallback(async (email: string, password: string, fullName: string) => {
    return await supabase.auth.signUp({
      email,
      password,
      options: {
        data: { full_name: fullName },
      },
    });
  }, []);

  const signOut = useCallback(async () => {
    currentUserIdRef.current = null;
    userRoleRef.current = null;
    setUser(null);
    setSession(null);
    setUserRole(null);
    setUserRoles([]);
    localStorage.removeItem('taskvision_user_role');
    clearCachedTasks();
    navigate('/auth', { replace: true });

    supabase.auth.signOut().catch(console.error);
  }, [navigate]);

  const isAdmin = useMemo(() => userRole === 'admin', [userRole]);
  const isManager = useMemo(() => userRole === 'manager', [userRole]);
  const isSupervisor = useMemo(() => userRole === 'supervisor', [userRole]);
  const isEmployee = useMemo(() => userRole === 'employee', [userRole]);

  const contextValue = useMemo(() => ({
    user,
    session,
    loading: loading || roleLoading,
    signIn,
    signUp,
    signOut,
    isAdmin,
    isManager,
    isSupervisor,
    isEmployee,
    userRole,
    userRoles,
    getDashboardRoute,
    prefetchDashboard,
  }), [
    user, session, loading, roleLoading, isAdmin, isManager,
    isSupervisor, isEmployee, userRole, userRoles, prefetchDashboard, signIn, signUp, signOut, getDashboardRoute,
  ]);

  return (
    <AuthContext.Provider value={contextValue}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
