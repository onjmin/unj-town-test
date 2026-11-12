<script lang="ts">
	import { resolve } from '$app/paths';

	let { data } = $props();
</script>

<svelte:head>
	<title>うんJタウン</title>
	<meta name="description" content="歩いて巡れる箱庭SNS" />
</svelte:head>

<main>
	<h1>うんJタウン</h1>
	<p>歩いて巡れる箱庭SNS。スマホで遊んでね。</p>
	<ul>
		{#each data.towns as t (t.id)}
			<li>
				<a href={resolve('/t/[id]', { id: t.id })}>
					<strong>{t.name}</strong>
					{#if t.owner}<span>{t.owner} の箱庭</span>{/if}
				</a>
			</li>
		{/each}
	</ul>
</main>

<style>
	main {
		max-width: 480px;
		margin: 0 auto;
		padding: 32px 16px;
	}
	h1 {
		margin: 0 0 8px;
		font-size: 28px;
	}
	ul {
		list-style: none;
		padding: 0;
		display: grid;
		gap: 8px;
	}
	li a {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 8px;
		padding: 16px;
		background: #1b1d2a;
		border: 1px solid #3d4160;
		border-radius: 12px;
		text-decoration: none;
		color: inherit;
	}
	span {
		font-size: 12px;
		opacity: 0.6;
	}
</style>
