<script lang="ts">
	let { children } = $props();
</script>

{@render children()}

<style>
	:global(html, body) {
		margin: 0;
		height: 100%;
		background: #12131c;
		color: #e8e8f0;
		font-family: system-ui, sans-serif;
		font-size: 14px;
		overscroll-behavior: none;
		-webkit-text-size-adjust: 100%;
	}
	:global(*) {
		box-sizing: border-box;
		-webkit-tap-highlight-color: transparent;
	}
	:global(button, input, textarea) {
		font: inherit;
		color: inherit;
	}
	:global(button) {
		background: #2a2d42;
		border: 1px solid #3d4160;
		border-radius: 8px;
		padding: 6px 10px;
		touch-action: manipulation;
	}
	:global(button:active) {
		background: #3d4160;
	}
	:global(input, textarea) {
		background: #1b1d2a;
		border: 1px solid #3d4160;
		border-radius: 8px;
		padding: 8px;
		/* 16px 未満だと iOS が入力時に勝手に拡大する */
		font-size: 16px;
	}
	:global(a) {
		color: #9fd8f5;
	}
</style>
