import { useEffect, useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { BrandLogo } from '@/components/BrandLogo';

const SplashScreen = () => {
  const [progress, setProgress] = useState(0);
  const [exiting, setExiting] = useState(false);
  const { user, loading: authLoading, userRole, getDashboardRoute } = useAuth();
  const navigate = useNavigate();

  const doneRef = useRef(false);

  const doNavigate = (u: typeof user) => {
    if (doneRef.current) return;
    doneRef.current = true;
    setExiting(true);

    const role = userRole || localStorage.getItem('taskvision_user_role');
    let target = u ? getDashboardRoute(role) : '/auth';

    if (u) {
      const savedRedirect = sessionStorage.getItem('taskvision_post_login_redirect');
      if (savedRedirect && savedRedirect.startsWith('/') && !savedRedirect.startsWith('/auth')) {
        sessionStorage.removeItem('taskvision_post_login_redirect');
        target = savedRedirect;
      }
    }

    setTimeout(() => {
      navigate(target, { replace: true });
    }, 150);
  };

  useEffect(() => {
    const start = performance.now();
    const DURATION = 400;
    let raf: number;

    const tick = (now: number) => {
      const elapsed = now - start;
      const pct = Math.min(100, (elapsed / DURATION) * 100);
      setProgress(pct);
      if (pct < 100) {
        raf = requestAnimationFrame(tick);
      }
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    if (authLoading) return;
    if (progress >= 40) {
      doNavigate(user);
    }
  }, [authLoading, user, progress, userRole]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const cap = setTimeout(() => doNavigate(user), 600);
    return () => clearTimeout(cap);
  }, [user]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center bg-background px-6 transition-opacity duration-200 ${
        exiting ? 'opacity-0' : 'opacity-100'
      }`}
    >
      <div className="flex flex-col items-center gap-6 w-full max-w-xs animate-fade-in">
        <BrandLogo variant="stacked" markClassName="h-28 sm:h-32" />

        <p className="text-sm font-medium text-muted-foreground tracking-wide">
          TaskVision Enterprise Workspace
        </p>

        {/* Design Asia + Material Linear Progress */}
        <div className="w-full space-y-2">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-container">
            <div
              className="h-full rounded-full transition-[width] duration-75"
              style={{
                width: `${progress}%`,
                background: 'linear-gradient(90deg, #6FC5ED 0%, #1C86BE 50%, #146794 100%)',
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
};

export default SplashScreen;
