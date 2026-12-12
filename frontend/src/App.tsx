import { MotionConfig } from "framer-motion";
import { lazy, Suspense, type ReactNode } from "react";
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
} from "react-router-dom";
import { AppShell } from "@/components/layout/AppShell";
import { Skeleton } from "@/components/ui/Skeleton";
import { Toaster } from "@/components/ui/Toaster";
import { AuthProvider } from "@/context/AuthContext";
import { useAuth } from "@/context/auth-context";
import { ResultProvider } from "@/context/ResultContext";
import { LoginPage } from "@/features/auth/LoginPage";
import { appConfig } from "@/lib/config";

const LazyAnalyticsShell = lazy(
  () => import("@/features/analytics/components/AnalyticsShell"),
);

const LazyUploadPage = lazy(() => import("@/features/upload/UploadPage"));
const LazyResultsPage = lazy(() => import("@/features/results/ResultsPage"));
const LazyChatPage = lazy(() => import("@/features/chat/ChatPage"));

function RequireAuth({ children }: { readonly children: ReactNode }) {
  const { isAuthenticated } = useAuth();
  const location = useLocation();

  if (!isAuthenticated) {
    return (
      <Navigate
        to="/login"
        replace
        state={{ from: location.pathname }}
      />
    );
  }

  return <>{children}</>;
}

function RouteLoadingFallback({ title }: { readonly title: string }) {
  return (
    <section className="flex flex-col gap-6" aria-busy="true">
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-fg-primary">
          {title}
        </h1>
      </div>
      <Skeleton className="h-56 w-full rounded-xl" />
      <Skeleton className="h-24 w-full rounded-xl" />
    </section>
  );
}

function DashboardRouteFallback() {
  return (
    <section className="relative isolate flex flex-col gap-8 pb-8" aria-busy="true">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-14 bottom-0 z-0 bg-surface-app bg-cover bg-center bg-no-repeat md:top-[60px] lg:start-sidebar-collapsed lg:top-header"
        style={{
          backgroundImage: "url('/assets/backgrounds/dashboard-bg.webp')",
        }}
      />
      <div className="relative z-10 flex flex-col gap-8">
        <div>
          <span className="font-sans text-xs font-semibold tracking-wider text-fg-muted uppercase">
            Phase 1 Static Intelligence · Ceiling L1–L2
          </span>
          <h1 className="mt-1 font-display text-2xl font-semibold tracking-tight text-fg-primary md:text-[28px]">
            Dashboard
          </h1>
          <p className="mt-1 font-sans text-sm text-fg-secondary">
            Loading Executive &amp; Departmental Intelligence...
          </p>
        </div>
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4">
          <Skeleton className="h-44 w-full rounded-xl" />
          <Skeleton className="h-44 w-full rounded-xl" />
          <Skeleton className="h-44 w-full rounded-xl" />
          <Skeleton className="h-44 w-full rounded-xl" />
        </div>
      </div>
    </section>
  );
}

export function AppRoutes({
  useMock = appConfig.useMock,
}: {
  readonly useMock?: boolean;
}) {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage useMock={useMock} />} />
      <Route
        element={
          <RequireAuth>
            <AppShell useMock={useMock} />
          </RequireAuth>
        }
      >
        <Route index element={<Navigate to="/dashboard" replace />} />
        <Route
          path="/dashboard"
          element={
            <Suspense fallback={<DashboardRouteFallback />}>
              <LazyAnalyticsShell />
            </Suspense>
          }
        />
        <Route
          path="/upload"
          element={
            <Suspense fallback={<RouteLoadingFallback title="Upload" />}>
              <LazyUploadPage useMock={useMock} />
            </Suspense>
          }
        />
        <Route
          path="/results"
          element={
            <Suspense fallback={<RouteLoadingFallback title="Processing Results" />}>
              <LazyResultsPage useMock={useMock} />
            </Suspense>
          }
        />
        <Route
          path="/chat"
          element={
            <Suspense fallback={<RouteLoadingFallback title="AI Chat Assistant" />}>
              <LazyChatPage useMock={useMock} />
            </Suspense>
          }
        />
      </Route>
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );
}

export interface AppProps {
  readonly useMock?: boolean;
}

export function App({ useMock = appConfig.useMock }: AppProps = {}) {
  return (
    <MotionConfig reducedMotion="user">
      <BrowserRouter>
        <AuthProvider useMock={useMock}>
          <ResultProvider>
            <Toaster />
            <AppRoutes useMock={useMock} />
          </ResultProvider>
        </AuthProvider>
      </BrowserRouter>
    </MotionConfig>
  );
}

export default App;
