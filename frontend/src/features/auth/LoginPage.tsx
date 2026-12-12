import { zodResolver } from "@hookform/resolvers/zod";
import {
  AlertCircle,
  ArrowRight,
  Eye,
  EyeOff,
  Lock,
  Mail,
  ShieldCheck,
} from "lucide-react";
import {
  lazy,
  Suspense,
  useRef,
  useState,
  useSyncExternalStore,
  type FocusEvent,
} from "react";
import { useForm } from "react-hook-form";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { Label } from "@/components/ui/Label";
import { useAuth } from "@/context/auth-context";
import { LoginSplitLayout } from "@/features/auth/LoginSplitLayout";
import {
  LoginFormSchema,
  mapLoginErrorToMessage,
  resolveRedirectTarget,
  type LoginFormValues,
} from "@/features/auth/loginHelpers";
import { appConfig } from "@/lib/config";
import { MOCK_DEMO_CREDENTIALS } from "@/services/mocks";
import type { LoginRequest } from "@/types/contracts";

const LazyNeuralBrainCanvas = lazy(
  () => import("@/features/auth/NeuralBrainCanvas"),
);

export interface LoginPageProps {
  readonly useMock?: boolean;
}

type PendingSource = "credentials" | "demo" | null;

const DESKTOP_MEDIA_QUERY = "(min-width: 1024px)";
const REDUCED_MOTION_MEDIA_QUERY = "(prefers-reduced-motion: reduce)";

function evaluateShouldRenderNeuralBrain(): boolean {
  if (
    typeof window === "undefined" ||
    typeof window.matchMedia !== "function"
  ) {
    return false;
  }
  const isDesktop = window.matchMedia(DESKTOP_MEDIA_QUERY).matches;
  const prefersReducedMotion = window.matchMedia(
    REDUCED_MOTION_MEDIA_QUERY,
  ).matches;
  return isDesktop && !prefersReducedMotion;
}

function subscribeNeuralBrainMediaQueries(onStoreChange: () => void): () => void {
  if (
    typeof window === "undefined" ||
    typeof window.matchMedia !== "function"
  ) {
    return () => {};
  }

  const desktopMql = window.matchMedia(DESKTOP_MEDIA_QUERY);
  const motionMql = window.matchMedia(REDUCED_MOTION_MEDIA_QUERY);

  desktopMql.addEventListener("change", onStoreChange);
  motionMql.addEventListener("change", onStoreChange);

  return () => {
    desktopMql.removeEventListener("change", onStoreChange);
    motionMql.removeEventListener("change", onStoreChange);
  };
}

function getServerNeuralBrainSnapshot(): boolean {
  return false;
}

function useShouldRenderNeuralBrain(): boolean {
  return useSyncExternalStore(
    subscribeNeuralBrainMediaQueries,
    evaluateShouldRenderNeuralBrain,
    getServerNeuralBrainSnapshot,
  );
}

export function LoginPage({ useMock = appConfig.useMock }: LoginPageProps = {}) {
  const { isAuthenticated, isSubmitting, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const shouldRenderNeuralBrain = useShouldRenderNeuralBrain();

  const [authError, setAuthError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [logoFailed, setLogoFailed] = useState(false);
  const [isInputFocused, setIsInputFocused] = useState(false);
  const [pendingSource, setPendingSource] = useState<PendingSource>(null);
  const inFlightRef = useRef(false);

  const redirectTarget = resolveRedirectTarget(location.state);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(LoginFormSchema),
    mode: "onBlur",
    reValidateMode: "onChange",
    defaultValues: {
      email: "",
      password: "",
    },
  });

  if (isAuthenticated) {
    return <Navigate to={redirectTarget} replace />;
  }

  const isBusy = isSubmitting || pendingSource !== null;
  const isCredentialsLoading =
    pendingSource === "credentials" || (isSubmitting && pendingSource === null);
  const isDemoLoading = pendingSource === "demo";

  async function executeSignIn(
    credentials: LoginRequest,
    source: Exclude<PendingSource, null>,
  ) {
    if (inFlightRef.current || isSubmitting) {
      return;
    }

    inFlightRef.current = true;
    setPendingSource(source);
    setAuthError(null);

    try {
      await login(credentials);
      navigate(redirectTarget, { replace: true });
    } catch (error: unknown) {
      setAuthError(mapLoginErrorToMessage(error));
    } finally {
      inFlightRef.current = false;
      setPendingSource(null);
    }
  }

  function onSubmit(values: LoginFormValues) {
    return executeSignIn(values, "credentials");
  }

  function handleDemoSignIn() {
    return executeSignIn(MOCK_DEMO_CREDENTIALS, "demo");
  }

  function handleFieldGroupFocusCapture() {
    setIsInputFocused(true);
  }

  function handleFieldGroupBlurCapture(event: FocusEvent<HTMLDivElement>) {
    const nextFocused = event.relatedTarget;
    if (
      nextFocused instanceof Node &&
      event.currentTarget.contains(nextFocused)
    ) {
      return;
    }
    setIsInputFocused(false);
  }

  const emailErrorId = errors.email?.message ? "login-email-error" : undefined;
  const passwordErrorId = errors.password?.message
    ? "login-password-error"
    : undefined;

  const skipLink = (
    <a
      href="#main-content"
      className="sr-only focus:not-sr-only focus:fixed focus:start-4 focus:top-4 focus:z-70 focus:rounded-md focus:bg-navy-900 focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-fg-inverse focus:shadow-ag-md focus:outline-none focus:ring-2 focus:ring-border-token-focus-dark"
    >
      Skip to main content
    </a>
  );

  const heroVisual = shouldRenderNeuralBrain ? (
    <Suspense fallback={null}>
      <LazyNeuralBrainCanvas isInputFocused={isInputFocused} />
    </Suspense>
  ) : null;

  const brandContent = (
    <>
      <div className="flex items-center -translate-x-16 -translate-y-8">
        {!logoFailed ? (
          <img
            src="/assets/logos/logo-full.png"
            alt="Agentica"
            onError={() => setLogoFailed(true)}
            className="h-12 w-auto object-contain sm:h-14 lg:h-30"
          />
        ) : (
          <span className="font-display text-xl font-semibold tracking-tight text-fg-inverse">
            Agentica
          </span>
        )}
        <span className="sr-only">Multi-Agent AI Enterprise Platform</span>
      </div>

      <div className="hidden lg:mt-auto lg:flex lg:max-w-lg lg:flex-col lg:gap-2.5">
        <p className="font-display text-3xl leading-tight font-semibold tracking-tight text-fg-inverse xl:text-4xl">
          Smarter Agents.
          <span className="block">
            Greater{" "}
            <span className="text-fg-gold-accent">Possibilities.</span>
          </span>
        </p>
        <p className="font-sans text-sm leading-relaxed text-fg-inverse-muted xl:text-base">
          Autonomous multi-agent intelligence for enterprise operations.
        </p>
      </div>
    </>
  );

  return (
    <LoginSplitLayout
      skipLink={skipLink}
      brandContent={brandContent}
      heroVisual={heroVisual}
    >
      <main
        id="main-content"
        tabIndex={-1}
        className="flex flex-1 flex-col focus:outline-none"
      >
        {useMock ? (
          <div className="flex items-center justify-end px-5 pt-4 sm:px-8 sm:pt-6 lg:px-8 lg:pt-7 xl:px-10">
            <Badge variant="warning" role="status" dot>
              Mock data
            </Badge>
          </div>
        ) : null}

        <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-8 sm:px-6 sm:py-10 lg:px-6 lg:py-8 xl:px-4">
          <Card className="w-full rounded-xl border-border-token-subtle bg-surface-card shadow-ag-lg">
            <CardHeader className="items-center gap-2 pb-5 text-center">
              <CardTitle
                as="h1"
                className="font-display text-2xl font-bold tracking-tight text-fg-primary sm:text-[26px]"
              >
                Sign In
              </CardTitle>
              <CardDescription className="max-w-xs text-center text-[13px] leading-relaxed text-fg-secondary sm:text-sm">
                Enter your enterprise credentials to access your Agentica
                workspace.
              </CardDescription>
            </CardHeader>

            <CardContent className="flex flex-col gap-5">
              {authError ? (
                <Alert
                  variant="error"
                  title="Authentication failed"
                  description={authError}
                />
              ) : null}

              <form
                noValidate
                onSubmit={(event) => void handleSubmit(onSubmit)(event)}
                className="flex flex-col gap-4"
              >
                <div
                  onFocusCapture={handleFieldGroupFocusCapture}
                  onBlurCapture={handleFieldGroupBlurCapture}
                  className="flex flex-col gap-4"
                >
                  <div className="flex flex-col">
                    <Label htmlFor="login-email" required>
                      Email address
                    </Label>
                    <Input
                      id="login-email"
                      type="email"
                      inputMode="email"
                      autoComplete="email"
                      placeholder="name@agentica.ai"
                      size="lg"
                      disabled={isBusy}
                      hasError={Boolean(errors.email)}
                      aria-describedby={emailErrorId}
                      leftIcon={
                        <Mail strokeWidth={1.75} className="h-4 w-4" />
                      }
                      {...register("email")}
                    />
                    {errors.email?.message ? (
                      <p
                        id="login-email-error"
                        aria-live="polite"
                        className="mt-1.5 flex items-center gap-1.5 font-sans text-xs font-medium text-status-error-fg"
                      >
                        <AlertCircle
                          aria-hidden="true"
                          strokeWidth={1.75}
                          className="h-3.5 w-3.5 shrink-0"
                        />
                        <span>{errors.email.message}</span>
                      </p>
                    ) : null}
                  </div>

                  <div className="flex flex-col">
                    <Label htmlFor="login-password" required>
                      Password
                    </Label>
                    <Input
                      id="login-password"
                      type={showPassword ? "text" : "password"}
                      autoComplete="current-password"
                      placeholder="Enter your password"
                      size="lg"
                      disabled={isBusy}
                      hasError={Boolean(errors.password)}
                      aria-describedby={passwordErrorId}
                      leftIcon={
                        <Lock strokeWidth={1.75} className="h-4 w-4" />
                      }
                      rightAdornment={
                        <button
                          type="button"
                          disabled={isBusy}
                          aria-label={
                            showPassword ? "Hide password" : "Show password"
                          }
                          aria-pressed={showPassword}
                          onClick={() => setShowPassword((prev) => !prev)}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-sm text-fg-muted transition-all duration-ag-fast hover:bg-gold-500/10 hover:text-gold-500 hover:ring-1 hover:ring-gold-500/30 active:bg-gold-500/15 active:ring-1 active:ring-gold-500/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-500 motion-reduce:transition-none disabled:cursor-not-allowed disabled:text-fg-disabled disabled:hover:bg-transparent disabled:hover:ring-0"
                        >
                          {showPassword ? (
                            <EyeOff
                              aria-hidden="true"
                              strokeWidth={1.75}
                              className="h-4 w-4"
                            />
                          ) : (
                            <Eye
                              aria-hidden="true"
                              strokeWidth={1.75}
                              className="h-4 w-4"
                            />
                          )}
                        </button>
                      }
                      {...register("password")}
                    />
                    {errors.password?.message ? (
                      <p
                        id="login-password-error"
                        aria-live="polite"
                        className="mt-1.5 flex items-center gap-1.5 font-sans text-xs font-medium text-status-error-fg"
                      >
                        <AlertCircle
                          aria-hidden="true"
                          strokeWidth={1.75}
                          className="h-3.5 w-3.5 shrink-0"
                        />
                        <span>{errors.password.message}</span>
                      </p>
                    ) : null}
                  </div>
                </div>

                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  isLoading={isCredentialsLoading}
                  disabled={isBusy}
                  rightIcon={
                    <ArrowRight
                      strokeWidth={1.75}
                      className="h-4 w-4 rtl:rotate-180"
                    />
                  }
                  className="relative mt-1 w-full overflow-hidden border border-transparent transition-all duration-300 before:pointer-events-none before:absolute before:inset-0 before:-translate-x-full before:bg-gradient-to-r before:from-transparent before:via-gold-100/55 before:to-transparent before:transition-transform before:duration-500 rtl:before:translate-x-full enabled:hover:border-gold-500 enabled:hover:bg-gradient-to-r enabled:hover:from-gold-500 enabled:hover:via-gold-100 enabled:hover:to-gold-500 enabled:hover:text-fg-primary enabled:hover:shadow-lg enabled:hover:shadow-gold-500/45 enabled:hover:ring-2 enabled:hover:ring-gold-100/90 enabled:hover:before:translate-x-full rtl:enabled:hover:before:-translate-x-full enabled:active:scale-[0.99] enabled:active:border-gold-500 enabled:active:bg-gradient-to-r enabled:active:from-gold-500 enabled:active:via-gold-100 enabled:active:to-gold-500 enabled:active:text-fg-primary enabled:active:shadow-xl enabled:active:shadow-gold-500/65"
                >
                  Sign In
                </Button>
              </form>

              {useMock ? (
                <div className="flex flex-col gap-3 pt-1">
                  <div className="rounded-md border border-gold-500/25 bg-gold-100/65 px-3.5 py-2.5">
                    <p className="font-sans text-xs leading-relaxed text-fg-secondary">
                      <span className="font-semibold text-fg-primary">
                        Development mock mode active:
                      </span>{" "}
                      Sign in uses simulated workspace credentials through the
                      standard session flow.
                    </p>
                  </div>

                  <Button
                    type="button"
                    variant="outline"
                    size="lg"
                    isLoading={isDemoLoading}
                    disabled={isBusy}
                    onClick={() => void handleDemoSignIn()}
                    rightIcon={
                      <ArrowRight
                        strokeWidth={1.75}
                        className="h-4 w-4 rtl:rotate-180"
                      />
                    }
                    className="relative w-full overflow-hidden transition-all duration-300 before:pointer-events-none before:absolute before:inset-0 before:-translate-x-full before:bg-gradient-to-r before:from-transparent before:via-gold-100/75 before:to-transparent before:transition-transform before:duration-500 rtl:before:translate-x-full enabled:hover:border-gold-500 enabled:hover:bg-gradient-to-r enabled:hover:from-gold-100/85 enabled:hover:via-surface-card enabled:hover:to-gold-100/85 enabled:hover:text-fg-primary enabled:hover:shadow-lg enabled:hover:shadow-gold-500/40 enabled:hover:ring-2 enabled:hover:ring-gold-100 enabled:hover:before:translate-x-full rtl:enabled:hover:before:-translate-x-full enabled:active:scale-[0.99] enabled:active:border-gold-500 enabled:active:from-gold-500/45 enabled:active:via-surface-card enabled:active:to-gold-500/45 enabled:active:shadow-xl enabled:active:shadow-gold-500/60"
                  >
                    Continue with Demo Account
                  </Button>
                </div>
              ) : null}
            </CardContent>
          </Card>

          <div className="mt-5 flex items-center justify-center gap-1.5 text-center">
            <ShieldCheck
              aria-hidden="true"
              strokeWidth={1.75}
              className="h-4 w-4 shrink-0 text-slate-brand-600"
            />
            <span className="font-sans text-xs text-fg-secondary">
              Authenticated workspace access · Role-enforced session security
            </span>
          </div>
        </div>
      </main>
    </LoginSplitLayout>
  );
}
