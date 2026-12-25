import type { Metadata } from 'next';
import './globals.css';
import './v31.css';
import { ExampleBoundary } from '@/components/v31/ExampleContext';
import { WorkspaceProvider } from '@/components/WorkspaceContext';
import { CopilotProvider } from '@/components/CopilotContext';
import { AppShell } from '@/components/AppShell';
import { EXAMPLE } from '@/lib/v31/types';

export const metadata: Metadata = {
  title: EXAMPLE ? 'StreamerHelper · 视频创作工作室' : '爆点内核工坊 · AI 创作工作室',
  ...(EXAMPLE && { icons: { icon: '/v31/mark.svg' } }),
  description: '从一句模糊想法出发，与 AI 创作副驾驶一起选题、拆爆款、搭分镜。',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <body>
        <WorkspaceProvider>
          <ExampleBoundary>
            <CopilotProvider>
              <AppShell>{children}</AppShell>
            </CopilotProvider>
          </ExampleBoundary>
        </WorkspaceProvider>
      </body>
    </html>
  );
}
