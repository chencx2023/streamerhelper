'use client';

import React from 'react';
import { ThumbsDown, X } from 'lucide-react';
import { REJECT_REASONS } from './types';

interface RejectReasonModalProps {
  rejectReason: string;
  setRejectReason: (code: string) => void;
  onCancel: () => void;
  onConfirm: () => void;
}

export function RejectReasonModal({ rejectReason, setRejectReason, onCancel, onConfirm }: RejectReasonModalProps) {
  return (
    <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="ks-animate-in ks-card p-5 max-w-md w-full space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold text-sm flex items-center gap-2">
            <ThumbsDown className="w-4 h-4 text-primary" /> 记录不感兴趣原因
          </h3>
          <button type="button" onClick={onCancel} className="ks-btn-ghost p-1" aria-label="关闭">
            <X className="w-4 h-4" />
          </button>
        </div>
        <p className="text-xs text-muted-foreground">偏好反馈将与实际发布表现分开存储，仅用于校准后续推荐。</p>
        <div className="grid grid-cols-2 gap-2">
          {REJECT_REASONS.map((r) => (
            <button
              key={r.code}
              type="button"
              onClick={() => setRejectReason(r.code)}
              className={`px-3 py-2.5 rounded-lg border text-xs text-left transition-all ${
                rejectReason === r.code
                  ? 'border-primary bg-primary/10 text-primary font-semibold'
                  : 'border-border hover:bg-secondary/70'
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onCancel} className="ks-btn-secondary text-xs">
            取消
          </button>
          <button type="button" onClick={onConfirm} className="ks-btn-primary text-xs">
            确认记录
          </button>
        </div>
      </div>
    </div>
  );
}
