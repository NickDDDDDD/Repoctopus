import starlight from '@astrojs/starlight';
import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://nickdddddd.github.io',
  base: '/Repoctopus',
  trailingSlash: 'always',
  integrations: [
    starlight({
      title: 'Repoctopus',
      components: { PageTitle: './src/components/DocTitle.astro' },
      description: '安装、接入和使用 Repoctopus 的中文指南。',
      defaultLocale: 'root',
      locales: { root: { label: '简体中文', lang: 'zh-CN' } },
      favicon: '/favicon.ico',
      logo: { src: '../app/desktop/resources/icon.svg', alt: '' },
      disable404Route: true,
      customCss: ['./src/styles/docs.css'],
      expressiveCode: {
        themes: ['github-dark-dimmed'],
        defaultProps: {
          wrap: true,
          overridesByLang: {
            text: { title: '发给 Agent' },
            powershell: { title: 'PowerShell', frame: 'code' },
          },
        },
        styleOverrides: {
          borderColor: '#344154',
          borderRadius: '0.625rem',
          codePaddingBlock: '1rem',
          codePaddingInline: '1.125rem',
          frames: { shadowColor: 'transparent', inlineButtonBackgroundIdleOpacity: '0.08' },
        },
      },
      social: [
        { icon: 'github', label: 'GitHub', href: 'https://github.com/NickDDDDDD/Repoctopus' },
      ],
      sidebar: [
        { label: '从这里开始', slug: 'index' },
        { label: '工作流架构', slug: 'reference/architecture' },
        {
          label: '准备开发环境',
          items: [
            { label: '安装与升级', slug: 'start/install' },
            { label: '首次接入项目', slug: 'start/quickstart' },
            { label: '加入已有团队', slug: 'start/join-team' },
          ],
        },
        {
          label: '开始和继续工作',
          items: [
            { label: '完成一次 Change', slug: 'workflow/change' },
            { label: '使用 Hotfix', slug: 'workflow/hotfix' },
            { label: '核对各仓交付', slug: 'workflow/deliver' },
            { label: '看桌面与诊断', slug: 'team/dashboard' },
            { label: '找回进度与排查', slug: 'workflow/recover' },
          ],
        },
        {
          label: '团队维护者',
          items: [
            { label: '升级 CLI、Workspace 与 Skill', slug: 'team/refresh-guides' },
            { label: '要求测试通过', slug: 'team/verify' },
            { label: '添加审查规则', slug: 'team/skills' },
            { label: '在 SigNoz 看趋势', slug: 'team/observability' },
          ],
        },
        {
          label: '参考',
          items: [
            { label: '提示词与 CLI 命令', slug: 'reference/cli' },
            { label: '按问题找手册', slug: 'reference/guides' },
          ],
        },
      ],
      editLink: {
        baseUrl: 'https://github.com/NickDDDDDD/Repoctopus/edit/main/website/',
      },
    }),
  ],
});
