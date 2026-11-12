import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	plugins: [
		sveltekit({
			// 全ページを SSG する。404.html は Netlify が未知の URL に返すページ。
			adapter: adapter({ fallback: '404.html' })
		})
	]
});
