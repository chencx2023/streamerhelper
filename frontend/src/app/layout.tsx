import type { Metadata } from 'next';
import './globals.css';
import { WorkspaceProvider } from '@/components/WorkspaceContext';
import { CopilotProvider } from '@/components/CopilotContext';
import { AppShell } from '@/components/AppShell';

export const metadata: Metadata = {
  title: '爆点内核工坊 · AI 创作工作室',
  description: '从一句模糊想法出发，与 AI 创作副驾驶一起选题、拆爆款、搭分镜。',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <body>
        <WorkspaceProvider>
          <CopilotProvider>
            <AppShell>{children}</AppShell>
          </CopilotProvider>
        </WorkspaceProvider>
      </body>
    </html>
  );
}
