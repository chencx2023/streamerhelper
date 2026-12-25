import type { AccountItem, ProjectItem } from '@/components/WorkspaceContext';
import { PROJECT, type Constraints } from './types';

export const exampleProject: ProjectItem = {
  id: PROJECT, name: '创作示例', description: '仅保存在本机', client_label: '', is_demo: true, archived: false,
};

export const exampleAccounts: AccountItem[] = [
  ['lunch', '下班带饭', '手机、电饭锅、厨房'],
  ['new', '新手日记', '手机'],
].map(([id, name, available_resources]) => ({
  id, name, available_resources, project_id: PROJECT, platform: '抖音', handle: '',
  target_audience: '', value_promise: '', today_time_minutes: 45, primary_goal: '',
  weekly_capacity: 1, camera_privacy_limits: '只拍手', style_empathy: 0, style_sharpness: 0,
  style_absurdity: 0, style_reflection: 0, style_practicality: 0,
}));

export function defaults(id: string): Constraints {
  return {
    minutes: 45, voice: false, framing: 'hands', method: 'test', platform: 'douyin',
    materials: exampleAccounts.find(a => a.id === id)?.available_resources || '手机',
  };
}

export const sampleIdea = '想拍点下班带饭的东西';
export const question = '换厨房剪能少洗一件吗？';

export const foodPattern = /带饭|焖饭|便当|备菜|厨房剪|电饭锅/;
export const defaultKitchen = defaults('lunch').materials;
export const cooker = /电饭[锅煲]/;
export const outsidePrep = /整顿|饭后|成饭|开盖|水槽|只洗一个锅|焖熟|吃完|清洗耗时/;
export const utensilChange = '切菜工具';
export const primary = '一锅焖饭，真的只洗一个锅？';
export const shortTitle = '焖饭还没开始，我已经用了几件厨具？';
export function subjectFor(text: string) {
  if (/精致便当|带饭一个月/.test(text)) return 'personal';
  if (/(选|买|挑).*饭盒|饭盒.*(选|买|挑)/.test(text)) return 'knowledge';
  if (/回家已经九点|一个人.*(饭|面)|下班.*很累.*做|晚归.*做饭/.test(text)) return 'emotion';
  if (text.length > 48) return 'own';
  if (/地铁|换乘|早高峰通勤|^通勤$|通勤时间/.test(text)) return 'ride';
  if (/抽屉|厨房收纳|小空间收纳|^收纳$/.test(text)) return 'drawer';
  if (/厨房剪/.test(text)) return 'scissors';
  if (/备菜/.test(text)) return 'prep';
  if (/焖饭|下班带饭|^带饭$/.test(text)) return 'count';
  return 'own';
}
