import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from './AuthContext';
import { useNavigate } from 'react-router-dom';

export type ResourceType = 
  | 'dashboard'
  | 'tasks'
  | 'jobs'
  | 'chat'
  | 'petty_cash'
  | 'locations'
  | 'inventory'
  | 'geofences'
  | 'users'
  | 'reports'
  | 'permissions'
  | 'employee_tracking'
  | 'meet'
  | 'team'
  | 'index'
  | 'invoices'
  | 'job_report';

// Permission Types:
// - 'no_access': User cannot access the page at all - will see "No Access" message
// - 'view_only': User can view everything but cannot make any changes
// - 'edit_only': User can both view and edit (create, update, delete)
export type PermissionType = 'view_only' | 'edit_only' | 'no_access';

export type UserRole = 'admin' | 'manager' | 'supervisor' | 'employee';

interface Permission {
  resource: ResourceType;
  permission: PermissionType;
}

interface PermissionContextType {
  permissions: Permission[];
  loading: boolean;
  hasPermission: (resource: ResourceType, requiredPermission: PermissionType) => boolean;
  canView: (resource: ResourceType) => boolean;
  canEdit: (resource: ResourceType) => boolean;
  hasAccess: (resource: ResourceType) => boolean;
  checkAccessAndNavigate: (resource: ResourceType) => boolean;
  refreshPermissions: () => Promise<void>;
}

const PermissionContext: React.Context<PermissionContextType | undefined> =
  ((globalThis as any).__DAG_PERMISSION_CONTEXT__ as React.Context<PermissionContextType | undefined> | undefined) ??
  ((globalThis as any).__DAG_PERMISSION_CONTEXT__ = createContext<PermissionContextType | undefined>(undefined));

export const usePermissions = () => {
  const context = useContext(PermissionContext);
  if (context === undefined) {
    throw new Error('usePermissions must be used within a PermissionProvider');
  }
  return context;
};

interface PermissionProviderProps {
  children: React.ReactNode;
}

export const PermissionProvider: React.FC<PermissionProviderProps> = ({ children }) => {
  const { user, isAdmin, loading: authLoading } = useAuth();
  
  // Try to load cached permissions synchronously on initialization to avoid flashing loader
  const [permissions, setPermissions] = useState<Permission[]>(() => {
    const savedUserId = localStorage.getItem('taskvision_user_id') || '';
    if (savedUserId) {
      const cached = localStorage.getItem(`taskvision_permissions_${savedUserId}`);
      if (cached) {
        try {
          return JSON.parse(cached);
        } catch (e) {
          return [];
        }
      }
    }
    return [];
  });

  const [loading, setLoading] = useState(() => {
    const savedUserId = localStorage.getItem('taskvision_user_id') || '';
    if (savedUserId) {
      const cached = localStorage.getItem(`taskvision_permissions_${savedUserId}`);
      return !cached; // If we have cached permissions, do not block with loading state
    }
    return true;
  });

  const navigate = useNavigate();
  const fetchedUserIdRef = useRef<string | null>(null);

  const fetchPermissions = async (force = false) => {
    if (!user?.id) {
      fetchedUserIdRef.current = null;
      setPermissions([]);
      setLoading(false);
      localStorage.removeItem('taskvision_user_id');
      return;
    }

    if (!force && fetchedUserIdRef.current === user.id) {
      setLoading(false);
      return;
    }

    // Only set loading to true if we don't have cached permissions yet
    const cached = localStorage.getItem(`taskvision_permissions_${user.id}`);
    if (!cached) {
      setLoading(true);
    }

    try {
      const { data, error } = await supabase.rpc('get_user_permissions', {
        user_uuid: user.id
      });

      if (error) {
        console.error('Error fetching permissions:', error);
        throw error;
      }

      const permissionsList = (data || []) as Permission[];
      fetchedUserIdRef.current = user.id;
      setPermissions(permissionsList);
      
      // Save permissions to cache
      localStorage.setItem('taskvision_user_id', user.id);
      localStorage.setItem(`taskvision_permissions_${user.id}`, JSON.stringify(permissionsList));
    } catch (error: any) {
      console.error('Error fetching permissions:', error);
      if (!cached) {
        setPermissions([]);
      }
    } finally {
      setLoading(false);
    }
  };

  const refreshPermissions = async () => {
    setLoading(true);
    await fetchPermissions(true);
  };

  useEffect(() => {
    if (user?.id) {
      localStorage.setItem('taskvision_user_id', user.id);
      // Load cached permissions immediately if they exist for the current user
      const cached = localStorage.getItem(`taskvision_permissions_${user.id}`);
      if (cached) {
        try {
          setPermissions(JSON.parse(cached));
          setLoading(false);
        } catch (e) {
          // ignore
        }
      }
    } else {
      // Clear cache on logout
      const savedUserId = localStorage.getItem('taskvision_user_id');
      if (savedUserId) {
        localStorage.removeItem(`taskvision_permissions_${savedUserId}`);
      }
      localStorage.removeItem('taskvision_user_id');
      setPermissions([]);
      setLoading(false);
    }
    fetchPermissions();
  }, [user?.id]);

  const hasPermission = (resource: ResourceType, requiredPermission: PermissionType): boolean => {
    // Admin override: Admin gets full access by default unless specific record is set to no_access
    if (isAdmin) {
      const userPermission = permissions.find(p => p.resource === resource);
      if (userPermission) {
        if (requiredPermission === 'view_only') return userPermission.permission !== 'no_access';
        if (requiredPermission === 'edit_only') return userPermission.permission === 'edit_only';
        if (requiredPermission === 'no_access') return userPermission.permission === 'no_access';
      }
      return requiredPermission !== 'no_access';
    }

    const userPermission = permissions.find(p => p.resource === resource);
    
    if (!userPermission) {
      return false;
    }

    // Permission hierarchy: no_access < view_only < edit_only
    // - no_access: Cannot access at all
    // - view_only: Can view but not edit
    // - edit_only: Can both view and edit
    switch (requiredPermission) {
      case 'view_only':
        return userPermission.permission === 'view_only' || userPermission.permission === 'edit_only';
      case 'edit_only':
        return userPermission.permission === 'edit_only';
      case 'no_access':
        return userPermission.permission === 'no_access';
      default:
        return false;
    }
  };

  const canView = (resource: ResourceType): boolean => {
    // Returns true if user can view (view_only or edit_only)
    return hasPermission(resource, 'view_only');
  };

  const canEdit = (resource: ResourceType): boolean => {
    // Returns true only if user has edit_only permission
    return hasPermission(resource, 'edit_only');
  };

  const hasAccess = (resource: ResourceType): boolean => {
    // Returns true if user has any access (not no_access)
    if (isAdmin) return true;
    const userPermission = permissions.find(p => p.resource === resource);
    return userPermission ? userPermission.permission !== 'no_access' : false;
  };

  const checkAccessAndNavigate = (resource: ResourceType): boolean => {
    // Don't check access while auth or permissions are still loading
    if (authLoading || loading) {
      return true; // Allow render while loading
    }

    if (!user) {
      const currentPath = `${window.location.pathname}${window.location.search}`;
      if (currentPath && currentPath !== '/' && !currentPath.startsWith('/auth')) {
        sessionStorage.setItem('taskvision_post_login_redirect', currentPath);
      }
      navigate('/auth', { replace: true });
      return false;
    }

    if (!hasAccess(resource)) {
      navigate('/dashboard');
      return false;
    }

    return true;
  };

  const value: PermissionContextType = useMemo(() => ({
    permissions,
    loading: authLoading || loading,
    hasPermission,
    canView,
    canEdit,
    hasAccess,
    checkAccessAndNavigate,
    refreshPermissions,
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [permissions, authLoading, loading, isAdmin, user?.id]);

  return (
    <PermissionContext.Provider value={value}>
      {children}
    </PermissionContext.Provider>
  );
};
