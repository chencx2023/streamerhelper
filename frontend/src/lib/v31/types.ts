import type { PlatformCode } from '../v3Types';

export const EXAMPLE = process.env.NEXT_PUBLIC_V31_EXAMPLE === '1';
export const PROJECT = 'v31-local';
export const entries = ['blank', 'signal', 'reference', 'idea', 'follow_up'] as const;
export type Entry = typeof entries[number];

export interface Constraints {
  minutes: 10 | 45;
  framing: 'hands' | 'face';
  platform: PlatformCode;
  method: 'test' | 'compare' | 'explain' | 'sequence';
  materials: string;
  voice?: boolean;
  support?: boolean;
}

export interface Source {
  kind: 'signal' | 'comment' | 'video' | 'publish';
  record_id: string;
  url: string | null;
  locator: string;
  snapshot: string;
  structure?: 'opening' | 'turn';
}

export interface Seed {
  entry_kind: Entry;
  raw_input: string;
  source_refs?: Source[];
  angle?: string;
  need?: string;
  decision?: { direction: string; rationale: string; original_question: string; topic?: string; signal_id?: string };
  follow_up?: {
    past_publish_id: string;
    keep: string;
    change: string;
    basis: 'comment' | 'hypothesis' | 'personal' | 'none';
    focus?: 'content' | 'retention' | 'continuation';
  } | null;
}

export const labels = {
  promise: '选题承诺', proof: '证明方式', first_shot: '第一镜', angle: '创作角度',
  audience: '目标观众', scene: '拍摄场景', need: '观众需求', materials: '准备材料',
  approach: '拍法', observe: '发布后观察', opening_line: '开场口播', on_set: '现场第一镜',
};
export type Field = keyof typeof labels;
export type Content = Record<Field, string> & { result: string | null };
export type Meta = Record<string, { source: 'user' | 'reference' | 'local_rule' | 'model'; locked: boolean }>;
export interface Shot {
  id: string;
  tile: number;
  insert?: number;
  film_seconds: number;
  capture_order: number;
  name: string;
  camera: string;
  action: string;
  line: string;
  evidence: string;
  done: string;
}

export interface Candidate {
  // Old drafts only have shots. New drafts keep that text projection for compatibility.
  storytelling?: {
    kind: 'emotion' | 'knowledge' | 'personal' | 'test' | 'open';
    structure: string;
    style: string;
    format: string;
  };
  storyboard?: Shot[];
  scope?: string;
  result_prompt?: string;
  id: string;
  constraints: Constraints;
  content: Content;
  shots: string[];
}
export interface TopicDraft extends Required<Omit<Seed, 'angle' | 'need' | 'decision'>> {
  id: string;
  decision?: Seed['decision'];
  project_id: string;
  account_id: string;
  status: 'draft' | 'previewed' | 'ready' | 'confirmed';
  version: number;
  constraints: Constraints;
  content: Content;
  field_meta: Meta;
  preview: { input_version: number; candidates: Candidate[] } | null;
  selected_candidate_id: string | null;
  confirmation: {
    topic_id: string;
    graph_id: string;
    kanban_item_id: string;
    recommendation_id: string | null;
  } | null;
}

export interface DraftAdapter {
  read(id: string): TopicDraft | null;
  save(draft: TopicDraft, expected_version: number): TopicDraft;
  preview(draft: TopicDraft, constraints: Constraints): Candidate;
  confirm(id: string, expected_version: number): TopicDraft;
}
