import './globals.css';

export const metadata = {
  title: 'Dify 知识库问答',
  description: '基于 Dify 的 RAG 流式聊天界面',
};

export default function RootLayout({ children }) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}