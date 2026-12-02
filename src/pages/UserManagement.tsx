import { useState, useMemo, useEffect } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { usePermissions } from '@/contexts/PermissionContext';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import {
  Users,
  Shield,
  ShieldCheck,
  UserPlus,
  Edit,
  Trash2,
  Mail,
  Phone,
  Building,
  KeyRound,
  AlertTriangle,
  UserCheck,
} from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import Layout from '@/components/Layout';
import Alert from '@/utils/alert';
import { useUserManagement, UserProfile } from '@/hooks/useUserManagement';
import { UserManagementSkeleton } from '@/components/skeletons/UserManagementSkeleton';

const NONE_SUPERVISOR_VALUE = '__none__';

const UserManagement = () => {
  const {
    users,
    eligibleSuperiors,
    roleStats,
    userAccountStatus,
    isLoading,
    updateUser,
    addUser,
    deleteUser,
    disableUser,
    enableUser,
    changeUserPassword,
  } = useUserManagement();

  const { user, isAdmin, loading: authLoading } = useAuth();
  const { canEdit, hasAccess, loading: permissionsLoading } = usePermissions();
  const navigate = useNavigate();

  const [editOpen, setEditOpen] = useState(false);
  const [addUserOpen, setAddUserOpen] = useState(false);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [selectedUser, setSelectedUser] = useState<UserProfile | null>(null);
  const [roleFilter, setRoleFilter] = useState<string>('all');

  useEffect(() => {
    if (user && !authLoading && !permissionsLoading && !hasAccess('users')) {
      Alert.error('Access Denied', 'You do not have permission to access User Management');
      navigate('/dashboard');
    }
  }, [user, authLoading, permissionsLoading, hasAccess, navigate]);

  const [formData, setFormData] = useState({
    full_name: '',
    phone: '',
    department: '',
    role: 'employee',
    supervisor_id: '',
  });

  const [newUserFormData, setNewUserFormData] = useState({
    full_name: '',
    email: '',
    password: '',
    phone: '',
    department: '',
    role: 'employee',
    supervisor_id: '',
  });

  const handleChangePasswordClick = (userProfile: UserProfile) => {
    setSelectedUser(userProfile);
    setNewPassword('');
    setChangePasswordOpen(true);
  };

  const handlePasswordResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUser || !newPassword || newPassword.length < 6) {
      if (newPassword.length < 6) Alert.error('Error', 'Password must be at least 6 characters');
      return;
    }
    await changeUserPassword.mutateAsync({ userId: selectedUser.id, newPassword: newPassword });
    setChangePasswordOpen(false);
  };

  const handleEditUser = (userProfile: UserProfile) => {
    setSelectedUser(userProfile);
    setFormData({
      full_name: userProfile.full_name,
      phone: userProfile.phone || '',
      department: userProfile.department || '',
      role: userProfile.user_roles?.[0]?.role || 'employee',
      supervisor_id: userProfile.supervisor_id || '',
    });
    setEditOpen(true);
  };

  const handleUpdateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUser) return;

    if (formData.role === 'employee' && !formData.supervisor_id) {
      Alert.error(
        'Superior Required',
        'Every Employee role requires an assigned Superior/Supervisor for task approvals and monitoring.',
      );
      return;
    }

    await updateUser.mutateAsync({
      userId: selectedUser.id,
      formData: {
        ...formData,
        supervisor_id: formData.role === 'admin' ? null : formData.supervisor_id || null,
      },
      currentRole: selectedUser.user_roles?.[0]?.role || 'employee',
      currentSupervisorId: selectedUser.supervisor_id || null,
    });
    setEditOpen(false);
  };

  const handleDeleteUser = async (userId: string) => {
    if (userId === user?.id) {
      Alert.error('Error', 'You cannot delete your own account');
      return;
    }
    const confirmed = await Alert.confirm(
      'Delete User',
      'This will permanently delete the user and all their data. This action cannot be undone. Are you sure?'
    );
    if (!confirmed) return;
    deleteUser.mutate(userId);
  };

  const handleDisableUser = async (userId: string, userName: string) => {
    const confirmed = await Alert.confirm(
      'Ban User Account',
      `Are you sure you want to ban ${userName}'s account? They will not be able to access the system until an admin unbans it.`
    );
    if (!confirmed) return;
    disableUser.mutate(userId);
  };

  const handleEnableUser = async (userId: string, userName: string) => {
    const confirmed = await Alert.confirm(
      'Unban User Account',
      `Are you sure you want to unban ${userName}'s account? They will be able to access the system again.`
    );
    if (!confirmed) return;
    enableUser.mutate(userId);
  };

  const handleAddUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newUserFormData.role === 'employee' && !newUserFormData.supervisor_id) {
      Alert.error(
        'Superior Required',
        'Every Employee role requires an assigned Superior/Supervisor before the account can be created.',
      );
      return;
    }

    await addUser.mutateAsync({
      ...newUserFormData,
      supervisor_id: newUserFormData.role === 'admin' ? null : newUserFormData.supervisor_id || null,
    });
    setNewUserFormData({
      full_name: '',
      email: '',
      password: '',
      phone: '',
      department: '',
      role: 'employee',
      supervisor_id: '',
    });
    setAddUserOpen(false);
  };

  const getRoleBadgeVariant = (role: string): 'default' | 'secondary' | 'destructive' | 'outline' | 'success' | 'warning' => {
    switch (role) {
      case 'admin': return 'destructive';
      case 'manager': return 'success';
      case 'supervisor': return 'warning';
      default: return 'outline';
    }
  };

  const getUserRole = (u: UserProfile) => u.user_roles?.[0]?.role || 'employee';

  const unassignedEmployees = useMemo(
    () => users.filter((u) => getUserRole(u) === 'employee' && !u.supervisor_id),
    [users],
  );

  const filteredUsers = useMemo(
    () =>
      users.filter((u) => {
        if (roleFilter === 'unassigned') {
          return getUserRole(u) === 'employee' && !u.supervisor_id;
        }
        return roleFilter === 'all' || getUserRole(u) === roleFilter;
      }),
    [users, roleFilter],
  );

  const totalUsers = users.length;

  if (authLoading || permissionsLoading || isLoading) {
    return <UserManagementSkeleton />;
  }

  if (!hasAccess('users')) {
    return null;
  }

  const editSuperiorOptions = eligibleSuperiors.filter((s) => s.id !== selectedUser?.id);

  return (
    <Layout>
      <div className="space-y-4 sm:space-y-6">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div className="space-y-1 sm:space-y-2">
            <h1 className="text-2xl sm:text-3xl font-bold">User Management</h1>
            <p className="text-sm sm:text-base text-muted-foreground">
              Manage users, roles, and mandatory Superior authorization hierarchy
            </p>
          </div>
          <div className="flex gap-2">
            <Dialog open={addUserOpen} onOpenChange={setAddUserOpen}>
              <DialogTrigger asChild>
                <Button disabled={!canEdit('users')} className="w-full sm:w-auto">
                  <UserPlus className="w-4 h-4 mr-2" />
                  Add User
                </Button>
              </DialogTrigger>
              <DialogContent className="max-w-md w-[95vw] sm:w-full max-h-[90vh] overflow-y-auto">
                <DialogHeader>
                  <DialogTitle>Add New User</DialogTitle>
                  <DialogDescription>
                    Create a new user account with role and Superior assignment
                  </DialogDescription>
                </DialogHeader>
                <form onSubmit={handleAddUser} className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="full_name">Full Name *</Label>
                    <Input
                      id="full_name"
                      value={newUserFormData.full_name}
                      onChange={(e) => setNewUserFormData({ ...newUserFormData, full_name: e.target.value })}
                      required
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="email">Email *</Label>
                    <Input
                      id="email"
                      type="email"
                      value={newUserFormData.email}
                      onChange={(e) => setNewUserFormData({ ...newUserFormData, email: e.target.value })}
                      required
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="password">Password *</Label>
                    <Input
                      id="password"
                      type="password"
                      value={newUserFormData.password}
                      onChange={(e) => setNewUserFormData({ ...newUserFormData, password: e.target.value })}
                      required
                      minLength={6}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="phone">Phone</Label>
                    <Input
                      id="phone"
                      value={newUserFormData.phone}
                      onChange={(e) => setNewUserFormData({ ...newUserFormData, phone: e.target.value })}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="department">Department</Label>
                    <Input
                      id="department"
                      value={newUserFormData.department}
                      onChange={(e) => setNewUserFormData({ ...newUserFormData, department: e.target.value })}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="role">Role *</Label>
                    <Select
                      value={newUserFormData.role}
                      onValueChange={(value) =>
                        setNewUserFormData({
                          ...newUserFormData,
                          role: value,
                          supervisor_id: value === 'admin' ? '' : newUserFormData.supervisor_id,
                        })
                      }
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Select a role" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="employee">Employee</SelectItem>
                        <SelectItem value="supervisor">Supervisor</SelectItem>
                        <SelectItem value="manager">Manager</SelectItem>
                        <SelectItem value="admin">Admin</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Assigned Superior / Supervisor Selector */}
                  {newUserFormData.role !== 'admin' && (
                    <div className="space-y-2 p-3.5 rounded-xl border border-primary/25 bg-primary-container/20">
                      <Label htmlFor="new-user-supervisor" className="flex items-center gap-1.5 font-semibold">
                        <ShieldCheck className="w-4 h-4 text-primary" />
                        Assign Superior / Supervisor {newUserFormData.role === 'employee' ? '*' : '(Optional)'}
                      </Label>
                      <Select
                        value={newUserFormData.supervisor_id || (newUserFormData.role === 'employee' ? '' : NONE_SUPERVISOR_VALUE)}
                        onValueChange={(value) =>
                          setNewUserFormData({
                            ...newUserFormData,
                            supervisor_id: value === NONE_SUPERVISOR_VALUE ? '' : value,
                          })
                        }
                      >
                        <SelectTrigger id="new-user-supervisor" className="bg-background">
                          <SelectValue
                            placeholder={
                              newUserFormData.role === 'employee'
                                ? 'Select assigned Superior (Required)...'
                                : 'Select reporting Superior (Optional)...'
                            }
                          />
                        </SelectTrigger>
                        <SelectContent>
                          {newUserFormData.role !== 'employee' && (
                            <SelectItem value={NONE_SUPERVISOR_VALUE}>No direct superior assigned</SelectItem>
                          )}
                          {eligibleSuperiors.length === 0 ? (
                            <SelectItem value="__empty__" disabled>
                              No Supervisors, Managers, or Admins found
                            </SelectItem>
                          ) : (
                            eligibleSuperiors.map((sup) => (
                              <SelectItem key={sup.id} value={sup.id}>
                                <div className="flex items-center gap-2">
                                  <span className="font-medium">{sup.full_name}</span>
                                  <span className="text-[11px] uppercase px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                                    {sup.role}
                                  </span>
                                </div>
                              </SelectItem>
                            ))
                          )}
                        </SelectContent>
                      </Select>
                      <p className="text-[11px] text-muted-foreground leading-relaxed">
                        {newUserFormData.role === 'employee'
                          ? 'Superior Authorization Policy: Every Employee must have an assigned Superior. All task approvals, edit permissions, and task monitoring route through this Superior.'
                          : 'Optional reporting hierarchy for escalation and monitoring.'}
                      </p>
                    </div>
                  )}

                  <div className="flex justify-end gap-2 pt-2">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setAddUserOpen(false)}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="submit"
                      disabled={
                        addUser.isPending ||
                        (newUserFormData.role === 'employee' && !newUserFormData.supervisor_id)
                      }
                    >
                      {addUser.isPending ? 'Creating...' : 'Create User'}
                    </Button>
                  </div>
                </form>
              </DialogContent>
            </Dialog>
          </div>
        </div>

        {/* Policy Compliance Warning Banner for legacy unassigned employees */}
        {unassignedEmployees.length > 0 && (
          <Card className="border-amber-400/50 bg-amber-50/70 dark:bg-amber-950/20">
            <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-bold text-amber-900 dark:text-amber-300">
                    Superior Authorization Required ({unassignedEmployees.length} employee{unassignedEmployees.length !== 1 ? 's' : ''})
                  </p>
                  <p className="text-xs text-amber-800/90 dark:text-amber-200/80 mt-0.5">
                    Every Employee role requires an assigned Superior for task approvals, edit controls, and monitoring. Assign a Supervisor to these accounts below.
                  </p>
                </div>
              </div>
              <Button
                size="sm"
                variant="outline"
                className="border-amber-500/50 text-amber-800 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/40 shrink-0"
                onClick={() => setRoleFilter(roleFilter === 'unassigned' ? 'all' : 'unassigned')}
              >
                {roleFilter === 'unassigned' ? 'Show All Users' : 'View Unassigned Employees'}
              </Button>
            </CardContent>
          </Card>
        )}

        {/* Stats Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-4 sm:gap-6">
          <Card className="border-l-4 border-l-primary">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-medium text-muted-foreground">Total Users</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="flex items-center justify-between">
                <div className="text-3xl font-bold">{totalUsers}</div>
                <Users className="w-8 h-8 text-primary opacity-50" />
              </div>
            </CardContent>
          </Card>

          <Card className="border-l-4 border-l-destructive">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-medium text-muted-foreground">Admins</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="flex items-center justify-between">
                <div className="text-3xl font-bold">{roleStats.admin}</div>
                <Shield className="w-8 h-8 text-destructive opacity-50" />
              </div>
            </CardContent>
          </Card>

          <Card className="border-l-4 border-l-accent">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-medium text-muted-foreground">Managers</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-3xl font-bold">{roleStats.manager}</div>
            </CardContent>
          </Card>

          <Card className="border-l-4 border-l-warning">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-medium text-muted-foreground">Supervisors</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-3xl font-bold">{roleStats.supervisor}</div>
            </CardContent>
          </Card>

          <Card className="border-l-4 border-l-success">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-medium text-muted-foreground">Employees</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-3xl font-bold">{roleStats.employee}</div>
            </CardContent>
          </Card>
        </div>

        {/* Filters */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Filter Users</CardTitle>
          </CardHeader>
          <CardContent>
            <Select value={roleFilter} onValueChange={setRoleFilter}>
              <SelectTrigger className="w-full sm:w-72">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Roles</SelectItem>
                <SelectItem value="admin">Admin</SelectItem>
                <SelectItem value="manager">Manager</SelectItem>
                <SelectItem value="supervisor">Supervisor</SelectItem>
                <SelectItem value="employee">Employee</SelectItem>
                <SelectItem value="unassigned">
                  Employees Missing Superior ({unassignedEmployees.length})
                </SelectItem>
              </SelectContent>
            </Select>
          </CardContent>
        </Card>

        {/* Users List */}
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {filteredUsers.length === 0 ? (
            <Card className="col-span-full">
              <CardContent className="flex flex-col items-center justify-center py-12">
                <Users className="w-12 h-12 text-muted-foreground mb-4" />
                <p className="text-muted-foreground">No users found</p>
              </CardContent>
            </Card>
          ) : (
            filteredUsers.map((userProfile) => {
              const role = getUserRole(userProfile);

              return (
                <Card key={userProfile.id} className="hover:shadow-lg transition-all">
                  <CardHeader>
                    <div className="flex items-start justify-between">
                      <div className="flex items-center gap-3">
                        <Avatar className="h-12 w-12">
                          <AvatarFallback className="bg-primary text-primary-foreground text-lg">
                            {userProfile.full_name.charAt(0)}
                          </AvatarFallback>
                        </Avatar>
                        <div>
                          <CardTitle className="text-lg">{userProfile.full_name}</CardTitle>
                          <div className="flex flex-wrap items-center gap-1.5 mt-1">
                            <Badge variant={getRoleBadgeVariant(role)}>
                              {role}
                            </Badge>
                            {userAccountStatus[userProfile.id]?.isDisabled && (
                              <Badge variant="destructive" className="text-xs">
                                Banned
                              </Badge>
                            )}
                            {role === 'employee' && !userProfile.supervisor_id && (
                              <Badge variant="outline" className="text-[10px] border-amber-400 text-amber-700 dark:text-amber-300 bg-amber-500/10">
                                Superior Required
                              </Badge>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="space-y-2">
                      <div className="flex items-center gap-2 text-sm">
                        <Mail className="w-4 h-4 text-muted-foreground shrink-0" />
                        <span className="text-muted-foreground truncate">{userProfile.email}</span>
                      </div>
                      {userProfile.phone && (
                        <div className="flex items-center gap-2 text-sm">
                          <Phone className="w-4 h-4 text-muted-foreground shrink-0" />
                          <span className="text-muted-foreground">{userProfile.phone}</span>
                        </div>
                      )}
                      {userProfile.department && (
                        <div className="flex items-center gap-2 text-sm">
                          <Building className="w-4 h-4 text-muted-foreground shrink-0" />
                          <span className="text-muted-foreground">{userProfile.department}</span>
                        </div>
                      )}

                      {/* Assigned Superior Badge */}
                      {role !== 'admin' && (
                        <div className="flex items-center gap-2 text-xs pt-1">
                          <UserCheck className="w-4 h-4 text-primary shrink-0" />
                          {userProfile.supervisor ? (
                            <span className="text-foreground font-medium truncate">
                              Superior:{' '}
                              <span className="text-primary font-semibold">
                                {userProfile.supervisor.full_name}
                              </span>{' '}
                              <span className="text-muted-foreground capitalize">
                                ({userProfile.supervisor.role})
                              </span>
                            </span>
                          ) : role === 'employee' ? (
                            <span className="text-amber-700 dark:text-amber-300 font-medium">
                              No Superior assigned yet
                            </span>
                          ) : (
                            <span className="text-muted-foreground">Reports to Admin / Top Management</span>
                          )}
                        </div>
                      )}

                      <div className="text-xs text-muted-foreground">
                        Joined: {new Date(userProfile.created_at).toLocaleDateString()}
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2 pt-2 border-t">
                      {canEdit('users') && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="flex-1"
                          onClick={() => handleEditUser(userProfile)}
                        >
                          <Edit className="w-3 h-3 mr-2" />
                          Edit
                        </Button>
                      )}
                      {canEdit('users') && userProfile.id !== user?.id && (
                        <>
                          {isAdmin && (
                            userAccountStatus[userProfile.id]?.isDisabled ? (
                              <Button
                                size="sm"
                                variant="outline"
                                className="flex-1 border-green-200 text-green-700 hover:bg-green-50 hover:text-green-800"
                                onClick={() => handleEnableUser(userProfile.id, userProfile.full_name)}
                              >
                                <Shield className="w-3 h-3 mr-2" />
                                Unban
                              </Button>
                            ) : (
                              <Button
                                size="sm"
                                variant="outline"
                                className="flex-1 border-orange-200 text-orange-600 hover:bg-orange-50 hover:text-orange-700"
                                onClick={() => handleDisableUser(userProfile.id, userProfile.full_name)}
                              >
                                <Shield className="w-3 h-3 mr-2" />
                                Ban
                              </Button>
                            )
                          )}

                          {isAdmin && (
                            <Button
                              size="sm"
                              variant="outline"
                              className="flex-1"
                              onClick={() => handleChangePasswordClick(userProfile)}
                            >
                              <KeyRound className="w-3 h-3 mr-2" />
                              Password
                            </Button>
                          )}

                          <Button
                            size="sm"
                            variant="ghost"
                            className="text-destructive hover:text-destructive"
                            onClick={() => handleDeleteUser(userProfile.id)}
                          >
                            <Trash2 className="w-3 h-3 mr-2" />
                            Delete
                          </Button>
                        </>
                      )}
                      {userProfile.id === user?.id && (
                        <div className="flex-1 flex items-center justify-center text-xs text-muted-foreground">
                          <span className="flex items-center gap-1">
                            <Shield className="w-3 h-3" />
                            Current User
                          </span>
                        </div>
                      )}
                    </div>
                  </CardContent>
                </Card>
              );
            })
          )}
        </div>

        {/* Edit User Dialog */}
        <Dialog open={editOpen} onOpenChange={setEditOpen}>
          <DialogContent className="max-w-md w-[95vw] sm:w-full max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Edit User</DialogTitle>
              <DialogDescription>Update user information, role, and assigned Superior</DialogDescription>
            </DialogHeader>
            <form onSubmit={handleUpdateUser} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="edit_full_name">Full Name *</Label>
                <Input
                  id="edit_full_name"
                  value={formData.full_name}
                  onChange={(e) => setFormData({ ...formData, full_name: e.target.value })}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit_phone">Phone</Label>
                <Input
                  id="edit_phone"
                  value={formData.phone}
                  onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit_department">Department</Label>
                <Input
                  id="edit_department"
                  value={formData.department}
                  onChange={(e) => setFormData({ ...formData, department: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit_role">Role *</Label>
                <Select
                  value={formData.role}
                  onValueChange={(value) =>
                    setFormData({
                      ...formData,
                      role: value,
                      supervisor_id: value === 'admin' ? '' : formData.supervisor_id,
                    })
                  }
                >
                  <SelectTrigger id="edit_role">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="employee">Employee</SelectItem>
                    <SelectItem value="supervisor">Supervisor</SelectItem>
                    <SelectItem value="manager">Manager</SelectItem>
                    <SelectItem value="admin">Admin</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {formData.role !== 'admin' && (
                <div className="space-y-2 p-3.5 rounded-xl border border-primary/25 bg-primary-container/20">
                  <Label htmlFor="edit_supervisor" className="flex items-center gap-1.5 font-semibold">
                    <ShieldCheck className="w-4 h-4 text-primary" />
                    Assigned Superior / Supervisor {formData.role === 'employee' ? '*' : '(Optional)'}
                  </Label>
                  <Select
                    value={formData.supervisor_id || (formData.role === 'employee' ? '' : NONE_SUPERVISOR_VALUE)}
                    onValueChange={(value) =>
                      setFormData({
                        ...formData,
                        supervisor_id: value === NONE_SUPERVISOR_VALUE ? '' : value,
                      })
                    }
                  >
                    <SelectTrigger id="edit_supervisor" className="bg-background">
                      <SelectValue
                        placeholder={
                          formData.role === 'employee'
                            ? 'Select assigned Superior (Required)...'
                            : 'Select reporting Superior (Optional)...'
                        }
                      />
                    </SelectTrigger>
                    <SelectContent>
                      {formData.role !== 'employee' && (
                        <SelectItem value={NONE_SUPERVISOR_VALUE}>No direct superior assigned</SelectItem>
                      )}
                      {editSuperiorOptions.map((sup) => (
                        <SelectItem key={sup.id} value={sup.id}>
                          <div className="flex items-center gap-2">
                            <span className="font-medium">{sup.full_name}</span>
                            <span className="text-[11px] uppercase px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                              {sup.role}
                            </span>
                          </div>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-[11px] text-muted-foreground">
                    {formData.role === 'employee'
                      ? 'Required policy: All task approvals, edit toggles, and monitoring are authorized by this Superior.'
                      : 'Optional reporting Superior.'}
                  </p>
                </div>
              )}

              <Button
                type="submit"
                className="w-full"
                disabled={
                  updateUser.isPending ||
                  (formData.role === 'employee' && !formData.supervisor_id)
                }
              >
                {updateUser.isPending ? 'Updating...' : 'Update User'}
              </Button>
            </form>
          </DialogContent>
        </Dialog>

        {/* Change Password Dialog */}
        <Dialog open={changePasswordOpen} onOpenChange={setChangePasswordOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Reset Password</DialogTitle>
              <DialogDescription>
                Set a new password for {selectedUser?.full_name}. They will be able to use it immediately.
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handlePasswordResetSubmit} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="new_password">New Password *</Label>
                <Input
                  id="new_password"
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Enter new password (min 6 characters)"
                  required
                  minLength={6}
                />
              </div>
              <Button type="submit" className="w-full">
                Reset Password
              </Button>
            </form>
          </DialogContent>
        </Dialog>
      </div>
    </Layout>
  );
};

export default UserManagement;
