import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import {
  formatCategoryDepartmentLabel,
  formatInt,
  formatPct,
  formatUsd,
} from "../lib/formatters";
import { type AnalyticAiEvidencePayload } from "../selectors/analyticAiSelectors";
import { FinanceWhatIfSimulator } from "./FinanceWhatIfSimulator";

export interface EvidencePayloadViewProps {
  readonly payload: AnalyticAiEvidencePayload;
}

export function EvidencePayloadView({ payload }: EvidencePayloadViewProps) {
  switch (payload.kind) {
    case "FIN-A09": {
      const topRows = payload.top20BySpend.slice(0, 5);
      return (
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-3">
            <Card variant="subtle" className="p-3">
              <div className="text-xs text-fg-secondary">
                Weighted Avg Unit Price
              </div>
              <div className="mt-1 font-mono text-base font-bold tabular-nums text-fg-primary">
                {formatUsd(payload.weightedAvgUnitPrice)}
              </div>
            </Card>
            <Card variant="subtle" className="p-3">
              <div className="text-xs text-fg-secondary">Median Unit Price</div>
              <div className="mt-1 font-mono text-base font-bold tabular-nums text-fg-primary">
                {formatUsd(payload.medianUnitPrice)}
              </div>
            </Card>
          </div>

          <div className="overflow-x-auto rounded-md border border-border-token-subtle bg-surface-card">
            <table className="w-full border-collapse text-start font-sans text-xs">
              <caption className="sr-only">
                Top 5 products by invoice spend and unit-price dispersion
              </caption>
              <thead>
                <tr className="border-b border-border-token-subtle bg-surface-subtle text-fg-secondary">
                  <th scope="col" className="px-2.5 py-1.5 font-semibold">
                    Product ID
                  </th>
                  <th
                    scope="col"
                    className="px-2.5 py-1.5 text-end font-semibold"
                  >
                    Spend
                  </th>
                  <th
                    scope="col"
                    className="px-2.5 py-1.5 text-end font-semibold"
                  >
                    Weighted Price
                  </th>
                  <th
                    scope="col"
                    className="px-2.5 py-1.5 text-end font-semibold"
                  >
                    Outliers
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-token-subtle">
                {topRows.map((row) => (
                  <tr key={row.productId}>
                    <td className="px-2.5 py-1.5 font-mono font-medium">
                      #{row.productId}
                    </td>
                    <td className="px-2.5 py-1.5 text-end font-mono tabular-nums">
                      {formatUsd(row.spend)}
                    </td>
                    <td className="px-2.5 py-1.5 text-end font-mono tabular-nums">
                      {formatUsd(row.weightedUnitPrice)}
                    </td>
                    <td className="px-2.5 py-1.5 text-end font-mono tabular-nums">
                      {formatInt(row.withinProductOutliers)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      );
    }

    case "FIN-A12": {
      const inv = payload.investigation;
      const sampleCases = inv.topWithinProductCases.slice(0, 4);
      return (
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <Card variant="subtle" className="p-2.5">
              <div className="text-xs text-fg-secondary">Global Amt Outliers</div>
              <div className="mt-0.5 font-mono text-sm font-bold tabular-nums">
                {formatInt(inv.globalAmountOutlierCount)}
              </div>
              <div className="text-xs text-fg-muted">
                IQR &gt; {formatUsd(inv.globalAmountIqrUpper)}
              </div>
            </Card>
            <Card variant="subtle" className="p-2.5">
              <div className="text-xs text-fg-secondary">Global Unit Flagged</div>
              <div className="mt-0.5 font-mono text-sm font-bold tabular-nums">
                {formatInt(inv.globalUnitPriceFlaggedCount)}
              </div>
              <div className="text-xs text-fg-muted">
                IQR &gt; {formatUsd(inv.globalUnitPriceIqrUpper)}
              </div>
            </Card>
            <Card variant="subtle" className="p-2.5">
              <div className="text-xs text-fg-secondary">Within-Product</div>
              <div className="mt-0.5 font-mono text-sm font-bold tabular-nums">
                {formatInt(inv.withinProductOutlierCount)}
              </div>
            </Card>
            <Card variant="subtle" className="p-2.5">
              <div className="text-xs text-fg-secondary">Vendor × Product</div>
              <div className="mt-0.5 font-mono text-sm font-bold tabular-nums">
                {formatInt(inv.withinVendorProductOutlierCount)}
              </div>
            </Card>
          </div>

          {sampleCases.length > 0 ? (
            <div className="overflow-x-auto rounded-md border border-border-token-subtle bg-surface-card">
              <table className="w-full border-collapse text-start font-sans text-xs">
                <caption className="sr-only">
                  Top within-product unit-price outlier invoices
                </caption>
                <thead>
                  <tr className="border-b border-border-token-subtle bg-surface-subtle text-fg-secondary">
                    <th scope="col" className="px-2.5 py-1.5 font-semibold">
                      Invoice
                    </th>
                    <th scope="col" className="px-2.5 py-1.5 font-semibold">
                      Vendor
                    </th>
                    <th
                      scope="col"
                      className="px-2.5 py-1.5 text-end font-semibold"
                    >
                      Unit Price
                    </th>
                    <th
                      scope="col"
                      className="px-2.5 py-1.5 text-end font-semibold"
                    >
                      Ratio
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-token-subtle">
                  {sampleCases.map((c) => (
                    <tr key={c.invoiceNumber}>
                      <td className="px-2.5 py-1.5 font-mono">
                        {c.invoiceNumber}
                      </td>
                      <td className="px-2.5 py-1.5">{c.vendor}</td>
                      <td className="px-2.5 py-1.5 text-end font-mono tabular-nums">
                        {formatUsd(c.unitPrice)}
                      </td>
                      <td className="px-2.5 py-1.5 text-end font-mono tabular-nums">
                        {c.ratioToWeighted.toFixed(2)}x
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}

          <p className="font-sans text-xs leading-relaxed text-fg-secondary">
            {inv.scientificNote}
          </p>
        </div>
      );
    }

    case "FIN-V13": {
      return <FinanceWhatIfSimulator baselines={payload.baselines} />;
    }

    case "EML-S03": {
      const { charLength, wordCount } = payload.lengthDistribution;
      const rows = [
        {
          metric: "Characters (Ham)",
          count: charLength.ham.count,
          mean: charLength.ham.mean,
          median: charLength.ham.median,
          p90: charLength.ham.p90,
        },
        {
          metric: "Characters (Spam)",
          count: charLength.spam.count,
          mean: charLength.spam.mean,
          median: charLength.spam.median,
          p90: charLength.spam.p90,
        },
        {
          metric: "Words (Ham)",
          count: wordCount.ham.count,
          mean: wordCount.ham.mean,
          median: wordCount.ham.median,
          p90: wordCount.ham.p90,
        },
        {
          metric: "Words (Spam)",
          count: wordCount.spam.count,
          mean: wordCount.spam.mean,
          median: wordCount.spam.median,
          p90: wordCount.spam.p90,
        },
      ];
      return (
        <div className="overflow-x-auto rounded-md border border-border-token-subtle bg-surface-card">
          <table className="w-full border-collapse text-start font-sans text-xs">
            <caption className="sr-only">
              Stage 1 Ham vs. Spam character and word length distributions
            </caption>
            <thead>
              <tr className="border-b border-border-token-subtle bg-surface-subtle text-fg-secondary">
                <th scope="col" className="px-2.5 py-1.5 font-semibold">
                  Distribution
                </th>
                <th scope="col" className="px-2.5 py-1.5 text-end font-semibold">
                  Records
                </th>
                <th scope="col" className="px-2.5 py-1.5 text-end font-semibold">
                  Mean
                </th>
                <th scope="col" className="px-2.5 py-1.5 text-end font-semibold">
                  Median
                </th>
                <th scope="col" className="px-2.5 py-1.5 text-end font-semibold">
                  P90
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-token-subtle">
              {rows.map((r) => (
                <tr key={r.metric}>
                  <td className="px-2.5 py-1.5 font-medium">{r.metric}</td>
                  <td className="px-2.5 py-1.5 text-end font-mono tabular-nums">
                    {formatInt(r.count)}
                  </td>
                  <td className="px-2.5 py-1.5 text-end font-mono tabular-nums">
                    {r.mean.toFixed(1)}
                  </td>
                  <td className="px-2.5 py-1.5 text-end font-mono tabular-nums">
                    {r.median.toFixed(1)}
                  </td>
                  <td className="px-2.5 py-1.5 text-end font-mono tabular-nums">
                    {r.p90.toFixed(1)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }

    case "EML-A06": {
      return (
        <div className="overflow-x-auto rounded-md border border-border-token-subtle bg-surface-card">
          <table className="w-full border-collapse text-start font-sans text-xs">
            <caption className="sr-only">
              Stage 2 external threat and spoofed sender domains
            </caption>
            <thead>
              <tr className="border-b border-border-token-subtle bg-surface-subtle text-fg-secondary">
                <th scope="col" className="px-2.5 py-1.5 font-semibold">
                  Sender Domain
                </th>
                <th scope="col" className="px-2.5 py-1.5 font-semibold">
                  Threat Class
                </th>
                <th scope="col" className="px-2.5 py-1.5 text-end font-semibold">
                  Emails
                </th>
                <th scope="col" className="px-2.5 py-1.5 text-end font-semibold">
                  Spam Share
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-token-subtle">
              {payload.externalThreatDomains.map((d) => (
                <tr key={d.senderDomain}>
                  <td className="px-2.5 py-1.5 font-mono">{d.senderDomain}</td>
                  <td className="px-2.5 py-1.5">
                    <Badge
                      variant={d.isBecSpoofing ? "warning" : "neutral"}
                      shape="tag"
                      size="sm"
                    >
                      {d.threatType}
                    </Badge>
                  </td>
                  <td className="px-2.5 py-1.5 text-end font-mono tabular-nums">
                    {formatInt(d.count)}
                  </td>
                  <td className="px-2.5 py-1.5 text-end font-mono tabular-nums">
                    {formatPct(d.shareOfSpamPct)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }

    case "EML-A07": {
      return (
        <div className="overflow-x-auto rounded-md border border-border-token-subtle bg-surface-card">
          <table className="w-full border-collapse text-start font-sans text-xs">
            <caption className="sr-only">
              Stage 2 routing template diversity audit by category
            </caption>
            <thead>
              <tr className="border-b border-border-token-subtle bg-surface-subtle text-fg-secondary">
                <th scope="col" className="px-2.5 py-1.5 font-semibold">
                  Category
                </th>
                <th scope="col" className="px-2.5 py-1.5 text-end font-semibold">
                  Records
                </th>
                <th scope="col" className="px-2.5 py-1.5 text-end font-semibold">
                  Subject Div.
                </th>
                <th scope="col" className="px-2.5 py-1.5 text-end font-semibold">
                  Template Div.
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-token-subtle">
              {payload.templateDiversityAudit.map((row) => (
                <tr key={`${row.category}-${row.source}`}>
                  <td className="px-2.5 py-1.5 font-medium">
                    {formatCategoryDepartmentLabel(row.category)}
                  </td>
                  <td className="px-2.5 py-1.5 text-end font-mono tabular-nums">
                    {formatInt(row.recordCount)}
                  </td>
                  <td className="px-2.5 py-1.5 text-end font-mono tabular-nums">
                    {formatPct(row.subjectDiversityPct)}
                  </td>
                  <td className="px-2.5 py-1.5 text-end font-mono tabular-nums">
                    {formatPct(row.normalizedTemplateDiversityPct)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }

    case "EML-V01": {
      const b = payload.benchmark;
      return (
        <div className="flex flex-col gap-2.5">
          <Card variant="subtle" className="p-3">
            <div className="font-display text-xl font-bold tabular-nums text-fg-primary">
              {formatPct(b.ratioPct)}
            </div>
            <div className="mt-1 font-mono text-xs tabular-nums text-fg-secondary">
              {b.formula}
            </div>
            <div className="mt-1.5 text-xs text-fg-secondary">
              {b.interpretation}
            </div>
          </Card>
          <ul className="flex list-disc flex-col gap-1 ps-5 font-sans text-xs text-fg-secondary">
            {b.whatCannotBeConcluded.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      );
    }

    case "HR-S04": {
      return (
        <div className="overflow-x-auto rounded-md border border-border-token-subtle bg-surface-card">
          <table className="w-full border-collapse text-start font-sans text-xs">
            <caption className="sr-only">
              Resume corpus cohort attribution and location field presence
            </caption>
            <thead>
              <tr className="border-b border-border-token-subtle bg-surface-subtle text-fg-secondary">
                <th scope="col" className="px-2.5 py-1.5 font-semibold">
                  Cohort Origin
                </th>
                <th scope="col" className="px-2.5 py-1.5 text-end font-semibold">
                  CVs
                </th>
                <th scope="col" className="px-2.5 py-1.5 text-end font-semibold">
                  Share
                </th>
                <th scope="col" className="px-2.5 py-1.5 text-end font-semibold">
                  Location Present
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-token-subtle">
              {payload.cohortAttribution.map((row) => (
                <tr key={row.cohortOrigin}>
                  <td className="px-2.5 py-1.5 font-mono">{row.cohortOrigin}</td>
                  <td className="px-2.5 py-1.5 text-end font-mono tabular-nums">
                    {formatInt(row.cvCount)}
                  </td>
                  <td className="px-2.5 py-1.5 text-end font-mono tabular-nums">
                    {formatPct(row.sharePct)}
                  </td>
                  <td className="px-2.5 py-1.5 text-end font-mono tabular-nums">
                    {formatInt(row.locationAvailableCount)} /{" "}
                    {formatInt(row.cvCount)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }

    case "HR-A04": {
      const topPairs = payload.top20SkillCoOccurrences.slice(0, 8);
      return (
        <div className="overflow-x-auto rounded-md border border-border-token-subtle bg-surface-card">
          <table className="w-full border-collapse text-start font-sans text-xs">
            <caption className="sr-only">
              Top normalized skill co-occurrence pairs across resumes
            </caption>
            <thead>
              <tr className="border-b border-border-token-subtle bg-surface-subtle text-fg-secondary">
                <th scope="col" className="px-2.5 py-1.5 font-semibold">
                  Skill Pair
                </th>
                <th scope="col" className="px-2.5 py-1.5 text-end font-semibold">
                  Co-Occurring CVs
                </th>
                <th scope="col" className="px-2.5 py-1.5 text-end font-semibold">
                  Corpus Share
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-token-subtle">
              {topPairs.map((pair) => (
                <tr key={`${pair.skillA}-${pair.skillB}`}>
                  <td className="px-2.5 py-1.5 font-medium">
                    {pair.skillA} + {pair.skillB}
                  </td>
                  <td className="px-2.5 py-1.5 text-end font-mono tabular-nums">
                    {formatInt(pair.coOccurrenceCvCount)}
                  </td>
                  <td className="px-2.5 py-1.5 text-end font-mono tabular-nums">
                    {formatPct(pair.sharePct)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }

    case "HR-A06": {
      const sig = payload.recruitmentWorkflowSignals;
      return (
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-2.5">
            <Card variant="subtle" className="p-2.5">
              <div className="text-xs text-fg-secondary">
                Application Emails (with Attachment)
              </div>
              <div className="mt-0.5 font-mono text-sm font-bold tabular-nums">
                {formatInt(sig.applicationEmailsDetected)} (
                {formatInt(sig.applicationEmailsWithAttachment)} attached)
              </div>
            </Card>
            <Card variant="subtle" className="p-2.5">
              <div className="text-xs text-fg-secondary">
                Offer Approval Emails (High Priority)
              </div>
              <div className="mt-0.5 font-mono text-sm font-bold tabular-nums">
                {formatInt(sig.offerApprovalEmailsDetected)} (
                {formatInt(sig.offerApprovalHighPriorityCount)} high)
              </div>
            </Card>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-fg-secondary">
            <Badge variant="neutral" shape="tag" size="sm">
              SLA Status: {sig.slaStatus}
            </Badge>
          </div>
          <p className="font-sans text-xs leading-relaxed text-fg-secondary">
            {sig.disclaimer}
          </p>
        </div>
      );
    }

    case "HR-A07": {
      const col = payload.identityCollisionsAggregateOnly;
      return (
        <div className="flex flex-col gap-3">
          <div className="overflow-x-auto rounded-md border border-border-token-subtle bg-surface-card">
            <table className="w-full border-collapse text-start font-sans text-xs">
              <caption className="sr-only">
                Resume layout family template diversity audit
              </caption>
              <thead>
                <tr className="border-b border-border-token-subtle bg-surface-subtle text-fg-secondary">
                  <th scope="col" className="px-2.5 py-1.5 font-semibold">
                    Layout Family
                  </th>
                  <th
                    scope="col"
                    className="px-2.5 py-1.5 text-end font-semibold"
                  >
                    CVs
                  </th>
                  <th
                    scope="col"
                    className="px-2.5 py-1.5 text-end font-semibold"
                  >
                    Summary Div.
                  </th>
                  <th
                    scope="col"
                    className="px-2.5 py-1.5 text-end font-semibold"
                  >
                    Skill-Set Div.
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-token-subtle">
                {payload.templateDiversityAudit.map((row) => (
                  <tr key={row.layoutFamily}>
                    <td className="px-2.5 py-1.5 font-mono">
                      {row.layoutFamily}
                    </td>
                    <td className="px-2.5 py-1.5 text-end font-mono tabular-nums">
                      {formatInt(row.cvCount)}
                    </td>
                    <td className="px-2.5 py-1.5 text-end font-mono tabular-nums">
                      {formatPct(row.summaryDiversityPct)}
                    </td>
                    <td className="px-2.5 py-1.5 text-end font-mono tabular-nums">
                      {formatPct(row.skillSetDiversityPct)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="rounded-md border border-border-token-subtle bg-surface-subtle p-2.5 font-sans text-xs text-fg-secondary">
            <span className="font-semibold text-fg-primary">
              Aggregate Identity Collisions (PII-Safe Counts):{" "}
            </span>
            Duplicate name rows:{" "}
            <span className="font-mono font-semibold tabular-nums">
              {formatInt(col.duplicateNameExtraRows)}
            </span>{" "}
            · Duplicate email rows:{" "}
            <span className="font-mono font-semibold tabular-nums">
              {formatInt(col.duplicateNonEmptyEmailExtraRows)}
            </span>{" "}
            · Duplicate phone rows:{" "}
            <span className="font-mono font-semibold tabular-nums">
              {formatInt(col.duplicateNonEmptyPhoneExtraRows)}
            </span>
          </div>
        </div>
      );
    }

    default: {
      const exhaustiveCheck: never = payload;
      return exhaustiveCheck;
    }
  }
}
