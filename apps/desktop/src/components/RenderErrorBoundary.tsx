import React from "react";

interface RenderErrorBoundaryProps {
  children: React.ReactNode;
  resetKey?: string;
  fallback?: React.ReactNode;
}

interface RenderErrorBoundaryState {
  hasError: boolean;
  lastResetKey: string;
}

/**
 * Prevents any transient WebGL/Canvas/style error from blanking out the entire
 * desktop overlay or Studio stage; auto-recovers whenever `resetKey` changes.
 */
export class RenderErrorBoundary extends React.Component<
  RenderErrorBoundaryProps,
  RenderErrorBoundaryState
> {
  constructor(props: RenderErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      lastResetKey: props.resetKey ?? "",
    };
  }

  static getDerivedStateFromError(): Partial<RenderErrorBoundaryState> {
    return { hasError: true };
  }

  static getDerivedStateFromProps(
    props: RenderErrorBoundaryProps,
    state: RenderErrorBoundaryState
  ): Partial<RenderErrorBoundaryState> | null {
    const nextKey = props.resetKey ?? "";
    if (state.hasError && nextKey !== state.lastResetKey) {
      return { hasError: false, lastResetKey: nextKey };
    }
    if (nextKey !== state.lastResetKey) {
      return { lastResetKey: nextKey };
    }
    return null;
  }

  override componentDidCatch(_error: Error): void {
    // Recovery is driven automatically when style/track changes via resetKey
  }

  override render(): React.ReactNode {
    if (this.state.hasError) {
      return this.props.fallback ?? null;
    }
    return this.props.children;
  }
}
