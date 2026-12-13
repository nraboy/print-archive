import { Component, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface Props {
  children: ReactNode;
  /** A change here (e.g. the page's path) clears the error. */
  resetKey?: string;
  className?: string;
}

/**
 * Shows a message instead of a blank screen when rendering fails, e.g. a tab
 * left open over an upgrade asks for a script that no longer exists. It never
 * reloads by itself, which could loop.
 */
export class ErrorBoundary extends Component<Props, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidUpdate(previous: Props) {
    if (this.state.failed && previous.resetKey !== this.props.resetKey) {
      this.setState({ failed: false });
    }
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div
        role="alert"
        className={cn(
          "flex flex-col items-center justify-center gap-3 py-16 text-center",
          this.props.className,
        )}
      >
        <p className="text-muted-foreground text-sm">
          Something went wrong. Reloading usually fixes it.
        </p>
        <Button onClick={() => window.location.reload()}>Reload</Button>
      </div>
    );
  }
}
