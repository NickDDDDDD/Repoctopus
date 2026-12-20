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
        { label: '文档首页', slug: 'index' },
        {
          label: '使用者指南',
          items: [
            { label: '安装与升级本机 CLI', slug: 'start/install' },
            { label: '加入已有团队', slug: 'start/join-team' },
            { label: '完成一次需求', slug: 'workflow/change' },
            { label: '修复已知缺陷', slug: 'workflow/hotfix' },
            { label: '看进度与历史', slug: 'team/dashboard' },
            { label: '中断后继续', slug: 'workflow/recover' },
            { label: '核对归档与 Git 交付', slug: 'workflow/deliver' },
          ],
        },
        {
          label: '团队维护者指南',
          items: [
            { label: '首次接入项目', slug: 'start/quickstart' },
            { label: '升级团队工作区', slug: 'team/refresh-guides' },
            { label: '添加团队 Skill', slug: 'team/skills' },
            { label: '配置验收规则', slug: 'team/verify' },
            { label: '在 SigNoz 看趋势', slug: 'team/observability' },
            { label: '工作流架构', slug: 'reference/architecture' },
            { label: '提示词与 CLI 命令', slug: 'reference/cli' },
            { label: '配置与排障索引', slug: 'reference/guides' },
          ],
        },
      ],
      editLink: {
        baseUrl: 'https://github.com/NickDDDDDD/Repoctopus/edit/main/website/',
      },
    }),
  ],
});
