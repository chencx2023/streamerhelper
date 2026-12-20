import type { Metadata } from 'next';
import './globals.css';
import { WorkspaceProvider } from '@/components/WorkspaceContext';
import { AppShell } from '@/components/AppShell';

export const metadata: Metadata = {
  title: '爆点内核工坊 KernelStudio 2.0 · 本地创作者起号工作台',
  description: '三分钟明确今天拍什么、为什么轮到自己拍、拍哪种形式、先做哪个镜头、发完看什么结果。',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <body>
        <WorkspaceProvider>
          <AppShell>{children}</AppShell>
        </WorkspaceProvider>
      </body>
    </html>
  );
}
