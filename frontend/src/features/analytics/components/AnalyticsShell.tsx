import { RefreshCw, Sparkles } from "lucide-react";
import { useEffect, useId, useMemo, useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { useAuth } from "@/context/auth-context";
import { ICON_STROKE_WIDTH } from "@/lib/layoutTokens";
import { registerForbiddenHandler } from "@/services/api";
import { type UserRole } from "@/types/contracts";
import { useAnalyticsBundle } from "../hooks/useAnalyticsBundle";
import {
  formatDepartmentLabel,
  formatInt,
  getAnalyticsTabElementId,
  getAnalyticsTabPanelElementId,
  getVisibleAnalyticsTabsForRole,
} from "../lib/formatters";
import { type DepartmentKey } from "../schemas/common.schema";
import { selectPhase1AnalyticAiCards } from "../selectors/analyticAiSelectors";
import { type LoadAnalyticsOptions } from "../services/analyticsLoader";
import { EmailDashboardView } from "../views/EmailDashboardView";
import { ExecutiveOverviewView } from "../views/ExecutiveOverviewView";
import { FinanceDashboardView } from "../views/FinanceDashboardView";
import { HrDashboardView } from "../views/HrDashboardView";
import { AnalyticAiDrawer, type AnalyticAiFilter } from "./AnalyticAiDrawer";
import {
  AnalyticsTabs,
  type AnalyticsTabItem,
  type AnalyticsTabKey,
} from "./AnalyticsTabs";
import { DisclosureBanner } from "./DisclosureBanner";

export interface AnalyticsShellProps {
  readonly loadOptions?: Omit<LoadAnalyticsOptions, "signal">;
}

const ALL_TAB_METADATA: readonly {
  readonly key: AnalyticsTabKey;
  readonly label: string;
}[] = [
  { key: "executive", label: "Executive Overview" },
  { key: "finance", label: "Finance" },
  { key: "email", label: "Email" },
  { key: "hr", label: "HR" },
];

export function AnalyticsShell({ loadOptions }: AnalyticsShellProps = {}) {
  const { user } = useAuth();
  const tabsIdPrefix = useId();
  const { status, bundle, reload } = useAnalyticsBundle(loadOptions);

  const [activeTab, setActiveTab] = useState<AnalyticsTabKey>("executive");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerFilter, setDrawerFilter] = useState<AnalyticAiFilter>("all");
  const [forbiddenMessage, setForbiddenMessage] = useState<string | null>(null);

  useEffect(() => {
    registerForbiddenHandler((err) => {
      setForbiddenMessage(err.message);
    });
    return () => {
      registerForbiddenHandler(null);
    };
  }, []);

  // UX-only tab/control visibility derived from finalized P3 Backend Contract (`T16`) role.
  // Standalone test harnesses without an authenticated user fall back to full tab visibility.
  const effectiveRole: UserRole = user?.role ?? "admin";
  const visibleTabKeys = useMemo(
    () => getVisibleAnalyticsTabsForRole(effectiveRole),
    [effectiveRole],
  );

  const visibleDepartments = useMemo<readonly DepartmentKey[]>(
    () =>
      visibleTabKeys.filter(
        (key): key is DepartmentKey => key !== "executive",
      ),
    [visibleTabKeys],
  );

  const effectiveActiveTab: AnalyticsTabKey = visibleTabKeys.includes(activeTab)
    ? activeTab
    : "executive";

  const phase1CardCount = useMemo(() => {
    if (!bundle) return null;
    return selectPhase1AnalyticAiCards(bundle).cards.length;
  }, [bundle]);

  const failedDepartments = useMemo<readonly DepartmentKey[]>(() => {
    if (!bundle) return [];
    const failed: DepartmentKey[] = [];
    if (bundle.finance.status === "error") failed.push("finance");
    if (bundle.email.status === "error") failed.push("email");
    if (bundle.hr.status === "error") failed.push("hr");
    return failed;
  }, [bundle]);

  const tabItems: readonly AnalyticsTabItem[] = useMemo(
    () =>
      ALL_TAB_METADATA.filter((item) => visibleTabKeys.includes(item.key)).map(
        (item) => ({
          key: item.key,
          label: item.label,
          hasError:
            item.key !== "executive" && bundle?.[item.key].status === "error",
        }),
      ),
    [bundle, visibleTabKeys],
  );

  function openAiDrawer(filter: AnalyticAiFilter) {
    setDrawerFilter(filter);
    setDrawerOpen(true);
  }

  function handleHeaderAiClick() {
    const defaultFilter: AnalyticAiFilter =
      effectiveActiveTab === "executive" ? "all" : effectiveActiveTab;
    openAiDrawer(defaultFilter);
  }

  const isPartialFailure =
    status === "ready" &&
    failedDepartments.length > 0 &&
    failedDepartments.length < 3;

  return (
    <section className="relative flex flex-col pb-6">
      {/* Official Workspace Background Layer (`/assets/backgrounds/dashboard-bg.webp`) */}
      <div
        aria-hidden="true"
        data-testid="dashboard-workspace-bg"
        className="pointer-events-none fixed inset-x-0 top-14 bottom-0 z-0 bg-surface-app bg-cover bg-center bg-no-repeat md:top-[60px] lg:start-sidebar-collapsed lg:top-header"
        style={{
          backgroundImage: "url('/assets/backgrounds/dashboard-bg.webp')",
        }}
      />

      {/* Foreground Workspace Stack */}
      <div className="relative z-10 flex flex-col gap-5">
        {/* Band 1: Compact Workspace Header + Access Pill + Internal Tabs */}
        <div className="flex flex-col gap-3.5">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="font-display text-2xl font-semibold tracking-tight text-fg-primary md:text-[26px]">
                Dashboard
              </h1>
              <p className="mt-0.5 font-sans text-sm text-fg-secondary">
                Enterprise analytics at a glance
                {user ? ` — ${user.name}` : ""}.
              </p>
            </div>

            <Button
              variant="outline"
              size="md"
              onClick={handleHeaderAiClick}
              className="border-border-token-default bg-surface-card/90 text-fg-primary shadow-ag-xs hover:border-border-token-gold"
              leftIcon={
                <Sparkles
                  strokeWidth={ICON_STROKE_WIDTH.default}
                  className="h-4 w-4 text-gold-700"
                />
              }
            >
              {phase1CardCount !== null
                ? `Analytic AI (${formatInt(phase1CardCount)})`
                : "Analytic AI"}
            </Button>
          </div>

          <AnalyticsTabs
            activeTab={effectiveActiveTab}
            onTabChange={setActiveTab}
            items={tabItems}
            idPrefix={tabsIdPrefix}
          />
        </div>

        {/* Inline 403 Forbidden Permission Notice (Preserves Active Session) */}
        {forbiddenMessage ? (
          <Alert
            variant="warning"
            role="alert"
            title="Insufficient Permissions"
            description={forbiddenMessage}
            onDismiss={() => setForbiddenMessage(null)}
          />
        ) : null}

        {/* Partial Snapshot Degradation Alert (1 or 2 modules failed) */}
        {isPartialFailure ? (
          <DisclosureBanner
            appearance="alert"
            variant="warning"
            role="alert"
            title="Partial Data Availability"
            description={`Unable to load ${failedDepartments.map(formatDepartmentLabel).join(" and ")} data. Available dashboards continue displaying verified figures only.`}
            action={
              <Button
                variant="outline"
                size="sm"
                onClick={reload}
                leftIcon={
                  <RefreshCw
                    strokeWidth={ICON_STROKE_WIDTH.default}
                    className="h-3.5 w-3.5"
                  />
                }
              >
                Retry Data Load
              </Button>
            }
          />
        ) : null}

        {/* Active Tab Panel */}
        <div
          id={getAnalyticsTabPanelElementId(tabsIdPrefix, effectiveActiveTab)}
          role="tabpanel"
          aria-labelledby={getAnalyticsTabElementId(
            tabsIdPrefix,
            effectiveActiveTab,
          )}
          tabIndex={-1}
          className="focus:outline-none"
        >
          {effectiveActiveTab === "executive" ? (
            <ExecutiveOverviewView
              status={status}
              bundle={bundle}
              onRetry={reload}
              onOpenAiDrawer={openAiDrawer}
              onSelectDepartmentTab={setActiveTab}
              visibleDepartments={visibleDepartments}
            />
          ) : effectiveActiveTab === "finance" ? (
            <FinanceDashboardView
              status={status}
              bundle={bundle}
              onRetry={reload}
              onOpenAiDrawer={openAiDrawer}
            />
          ) : effectiveActiveTab === "email" ? (
            <EmailDashboardView
              status={status}
              bundle={bundle}
              onRetry={reload}
              onOpenAiDrawer={openAiDrawer}
            />
          ) : (
            <HrDashboardView
              status={status}
              bundle={bundle}
              onRetry={reload}
            />
          )}
        </div>
      </div>

      {/* Grounded Phase 1 Analytic AI & Phase 2 Blocked Catalog Drawer */}
      <AnalyticAiDrawer
        open={drawerOpen}
        onOpenChange={setDrawerOpen}
        departmentFilter={drawerFilter}
        onDepartmentFilterChange={setDrawerFilter}
        status={status}
        bundle={bundle}
        onRetry={reload}
      />
    </section>
  );
}

export default AnalyticsShell;
