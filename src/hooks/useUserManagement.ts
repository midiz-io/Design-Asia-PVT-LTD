import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useEffect, useMemo } from 'react';
import Alert from '@/utils/alert';
import { sendNewUserCredentials } from '@/utils/whatsapp';

export interface AssignedSuperiorInfo {
    id: string;
    full_name: string;
    email: string;
    role: string;
}

export interface UserProfile {
    id: string;
    full_name: string;
    email: string;
    phone: string | null;
    department: string | null;
    created_at: string;
    user_roles: Array<{ role: string }>;
    supervisor_id?: string | null;
    supervisor?: AssignedSuperiorInfo | null;
}

export interface RoleStats {
    admin: number;
    manager: number;
    supervisor: number;
    employee: number;
}

// ─── Helpers ────────────────────────────────────────────────────────────────

const normalizeBoolean = (value: any): boolean | undefined => {
    if (typeof value === 'boolean') return value;
    if (typeof value === 'string') {
        const lc = value.toLowerCase();
        if (['true', 't', '1', 'yes'].includes(lc)) return true;
        if (['false', 'f', '0', 'no'].includes(lc)) return false;
    }
    if (typeof value === 'number') {
        if (value === 1) return true;
        if (value === 0) return false;
    }
    return undefined;
};

const resolveIsDisabled = (rawStatus: any): boolean => {
    let isDisabled = normalizeBoolean(rawStatus.is_disabled);
    if (isDisabled === undefined) isDisabled = normalizeBoolean(rawStatus.disabled);
    if (isDisabled === undefined) isDisabled = normalizeBoolean(rawStatus.is_banned);
    if (isDisabled === undefined) {
        const isActive = normalizeBoolean(rawStatus.is_active);
        if (isActive !== undefined) isDisabled = !isActive;
    }
    if (isDisabled === undefined) {
        const isEnabled = normalizeBoolean(rawStatus.is_enabled ?? rawStatus.enabled);
        if (isEnabled !== undefined) isDisabled = !isEnabled;
    }
    return isDisabled ?? false;
};

const persistEmployeeSupervisor = async (
    employeeId: string,
    supervisorId: string | null,
) => {
    // Prefer SECURITY DEFINER RPC (handles policy validation & atomic replacement)
    const { error: rpcError } = await (supabase as any).rpc('assign_employee_supervisor', {
        employee_id_param: employeeId,
        supervisor_id_param: supervisorId || null,
    });

    if (!rpcError) return;

    // Fallback to direct table operations if migration RPC isn't applied yet
    const isMissingFunction =
        rpcError.code === '42883' ||
        String(rpcError.message || '').toLowerCase().includes('assign_employee_supervisor');

    if (!isMissingFunction) {
        throw rpcError;
    }

    const { error: delError } = await supabase
        .from('supervisor_employees')
        .delete()
        .eq('employee_id', employeeId);
    if (delError) throw delError;

    if (supervisorId) {
        const { error: insError } = await supabase
            .from('supervisor_employees')
            .insert({ supervisor_id: supervisorId, employee_id: employeeId });
        if (insError) throw insError;
    }
};

// ─── Main Hook ───────────────────────────────────────────────────────────────

export const useUserManagement = () => {
    const queryClient = useQueryClient();

    // 1. Fetch Users + Roles + Superior Mappings in parallel
    const { data: rawData, isLoading: isUsersLoading } = useQuery({
        queryKey: ['user_management'],
        queryFn: async () => {
            const [profilesResult, rolesResult, supervisorLinksResult] = await Promise.all([
                supabase.from('profiles').select('*').order('created_at', { ascending: false }),
                supabase.from('user_roles').select('user_id, role'),
                supabase.from('supervisor_employees').select('supervisor_id, employee_id'),
            ]);

            if (profilesResult.error) throw profilesResult.error;
            if (rolesResult.error) throw rolesResult.error;

            const profiles = profilesResult.data || [];
            const roles = rolesResult.data || [];
            const supervisorLinks = supervisorLinksResult.data || [];

            const profileMap = new Map(profiles.map(p => [p.id, p]));
            const roleMap = new Map<string, string>();
            const roleOrder: Record<string, number> = { admin: 1, manager: 2, supervisor: 3, employee: 4 };
            roles.forEach((r) => {
                const existing = roleMap.get(r.user_id);
                if (!existing || (roleOrder[r.role] ?? 9) < (roleOrder[existing] ?? 9)) {
                    roleMap.set(r.user_id, r.role);
                }
            });

            const supervisorByEmployee = new Map<string, string>();
            supervisorLinks.forEach((link: { supervisor_id: string; employee_id: string }) => {
                if (!supervisorByEmployee.has(link.employee_id)) {
                    supervisorByEmployee.set(link.employee_id, link.supervisor_id);
                }
            });

            const users: UserProfile[] = profiles.map(profile => {
                const supervisorId = supervisorByEmployee.get(profile.id) || null;
                const supProfile = supervisorId ? profileMap.get(supervisorId) : null;
                const supervisor: AssignedSuperiorInfo | null = supProfile
                    ? {
                        id: supProfile.id,
                        full_name: supProfile.full_name,
                        email: supProfile.email,
                        role: roleMap.get(supProfile.id) || 'supervisor',
                    }
                    : null;

                return {
                    ...profile,
                    user_roles: roles.filter(r => r.user_id === profile.id),
                    supervisor_id: supervisorId,
                    supervisor,
                };
            });

            return { users, roles };
        },
        staleTime: 30_000,
    });

    const users = rawData?.users ?? [];
    const allRoles = rawData?.roles ?? [];

    // Eligible superiors list (Supervisors first, then Managers, then Admins)
    const eligibleSuperiors: AssignedSuperiorInfo[] = useMemo(() => {
        const weight: Record<string, number> = { supervisor: 1, manager: 2, admin: 3 };
        return users
            .map((u) => ({
                id: u.id,
                full_name: u.full_name,
                email: u.email,
                role: u.user_roles?.[0]?.role || 'employee',
            }))
            .filter((u) => ['supervisor', 'manager', 'admin'].includes(u.role))
            .sort(
                (a, b) =>
                    (weight[a.role] ?? 9) - (weight[b.role] ?? 9) ||
                    a.full_name.localeCompare(b.full_name),
            );
    }, [users]);

    // 2. Compute role stats from already-fetched roles data
    const roleStats: RoleStats = useMemo(() => {
        const stats: RoleStats = { admin: 0, manager: 0, supervisor: 0, employee: 0 };
        allRoles.forEach((r: any) => {
            if (Object.prototype.hasOwnProperty.call(stats, r.role)) {
                stats[r.role as keyof RoleStats]++;
            }
        });
        return stats;
    }, [allRoles]);

    // 3. Fetch account statuses in ONE batched parallel call
    const { data: userAccountStatus = {}, isLoading: isStatusLoading } = useQuery({
        queryKey: ['user_account_status', users.map(u => u.id)],
        queryFn: async () => {
            if (!users.length) return {};

            const results = await Promise.all(
                users.map(u =>
                    (supabase as any)
                        .rpc('get_user_account_status', { user_id_param: u.id })
                        .then(({ data, error }: any) => ({ userId: u.id, data, error }))
                )
            );

            const statusMap: Record<string, any> = {};
            for (const { userId, data, error } of results) {
                if (!error && data && data.length > 0) {
                    const rawStatus = data[0] || {};
                    statusMap[userId] = { ...rawStatus, isDisabled: resolveIsDisabled(rawStatus) };
                } else {
                    statusMap[userId] = { isDisabled: false };
                }
            }
            return statusMap;
        },
        enabled: users.length > 0,
        staleTime: 30_000,
    });

    const isLoading = isUsersLoading;

    // 4. Real-time subscription (profiles, roles, and supervisor_employees)
    useEffect(() => {
        const channel = supabase
            .channel('public:profiles_roles_supervisors')
            .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, () => {
                queryClient.invalidateQueries({ queryKey: ['user_management'] });
            })
            .on('postgres_changes', { event: '*', schema: 'public', table: 'user_roles' }, () => {
                queryClient.invalidateQueries({ queryKey: ['user_management'] });
            })
            .on('postgres_changes', { event: '*', schema: 'public', table: 'supervisor_employees' }, () => {
                queryClient.invalidateQueries({ queryKey: ['user_management'] });
            })
            .subscribe();

        return () => { supabase.removeChannel(channel); };
    }, [queryClient]);

    // 5. Update user mutation (includes Superior assignment sync)
    const updateUser = useMutation({
        mutationFn: async ({
            userId,
            formData,
            currentRole,
            currentSupervisorId,
        }: {
            userId: string;
            formData: {
                full_name: string;
                phone: string;
                department: string;
                role: string;
                supervisor_id?: string | null;
            };
            currentRole: string;
            currentSupervisorId?: string | null;
        }) => {
            if (formData.role === 'employee' && !formData.supervisor_id) {
                throw new Error('Every Employee role requires an assigned Superior/Supervisor.');
            }

            const { error: profileError } = await supabase
                .from('profiles')
                .update({
                    full_name: formData.full_name,
                    phone: formData.phone || null,
                    department: formData.department || null,
                })
                .eq('id', userId);

            if (profileError) throw profileError;

            if (currentRole !== formData.role) {
                await supabase.from('user_roles').delete().eq('user_id', userId);
                const { error: roleError } = await (supabase as any)
                    .from('user_roles')
                    .insert({ user_id: userId, role: formData.role });
                if (roleError) throw roleError;
            }

            const nextSupervisorId =
                formData.role === 'admin' ? null : (formData.supervisor_id || null);

            if (nextSupervisorId !== (currentSupervisorId || null) || currentRole !== formData.role) {
                await persistEmployeeSupervisor(userId, nextSupervisorId);
            }
        },
        onSuccess: () => {
            Alert.success('User updated successfully');
            queryClient.invalidateQueries({ queryKey: ['user_management'] });
            queryClient.invalidateQueries({ queryKey: ['tasks'] });
        },
        onError: (error: any) => {
            Alert.error('Error', error.message);
        },
    });

    // 6. Add user mutation (enforces mandatory Superior assignment for Employee role)
    const addUser = useMutation({
        mutationFn: async (newUserFormData: {
            full_name: string;
            email: string;
            password: string;
            phone: string;
            department: string;
            role: string;
            supervisor_id?: string | null;
        }) => {
            if (newUserFormData.role === 'employee' && !newUserFormData.supervisor_id) {
                throw new Error('Every Employee role requires an assigned Superior/Supervisor.');
            }

            const { data: authData, error: authError } = await supabase.auth.signUp({
                email: newUserFormData.email,
                password: newUserFormData.password,
                options: { data: { full_name: newUserFormData.full_name } },
            });

            if (authError) throw authError;
            if (!authData.user) throw new Error('User creation failed - no user returned');

            await new Promise(resolve => setTimeout(resolve, 1000));

            const { error: profileError } = await (supabase as any).rpc('create_user_profile', {
                user_id_param: authData.user.id,
                full_name_param: newUserFormData.full_name,
                email_param: newUserFormData.email,
                phone_param: newUserFormData.phone || null,
                department_param: newUserFormData.department || null,
            });
            if (profileError) throw profileError;

            const { error: roleError } = await (supabase as any).rpc('assign_user_role', {
                user_id_param: authData.user.id,
                role_param: newUserFormData.role,
            });
            if (roleError) throw roleError;

            // Assign Superior/Supervisor for Employee (mandatory) or Supervisor/Manager (optional)
            if (newUserFormData.supervisor_id && newUserFormData.role !== 'admin') {
                await persistEmployeeSupervisor(authData.user.id, newUserFormData.supervisor_id);
            }

            if (newUserFormData.phone) {
                try {
                    await sendNewUserCredentials(
                        newUserFormData.full_name,
                        newUserFormData.phone,
                        newUserFormData.email,
                        newUserFormData.password,
                        newUserFormData.role
                    );
                } catch (e) {
                    console.error('Failed to send WhatsApp credentials:', e);
                }
            }
        },
        onSuccess: () => {
            Alert.success('User created successfully');
            queryClient.invalidateQueries({ queryKey: ['user_management'] });
        },
        onError: (error: any) => {
            Alert.error('Error', error.message || 'Failed to create user');
        },
    });

    // 7. Delete user mutation
    const deleteUser = useMutation({
        mutationFn: async (userId: string) => {
            const { data: deleteResult, error: deleteError } = await (supabase as any).rpc(
                'delete_user_completely',
                { user_id_param: userId }
            );
            if (deleteError) throw deleteError;
            const result = deleteResult as { success: boolean; deleted_count: number; message?: string };
            if (!result.success) throw new Error(result.message || 'Failed to delete user');

            const { error: authError } = await supabase.auth.admin.deleteUser(userId);
            if (authError) console.warn('Error deleting auth user:', authError);

            return result;
        },
        onSuccess: (deleteResult) => {
            Alert.success(`User deleted successfully. ${deleteResult.deleted_count} records removed.`);
            queryClient.invalidateQueries({ queryKey: ['user_management'] });
        },
        onError: (error: any) => {
            Alert.error('Error', error.message || 'Failed to delete user');
        },
    });

    // 8. Disable user mutation
    const disableUser = useMutation({
        mutationFn: async (userId: string) => {
            const { error } = await (supabase as any).rpc('admin_disable_user', { user_id_param: userId });
            if (error) throw error;
        },
        onSuccess: (_, userId) => {
            Alert.success('Success', 'User account has been disabled successfully');
            queryClient.setQueryData(
                ['user_account_status', users.map(u => u.id)],
                (prev: Record<string, any> = {}) => ({
                    ...prev,
                    [userId]: { ...(prev[userId] || {}), isDisabled: true },
                })
            );
        },
        onError: (error: any) => {
            Alert.error('Error', error.message || 'Failed to disable user account');
        },
    });

    // 9. Enable user mutation
    const enableUser = useMutation({
        mutationFn: async (userId: string) => {
            const { error } = await (supabase as any).rpc('admin_enable_user', { user_id_param: userId });
            if (error) throw error;
        },
        onSuccess: (_, userId) => {
            Alert.success('Success', 'User account has been enabled successfully');
            queryClient.setQueryData(
                ['user_account_status', users.map(u => u.id)],
                (prev: Record<string, any> = {}) => ({
                    ...prev,
                    [userId]: { ...(prev[userId] || {}), isDisabled: false },
                })
            );
        },
        onError: (error: any) => {
            Alert.error('Error', error.message || 'Failed to enable user account');
        },
    });

    // 10. Change User Password mutation (Admin only)
    const changeUserPassword = useMutation({
        mutationFn: async ({ userId, newPassword }: { userId: string; newPassword: string }) => {
            const { error } = await (supabase as any).rpc('admin_update_user_password', {
                target_user_id_param: userId,
                new_password_param: newPassword
            });
            if (error) throw error;
        },
        onSuccess: () => {
            Alert.success('Success', 'User password has been successfully reset.');
        },
        onError: (error: any) => {
            Alert.error('Error', error.message || 'Failed to change user password');
        },
    });

    return {
        users,
        eligibleSuperiors,
        roleStats,
        userAccountStatus,
        isLoading,
        isStatusLoading,
        updateUser,
        addUser,
        deleteUser,
        disableUser,
        enableUser,
        changeUserPassword,
    };
};
