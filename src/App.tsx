import "./styles/maplibre.css";
import "./styles/pwa-enhancements.css";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { ThemeProvider } from "next-themes";
import { AuthProvider } from "./contexts/AuthContext";
import { PermissionProvider } from "./contexts/PermissionContext";
import { TimerProvider } from "./contexts/TimerContext";
import { TourProvider } from "./contexts/TourContext";
import SystemTourOverlay from "./components/SystemTourOverlay";
import { pwaManager } from "./utils/pwa";
import { useEffect, Suspense, lazy } from "react";
import RootRedirect from "./pages/Root";
import ErrorBoundary from "./components/ErrorBoundary";
import { isSupabaseConfigured } from "@/integrations/supabase/client";

// Route-based code splitting
const Auth = lazy(() => import("./pages/Auth"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const EmployeeDashboard = lazy(() => import("./pages/dashboards/EmployeeDashboard"));
const ManagerDashboard = lazy(() => import("./pages/dashboards/ManagerDashboard"));
const SupervisorDashboard = lazy(() => import("./pages/dashboards/SupervisorDashboard"));
const Tasks = lazy(() => import("./pages/Tasks"));
const Chat = lazy(() => import("./pages/Chat"));
const PettyCash = lazy(() => import("./pages/PettyCash"));
const Inventory = lazy(() => import("./pages/Inventory"));
const Geofences = lazy(() => import("./pages/Geofences"));
const UserManagement = lazy(() => import("./pages/UserManagement"));
const Reports = lazy(() => import("./pages/Reports"));
const Jobs = lazy(() => import("./pages/Jobs"));
const PermissionManagement = lazy(() => import("./pages/PermissionManagement"));
const AdminTeamManagement = lazy(() => import("./pages/AdminTeamManagement"));
const Helpdesk = lazy(() => import("./pages/Helpdesk"));
const HelpdeskAdmin = lazy(() => import("./pages/HelpdeskAdmin"));
const AdminJobReport = lazy(() => import("./pages/AdminJobReport"));
const Invoices = lazy(() => import("./pages/Invoices"));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5, // 5 minutes cache retention for zero unexpected reloads
      gcTime: 1000 * 60 * 15, // 15 minutes in memory
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      retry: 1,
    },
  },
});

const PageFallback = () => (
  <div className="min-h-screen flex flex-col items-center justify-center gap-4 bg-background p-6">
    <div className="h-10 w-10 rounded-full border-[3px] border-primary/20 border-t-primary animate-spin" />
    <p className="text-sm font-medium text-muted-foreground">Loading workspace...</p>
  </div>
);

const MissingEnvScreen = () => (
  <div className="min-h-screen flex items-center justify-center bg-background p-6">
    <div className="w-full max-w-lg rounded-2xl border border-border bg-card p-6 sm:p-8 shadow-lg space-y-5">
      <div className="flex items-center gap-3">
        <img
          src="/icons/design-asia-emblem.png"
          alt="Design Asia Group"
          className="h-10 w-auto object-contain"
        />
        <div>
          <h1 className="text-xl font-bold text-foreground">Environment Configuration Required</h1>
          <p className="text-xs text-muted-foreground">Design Asia Group — TaskVision Workspace</p>
        </div>
      </div>

      <p className="text-sm text-muted-foreground leading-relaxed">
        The app could not connect to Supabase because <code className="px-1.5 py-0.5 rounded bg-muted text-foreground font-mono text-xs">.env</code> is missing{' '}
        <code className="px-1.5 py-0.5 rounded bg-muted text-foreground font-mono text-xs">VITE_SUPABASE_URL</code> or{' '}
        <code className="px-1.5 py-0.5 rounded bg-muted text-foreground font-mono text-xs">VITE_SUPABASE_PUBLISHABLE_KEY</code>.
      </p>

      <div className="rounded-xl bg-muted/70 border border-border p-4 font-mono text-xs text-foreground space-y-1 overflow-x-auto">
        <div className="text-muted-foreground"># Create .env in the project root:</div>
        <div>VITE_SUPABASE_PROJECT_ID="oywlestrprggkaxenxsq"</div>
        <div>VITE_SUPABASE_URL="https://oywlestrprggkaxenxsq.supabase.co"</div>
        <div>VITE_SUPABASE_PUBLISHABLE_KEY="your-supabase-anon-key"</div>
      </div>

      <p className="text-xs text-muted-foreground">
        After saving the <code className="font-mono">.env</code> file, restart <code className="font-mono">npm run dev</code> and refresh this page.
      </p>
    </div>
  </div>
);

const App = () => {
  useEffect(() => {
    if (!isSupabaseConfigured) return;
    // Initialize PWA manager and push notifications (delayed for performance)
    const timer = setTimeout(async () => {
      await pwaManager.init();
    }, 2000);

    return () => clearTimeout(timer);
  }, []);

  if (!isSupabaseConfigured) {
    return (
      <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false} storageKey="dag-theme">
        <MissingEnvScreen />
      </ThemeProvider>
    );
  }

  return (
    <ErrorBoundary>
      <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false} storageKey="dag-theme">
        <QueryClientProvider client={queryClient}>
          <TooltipProvider delayDuration={200}>
            <Toaster />
            <Sonner />
            <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
              <AuthProvider>
                <PermissionProvider>
                  <TimerProvider>
                    <TourProvider>
                      <SystemTourOverlay />
                      <Suspense fallback={<PageFallback />}>
                        <Routes>
                          <Route path="/" element={<RootRedirect />} />
                          <Route path="/auth" element={<Auth />} />
                          <Route path="/dashboard" element={<Dashboard />} />
                          <Route path="/dashboard/admin" element={<Dashboard />} />
                          <Route path="/dashboard/manager" element={<ManagerDashboard />} />
                          <Route path="/dashboard/supervisor" element={<SupervisorDashboard />} />
                          <Route path="/dashboard/employee" element={<EmployeeDashboard />} />
                          <Route path="/tasks" element={<Tasks />} />
                          <Route path="/chat" element={<Chat />} />
                          <Route path="/petty-cash" element={<PettyCash />} />
                          <Route path="/inventory" element={<Inventory />} />
                          <Route path="/geofences" element={<Geofences />} />
                          <Route path="/jobs" element={<Jobs />} />
                          <Route path="/users" element={<UserManagement />} />
                          <Route path="/reports" element={<Reports />} />
                          <Route path="/permissions" element={<PermissionManagement />} />
                          <Route path="/team" element={<AdminTeamManagement />} />
                          <Route path="/helpdesk" element={<Helpdesk />} />
                          <Route path="/helpdesk/admin" element={<HelpdeskAdmin />} />
                          <Route path="/admin-job-report" element={<AdminJobReport />} />
                          <Route path="/invoices" element={<Invoices />} />
                          {/* Catch-all redirect to home */}
                          <Route path="*" element={<RootRedirect />} />
                        </Routes>
                      </Suspense>
                    </TourProvider>
                  </TimerProvider>
                </PermissionProvider>
              </AuthProvider>
            </BrowserRouter>
          </TooltipProvider>
        </QueryClientProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
};

export default App;
