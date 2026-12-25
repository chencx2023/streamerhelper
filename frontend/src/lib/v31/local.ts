import { conflict, recalculate, selected } from './planner';
import { PROJECT, entries, type DraftAdapter, type TopicDraft } from './types';

export const namespace = 'ks:' + PROJECT + ':';
export const accountKey = namespace + 'account';
export const prefix = (account: string) => namespace + account + ':';

type RecordSet = { draft: TopicDraft; history: TopicDraft[]; redo?: TopicDraft[]; updated: number };
const stale = '草稿已在其他页面更新，请重新载入后再改。';

export function resetExamples() {
  for (const key of Object.keys(localStorage)) if (key.startsWith(namespace)) localStorage.removeItem(key);
}

export function localAdapter(account: string, storage: Storage = localStorage) {
  const root = prefix(account) + 'draft:';
  function valid(d: TopicDraft, id: string) {
    return d && d.project_id === PROJECT && d.account_id === account && d.id === id &&
      entries.includes(d.entry_kind) && d.content?.promise && d.constraints && d.field_meta &&
      Array.isArray(d.source_refs) && selected(d)?.shots?.length;
  }
  function load(id: string): RecordSet | null {
    const json = storage.getItem(root + id);
    if (json === null) return null;
    const record: RecordSet = JSON.parse(json);
    if (!valid(record?.draft, id) || !Array.isArray(record.history)) throw new Error('本机示例草稿格式异常');
    return record;
  }
  function write(draft: TopicDraft, history: TopicDraft[], version: number, redo: TopicDraft[] = []) {
    if (!valid(draft, draft.id) || draft.confirmation || draft.status === 'confirmed') throw new Error('无法保存这份选题');
    const next = { ...draft, version: version + 1 };
    storage.setItem(root + draft.id, JSON.stringify({ draft: next, history, redo, updated: Date.now() }));
    return next;
  }
  function current(id: string, expected: number) {
    const record = load(id);
    if (!record || record.draft.version !== expected) throw new Error(stale);
    return record;
  }
  const adapter: DraftAdapter = {
    read: id => load(id)?.draft || null,
    save(draft, expected_version) {
      const record = load(draft.id);
      if ((record?.draft.version ?? 0) !== expected_version) throw new Error(stale);
      const history = record ? [record.draft, ...record.history].slice(0, 20) : [];
      return write({ ...draft, status: 'draft' }, history, expected_version);
    },
    preview: recalculate,
    confirm(id, expected_version) {
      const record = load(id);
      if (record?.draft.status === 'ready' &&
        [expected_version, expected_version + 1].includes(record.draft.version)) return record.draft;
      const { draft, history, redo } = current(id, expected_version);
      const reason = conflict(draft);
      if (reason) throw new Error(reason);
      return write({ ...draft, status: 'ready' }, history, expected_version, redo);
    },
  };
  return {
    ...adapter,
    list() {
      const records: RecordSet[] = [];
      for (const key of Object.keys(storage)) {
        if (!key.startsWith(root)) continue;
        const record = load(key.slice(root.length));
        if (record) records.push(record);
      }
      return records.sort((a, b) => b.updated - a.updated).map(({ draft, history, redo }) => ({
        draft, canUndo: history.length > 0, canRedo: Boolean(redo?.length),
      }));
    },
    undo(id: string, version: number) {
      const { draft, history, redo = [] } = current(id, version);
      if (!history.length) throw new Error('已是最初版本');
      return write({ ...history[0], status: 'draft' }, history.slice(1), version, [draft, ...redo].slice(0,20));
    },
    redo(id: string, version: number) {
      const { draft, history, redo = [] } = current(id, version);
      if (!redo.length) throw new Error('没有可以恢复的改动');
      return write({ ...redo[0], status: 'draft' }, [draft, ...history].slice(0,20), version, redo.slice(1));
    },
  };
}
