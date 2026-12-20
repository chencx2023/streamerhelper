'use client';

import React, { memo } from 'react';
import {
  BaseEdge,
  EdgeLabelRenderer,
  EdgeProps,
  getBezierPath,
} from '@xyflow/react';
import { X } from 'lucide-react';
import { useCanvasActions } from '@/components/canvas/CanvasActionsContext';

function ReferenceEdgeComponent({
  id,
  source,
  target,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  label,
  selected,
}: EdgeProps) {
  const { selectedNodeId, activeUpstreamIds, onDeleteEdge } = useCanvasActions();

  let edgePath = '';
  let labelX = (sourceX + targetX) / 2;
  let labelY = (sourceY + targetY) / 2;

  if (sourceX > targetX + 60) {
    // Clean corridor wrap-around path between storyboard rows (never slices through cards)
    const padX = 28;
    const midY = Math.round((sourceY + targetY) / 2);
    const r = 14;
    const x1 = sourceX + padX;
    const x2 = targetX - padX;
    const down1 = midY >= sourceY ? 1 : -1;
    const down2 = targetY >= midY ? 1 : -1;
    edgePath = [
      `M ${sourceX} ${sourceY}`,
      `L ${x1 - r} ${sourceY}`,
      `Q ${x1} ${sourceY} ${x1} ${sourceY + down1 * r}`,
      `L ${x1} ${midY - down1 * r}`,
      `Q ${x1} ${midY} ${x1 - r} ${midY}`,
      `L ${x2 + r} ${midY}`,
      `Q ${x2} ${midY} ${x2} ${midY + down2 * r}`,
      `L ${x2} ${targetY - down2 * r}`,
      `Q ${x2} ${targetY} ${x2 + r} ${targetY}`,
      `L ${targetX} ${targetY}`,
    ].join(' ');
    labelX = (x1 + x2) / 2;
    labelY = midY;
  } else {
    const [bezierPath, lx, ly] = getBezierPath({
      sourceX,
      sourceY,
      sourcePosition,
      targetX,
      targetY,
      targetPosition,
      curvature: 0.28,
    });
    edgePath = bezierPath;
    labelX = lx;
    labelY = ly;
  }

  // Light up the wire whenever it belongs to the selected node's explicit upstream reference chain!
  const isUpstreamFlow =
    Boolean(selectedNodeId) &&
    (target === selectedNodeId || (activeUpstreamIds.has(target) && activeUpstreamIds.has(source)));
  const isBranchEdge = typeof label === 'string' && (label.includes('分支') || label.includes('方案') || label.includes('B'));

  const strokeColor = isUpstreamFlow
    ? 'hsl(var(--primary))'
    : selected
    ? 'hsl(var(--primary))'
    : isBranchEdge
    ? 'rgb(245 158 11 / 0.85)'
    : 'var(--xy-edge-stroke)';

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        style={{
          stroke: strokeColor,
          strokeWidth: isUpstreamFlow || selected ? 2.4 : 1.75,
          strokeDasharray: isBranchEdge ? '6 4' : undefined,
          transition: 'stroke 0.18s ease, stroke-width 0.18s ease',
        }}
      />
      {/* Subtle animated dot traveling along active upstream reference edge */}
      {isUpstreamFlow && (
        <circle r="3.5" fill="hsl(var(--primary))">
          <animateMotion dur="1.6s" repeatCount="indefinite" path={edgePath} />
        </circle>
      )}
      <EdgeLabelRenderer>
        <div
          style={{
            position: 'absolute',
            transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
            pointerEvents: 'all',
          }}
          className="nodrag nopan group flex items-center gap-1"
        >
          {label ? (
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-medium border backdrop-blur-md shadow-sm transition-colors ${
                isUpstreamFlow
                  ? 'bg-primary text-primary-foreground border-primary'
                  : isBranchEdge
                  ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35'
                  : 'bg-card/90 text-muted-foreground border-border/85'
              }`}
            >
              {String(label)}
            </span>
          ) : null}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onDeleteEdge(id);
            }}
            className={`${
              selected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
            } w-4 h-4 rounded-full bg-card border border-border text-muted-foreground hover:text-rose-500 hover:border-rose-400 flex items-center justify-center shadow-sm transition-opacity`}
            title="断开此参考连线"
            aria-label="断开连线"
          >
            <X className="w-2.5 h-2.5" />
          </button>
        </div>
      </EdgeLabelRenderer>
    </>
  );
}

export const ReferenceEdge = memo(ReferenceEdgeComponent);
