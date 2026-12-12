import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import axe from "axe-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button, type ButtonVariant } from "@/components/ui/Button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/Card";
import { Dialog } from "@/components/ui/Dialog";
import { Input } from "@/components/ui/Input";
import { Label } from "@/components/ui/Label";
import { Skeleton } from "@/components/ui/Skeleton";
import { Toaster } from "@/components/ui/Toaster";
import { Tooltip } from "@/components/ui/Tooltip";

afterEach(() => {
  cleanup();
});

describe("Tier 1 UI Primitives", () => {
  it("renders all 7 Button variants with 8px rounded-md radius and enforces disabled/loading semantics", () => {
    const variants: readonly ButtonVariant[] = [
      "primary",
      "secondary",
      "outline",
      "ghost",
      "destructive",
      "link",
      "darkOutline",
    ];

    const onClick = vi.fn();
    const { rerender } = render(
      <div>
        {variants.map((variant) => (
          <Button key={variant} variant={variant}>
            {variant}
          </Button>
        ))}
      </div>,
    );

    for (const variant of variants) {
      const btn = screen.getByRole("button", { name: variant });
      expect(btn.className).toContain("rounded-md");
      expect(btn.className).not.toContain("rounded-full");
    }

    rerender(
      <Button isLoading onClick={onClick}>
        Submit
      </Button>,
    );
    const loadingBtn = screen.getByRole("button", { name: "Submit" });
    expect(loadingBtn.hasAttribute("disabled")).toBe(true);
    expect(loadingBtn.getAttribute("aria-busy")).toBe("true");
    fireEvent.click(loadingBtn);
    expect(onClick).not.toHaveBeenCalled();

    rerender(
      <Button size="icon-md" aria-label="Close panel" onClick={onClick}>
        X
      </Button>,
    );
    const iconBtn = screen.getByRole("button", { name: "Close panel" });
    fireEvent.click(iconBtn);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("binds Label htmlFor and Input helper/error aria-describedby + aria-invalid", async () => {
    const { container, rerender } = render(
      <div>
        <Label htmlFor="work-email" required>
          Work Email
        </Label>
        <Input
          id="work-email"
          type="email"
          helperText="Use your corporate domain."
        />
      </div>,
    );

    const input = screen.getByLabelText(/Work Email/i);
    expect(input.getAttribute("aria-invalid")).toBeNull();
    expect(input.getAttribute("aria-describedby")).toBe("work-email-helper");
    expect(screen.getByText("Use your corporate domain.").id).toBe(
      "work-email-helper",
    );

    rerender(
      <div>
        <Label htmlFor="work-email" optional>
          Work Email
        </Label>
        <Input
          id="work-email"
          type="email"
          errorText="Enter a valid corporate email."
        />
      </div>,
    );

    expect(screen.getByText("(Optional)")).toBeTruthy();
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(input.getAttribute("aria-describedby")).toBe("work-email-error");
    expect(
      document.getElementById("work-email-error")?.textContent,
    ).toContain("Enter a valid corporate email.");

    const a11y = await axe.run(container, {
      rules: {
        // not computable in jsdom; contrast is verified by exports/validate-tokens.py and browser QA
        "color-contrast": { enabled: false },
      },
    });
    expect(a11y.violations).toEqual([]);
  });

  it("enforces solid Card surfaces with zero backdrop-blur glassmorphism", () => {
    render(
      <Card data-testid="card-root">
        <CardHeader>
          <CardTitle>Invoice Summary</CardTitle>
          <CardDescription>Extracted by Finance Agent</CardDescription>
        </CardHeader>
        <CardContent>Body</CardContent>
        <CardFooter>Footer</CardFooter>
      </Card>,
    );

    const card = screen.getByTestId("card-root");
    expect(card.className).toContain("bg-surface-card");
    expect(card.className).toContain("rounded-lg");
    expect(card.className).not.toContain("backdrop-blur");
  });

  it("renders Badge variants, Alert ARIA live roles, Skeleton, and Toaster", () => {
    const onDismiss = vi.fn();
    render(
      <div>
        <Badge variant="success" dot>
          Valid
        </Badge>
        <Badge variant="warning">Needs Review</Badge>
        <Badge variant="error">Failed</Badge>
        <Badge variant="info">Info</Badge>
        <Badge variant="neutral" shape="tag">
          Tag
        </Badge>
        <Badge variant="gold">Enterprise</Badge>
        <Alert
          variant="error"
          title="Upload failed"
          description="Unsupported file format."
          onDismiss={onDismiss}
        />
        <Alert variant="info" title="System ready" />
        <Skeleton data-testid="skeleton-item" />
        <Toaster />
      </div>,
    );

    expect(screen.getByRole("alert").textContent).toContain("Upload failed");
    expect(screen.getByRole("status").textContent).toContain("System ready");

    fireEvent.click(screen.getByRole("button", { name: "Dismiss alert" }));
    expect(onDismiss).toHaveBeenCalledTimes(1);

    const skeleton = screen.getByTestId("skeleton-item");
    expect(skeleton.getAttribute("aria-hidden")).toBe("true");
    expect(skeleton.className).toContain("bg-ivory-100");
  });

  it("manages Dialog focus trap, Escape dismissal, backdrop click dismissal, and focus restoration", async () => {
    const onOpenChange = vi.fn();
    const { rerender } = render(
      <div>
        <button type="button">Trigger Button</button>
        <Dialog
          open={false}
          onOpenChange={onOpenChange}
          title="Confirm Action"
          description="Review extracted fields before continuing."
          footer={<Button>Approve</Button>}
        >
          <p>Modal body content</p>
        </Dialog>
      </div>,
    );

    const trigger = screen.getByRole("button", { name: "Trigger Button" });
    trigger.focus();
    expect(document.activeElement).toBe(trigger);

    rerender(
      <div>
        <button type="button">Trigger Button</button>
        <Dialog
          open={true}
          onOpenChange={onOpenChange}
          title="Confirm Action"
          description="Review extracted fields before continuing."
          footer={<Button>Approve</Button>}
        >
          <p>Modal body content</p>
        </Dialog>
      </div>,
    );

    const dialog = screen.getByRole("dialog", { name: "Confirm Action" });
    expect(dialog.getAttribute("aria-modal")).toBe("true");

    const closeBtn = screen.getByRole("button", { name: "Close dialog" });
    const approveBtn = screen.getByRole("button", { name: "Approve" });

    await waitFor(() => {
      expect(document.activeElement).toBe(closeBtn);
    });

    // Tab wraps from last focusable element to first
    approveBtn.focus();
    fireEvent.keyDown(document, { key: "Tab", shiftKey: false });
    expect(document.activeElement).toBe(closeBtn);

    // Shift+Tab wraps from first focusable element to last
    closeBtn.focus();
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(approveBtn);

    // Escape requests close
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onOpenChange).toHaveBeenCalledWith(false);

    // Backdrop mousedown outside panel requests close
    onOpenChange.mockClear();
    const backdrop = dialog.parentElement;
    expect(backdrop).toBeTruthy();
    if (backdrop) {
      fireEvent.mouseDown(backdrop);
    }
    expect(onOpenChange).toHaveBeenCalledWith(false);

    const a11y = await axe.run(document.body, {
      rules: {
        // not computable in jsdom; contrast is verified by exports/validate-tokens.py and browser QA
        "color-contrast": { enabled: false },
      },
    });
    expect(a11y.violations).toEqual([]);

    // Closing restores focus to original trigger
    rerender(
      <div>
        <button type="button">Trigger Button</button>
        <Dialog
          open={false}
          onOpenChange={onOpenChange}
          title="Confirm Action"
          description="Review extracted fields before continuing."
        >
          <p>Modal body content</p>
        </Dialog>
      </div>,
    );
    expect(document.activeElement).toBe(trigger);
  });

  it("shows Tooltip immediately on focus, links aria-describedby on z-70, and dismisses on Escape", () => {
    vi.useFakeTimers();
    try {
      render(
        <Tooltip content="Collapse navigation" delayDuration={300}>
          <button type="button">Nav Toggle</button>
        </Tooltip>,
      );

      const trigger = screen.getByRole("button", { name: "Nav Toggle" });
      expect(screen.queryByRole("tooltip")).toBeNull();

      // Immediate keyboard focus display
      fireEvent.focus(trigger);
      const tooltip = screen.getByRole("tooltip");
      expect(tooltip.textContent).toBe("Collapse navigation");
      expect(tooltip.className).toContain("z-70");
      expect(trigger.getAttribute("aria-describedby")).toContain(tooltip.id);

      // Escape dismisses open tooltip
      fireEvent.keyDown(document, { key: "Escape" });
      expect(screen.queryByRole("tooltip")).toBeNull();

      // Hover respects 300ms delay
      fireEvent.mouseEnter(trigger);
      expect(screen.queryByRole("tooltip")).toBeNull();
      act(() => {
        vi.advanceTimersByTime(300);
      });
      expect(screen.getByRole("tooltip")).toBeTruthy();

      fireEvent.mouseLeave(trigger);
      expect(screen.queryByRole("tooltip")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
