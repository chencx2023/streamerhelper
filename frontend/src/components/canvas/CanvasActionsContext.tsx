'use client';

import React, { createContext, useContext } from 'react';
import { ComplianceFinding, PlatformCode } from '@/lib/v3Types';

export interface CanvasActionsContextValue {
  highlightedIds: Set<string>;
  activeUpstreamIds: Set<string>;
  selectedNodeId: string | null;
  complianceByNode: Record<string, ComplianceFinding[]>;
  onPatchNode: (nodeId: string, patch: Record<string, unknown>) => Promise<void>;
  onDeleteNode: (nodeId: string) => Promise<void>;
  onBranchFromNode: (nodeId: string) => Promise<void>;
  onAskAiAboutNode: (nodeId: string, customPrompt?: string) => void;
  onSwitchStrategyPlatform: (nodeId: string, platform: PlatformCode) => Promise<void>;
  onReplaceComplianceTerm: (
    nodeId: string,
    field: string,
    term: string,
    replacement: string
  ) => Promise<void>;
  onDeleteEdge: (edgeId: string) => void;
}

const CanvasActionsContext = createContext<CanvasActionsContextValue | null>(null);

export function CanvasActionsProvider({
  value,
  children,
}: {
  value: CanvasActionsContextValue;
  children: React.ReactNode;
}) {
  return <CanvasActionsContext.Provider value={value}>{children}</CanvasActionsContext.Provider>;
}

export function useCanvasActions(): CanvasActionsContextValue {
  const ctx = useContext(CanvasActionsContext);
  if (!ctx) {
    throw new Error('useCanvasActions must be used inside CanvasActionsProvider');
  }
  return ctx;
}
