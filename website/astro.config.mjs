import starlight from '@astrojs/starlight';
import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://nickdddddd.github.io',
  base: '/Repoctopus',
  trailingSlash: 'always',
  integrations: [
    starlight({
      title: 'Repoctopus',
      description: '安装、接入和使用 Repoctopus 的中文指南。',
      defaultLocale: 'root',
      locales: { root: { label: '简体中文', lang: 'zh-CN' } },
      favicon: '/favicon.ico',
      logo: { src: '../app/desktop/resources/icon.svg', alt: '' },
      disable404Route: true,
      customCss: ['./src/styles/docs.css'],
      expressiveCode: {
        themes: ['github-dark-dimmed'],
        defaultProps: { wrap: true },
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
        {
          label: '开始使用',
          items: [
            { label: '概览', slug: 'index' },
            { label: '安装与升级', slug: 'start/install' },
            { label: '首次接入项目', slug: 'start/quickstart' },
            { label: '加入已有团队', slug: 'start/join-team' },
          ],
        },
        {
          label: '开发与交付',
          items: [
            { label: '完成一次 Change', slug: 'workflow/change' },
            { label: '使用 Hotfix', slug: 'workflow/hotfix' },
            { label: '恢复 Run 与排查', slug: 'workflow/recover' },
          ],
        },
        {
          label: '团队配置',
          items: [
            { label: '配置 Verify', slug: 'team/verify' },
            { label: '接入团队 Skill', slug: 'team/skills' },
            { label: 'Dashboard 与 SigNoz', slug: 'team/observability' },
          ],
        },
        {
          label: '参考',
          items: [{ label: '常用 CLI 命令', slug: 'reference/cli' }],
        },
      ],
      editLink: {
        baseUrl: 'https://github.com/NickDDDDDD/Repoctopus/edit/main/website/',
      },
    }),
  ],
});
