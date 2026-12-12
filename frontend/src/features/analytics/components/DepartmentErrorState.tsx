import { RefreshCw } from "lucide-react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { ICON_STROKE_WIDTH } from "@/lib/layoutTokens";
import { cn } from "@/lib/utils";

export interface DepartmentErrorStateProps {
  readonly title: string;
  readonly message: string;
  readonly onRetry?: () => void;
  readonly retryLabel?: string;
  readonly className?: string;
}

export function DepartmentErrorState({
  title,
  message,
  onRetry,
  retryLabel = "Retry Snapshots",
  className,
}: DepartmentErrorStateProps) {
  return (
    <Alert
      variant="error"
      role="alert"
      title={title}
      description={message}
      className={cn(className)}
      action={
        onRetry ? (
          <Button
            variant="outline"
            size="sm"
            onClick={onRetry}
            leftIcon={
              <RefreshCw
                strokeWidth={ICON_STROKE_WIDTH.default}
                className="h-3.5 w-3.5"
              />
            }
          >
            {retryLabel}
          </Button>
        ) : undefined
      }
    />
  );
}
