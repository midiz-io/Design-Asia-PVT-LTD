import { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { MaterialIcon } from '@/components/ui/material-icon';
import { BrandLogo } from '@/components/BrandLogo';
import { useAuth } from '@/contexts/AuthContext';
import { useTour } from '@/contexts/TourContext';
import { useNavigate } from 'react-router-dom';
import Alert from '@/utils/alert';
import { z } from 'zod';
import DigitalClock from '@/components/DigitalClock';

const emailSchema = z.string().email({ message: 'Invalid email address' });
const passwordSchema = z.string().min(6, { message: 'Password must be at least 6 characters' });

const Auth = () => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const { signIn, user, userRole, getDashboardRoute, prefetchDashboard } = useAuth();
  const { startTour } = useTour();
  const navigate = useNavigate();

  useEffect(() => {
    if (user && userRole) {
      const savedRedirect = sessionStorage.getItem('taskvision_post_login_redirect');
      if (savedRedirect && savedRedirect.startsWith('/') && !savedRedirect.startsWith('/auth')) {
        sessionStorage.removeItem('taskvision_post_login_redirect');
        navigate(savedRedirect, { replace: true });
      } else {
        navigate(getDashboardRoute(userRole), { replace: true });
      }
    }
  }, [user, userRole, navigate, getDashboardRoute]);

  const handleEmailBlur = () => {
    if (!email) return;
    try {
      emailSchema.parse(email);
      const roleHints = JSON.parse(localStorage.getItem('taskvision_role_hints') || '{}');
      const hintedRole = roleHints[email.toLowerCase()];
      if (hintedRole) {
        prefetchDashboard(hintedRole);
      }
    } catch {
      // Ignore validation errors during prefetch
    }
  };

  const validateForm = () => {
    try {
      emailSchema.parse(email);
      passwordSchema.parse(password);
      return true;
    } catch (error) {
      if (error instanceof z.ZodError) {
        Alert.error('Validation Error', error.errors[0].message);
      }
      return false;
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateForm()) return;

    setLoading(true);
    try {
      const { error } = await signIn(email, password);
      if (error) {
        Alert.error('Login Failed', error.message || 'Invalid email or password');
      }
    } catch {
      Alert.error('Error', 'An unexpected error occurred');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[100dvh] flex flex-col justify-between bg-background px-4 py-6 sm:p-8 relative overflow-hidden">
      {/* Subtle Google 4-color top accent ribbon */}
      <div className="fixed top-0 inset-x-0 h-1 flex z-20">
        <span className="flex-1 bg-[#4285F4]" />
        <span className="flex-1 bg-[#EA4335]" />
        <span className="flex-1 bg-[#FBBC05]" />
        <span className="flex-1 bg-[#34A853]" />
      </div>

      {/* Top-right Guided Tour Launch Button */}
      <div className="w-full max-w-[920px] mx-auto flex justify-end pt-1">
        <Button
          type="button"
          variant="accent"
          size="sm"
          onClick={() => startTour()}
          className="h-10 px-4 rounded-full font-display font-semibold text-sm gap-2 border border-primary/20 shadow-sm hover:shadow"
        >
          <MaterialIcon name="play_circle" filled size={20} className="text-primary" />
          <span>System Tour</span>
        </Button>
      </div>

      {/* Main Google-style Centered Sign-In Card */}
      <div className="flex-1 flex items-center justify-center w-full py-4">
        <div
          data-tour="auth-card"
          className="w-full max-w-[920px] rounded-[28px] bg-card border border-border/80 shadow-lg overflow-hidden"
        >
          <div className="grid grid-cols-1 md:grid-cols-2">
            {/* Left Info Panel */}
            <div className="p-6 sm:p-10 md:p-11 flex flex-col justify-between gap-6 border-b md:border-b-0 md:border-r border-border/70 bg-surface-container/35">
              <div className="space-y-5">
                <div className="flex flex-col items-start gap-3">
                  <BrandLogo variant="stacked" markClassName="h-20 sm:h-24" />
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-primary-container/70 text-primary-on-container px-3 py-1 text-xs font-display font-semibold">
                    <MaterialIcon name="workspaces" size={15} filled />
                    TaskVision Enterprise Workspace
                  </span>
                </div>

                <div className="space-y-2 pt-1">
                  <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-foreground">
                    Sign in
                  </h1>
                  <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
                    Use your Design Asia Group workspace account to manage tasks, jobs, invoices, and team updates.
                  </p>
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  {[
                    { icon: 'task_alt', label: 'Task Tracking' },
                    { icon: 'work', label: 'Jobs & Reports' },
                    { icon: 'forum', label: 'Team Chat' },
                  ].map((chip) => (
                    <span
                      key={chip.label}
                      className="inline-flex items-center gap-1.5 rounded-full bg-card border border-border/80 px-3 py-1.5 text-xs font-medium text-foreground"
                    >
                      <MaterialIcon name={chip.icon} size={16} className="text-primary" />
                      {chip.label}
                    </span>
                  ))}
                </div>
              </div>

              <DigitalClock />
            </div>

            {/* Right Sign-In Form Panel */}
            <div className="p-6 sm:p-10 md:p-11 flex flex-col justify-center">
              <form onSubmit={handleSubmit} className="space-y-5">
                <div className="space-y-2">
                  <Label htmlFor="email" className="text-sm font-medium text-foreground">
                    Email address
                  </Label>
                  <div className="relative">
                    <MaterialIcon
                      name="mail"
                      size={20}
                      className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none"
                    />
                    <Input
                      id="email"
                      type="email"
                      placeholder="name@designasia.biz"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      onBlur={handleEmailBlur}
                      required
                      autoComplete="email"
                      className="h-12 pl-11 pr-4 rounded-xl text-base"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="password" className="text-sm font-medium text-foreground">
                    Password
                  </Label>
                  <div className="relative">
                    <MaterialIcon
                      name="lock"
                      size={20}
                      className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none"
                    />
                    <Input
                      id="password"
                      type={showPassword ? 'text' : 'password'}
                      placeholder="Enter your password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      onFocus={handleEmailBlur}
                      required
                      autoComplete="current-password"
                      className="h-12 pl-11 pr-12 rounded-xl text-base"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute inset-y-0 right-1 px-2.5 flex items-center text-muted-foreground hover:text-foreground transition-colors rounded-full"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      <MaterialIcon name={showPassword ? 'visibility_off' : 'visibility'} size={20} />
                    </button>
                  </div>
                </div>

                <div className="pt-2">
                  <Button
                    type="submit"
                    size="lg"
                    className="w-full h-12 rounded-full text-base font-semibold shadow-primary"
                    disabled={loading}
                    onMouseEnter={() => {
                      if (email) {
                        const roleHints = JSON.parse(localStorage.getItem('taskvision_role_hints') || '{}');
                        const hintedRole = roleHints[email.toLowerCase()];
                        if (hintedRole) prefetchDashboard(hintedRole);
                      }
                    }}
                  >
                    {loading ? (
                      <span className="flex items-center gap-2.5">
                        <span className="h-4 w-4 rounded-full border-2 border-white/40 border-t-white animate-spin" />
                        Signing in...
                      </span>
                    ) : (
                      <>
                        <span>Sign in to Workspace</span>
                        <MaterialIcon name="arrow_forward" size={20} />
                      </>
                    )}
                  </Button>
                </div>

                <div className="pt-3">
                  <div className="flex items-center justify-center gap-2 rounded-full bg-surface-container/80 px-4 py-2.5 text-xs font-medium text-muted-foreground">
                    <MaterialIcon name="verified_user" size={17} className="text-success" filled />
                    <span>Protected by encrypted enterprise authentication</span>
                  </div>
                </div>
              </form>
            </div>
          </div>
        </div>
      </div>

      {/* Clean Footer */}
      <footer className="w-full pt-4 text-center text-xs text-muted-foreground">
        <p>© {new Date().getFullYear()} Design Asia Group (Pvt) Ltd. All rights reserved.</p>
      </footer>
    </div>
  );
};

export default Auth;
