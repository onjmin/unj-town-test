<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { Game, type PeerInfo } from '#lib/game/game.ts';
	import { Net, SOCKET_URL } from '#lib/game/net.ts';
	import { clearDraft, fileUrl, loadTown, readDraft } from '#lib/game/towns.ts';
	import {
		AVATAR_SPEC,
		checkAvatarSize,
		DEFAULT_AVATAR,
		GRID,
		isValidSrc,
		MAX_WIDTH,
		MIN_WIDTH,
		parseTown,
		VIEW_H,
		type ColliderKind,
		type TownObject
	} from '#lib/game/types.ts';

	let { data } = $props();

	const PALETTE = [
		['/assets/block.png', 'ブロック'],
		['/assets/plank.png', '足場'],
		['/assets/tree.png', '木'],
		['/assets/house.png', '家'],
		['/assets/bench.png', 'ベンチ'],
		['/assets/sign.png', '看板'],
		['/assets/lamp.png', '街灯'],
		['/assets/bush.png', 'しげみ']
	];
	const COLLIDER_LABEL: Record<ColliderKind, string> = { none: 'なし', solid: '壁', floor: '床' };
	const PAINT_URL: string = import.meta.env.VITE_PAINT_URL ?? '';
	const AVATAR_PREFIX = 'data:image/png;base64,';

	let canvas: HTMLCanvasElement;
	let logEl = $state<HTMLElement>();
	let game: Game | undefined;
	let net: Net | undefined;

	// 入室後の箱庭の移動はこの画面の中で扱うので、data は最初の1回だけ読む
	const first = untrack(() => data.town);
	let info = $state({ id: first.id, name: first.name, owner: first.owner, width: first.width, dark: first.dark ?? 0 });
	let online = $state(false);
	let count = $state(1);
	let log = $state<{ name?: string; text: string }[]>([]);
	let text = $state('');

	let edit = $state(false);
	let placeSrc = $state<string | null>(null);
	let picked = $state<TownObject | null>(null);
	let hasDraft = $state(false);
	let panel = $state<'none' | 'settings' | 'ddl'>('none');
	let ddl = $state('');
	let ddlError = $state('');

	let name = $state('名無し');
	let avatar = $state<string | null>(null);
	let avatarError = $state('');

	function addLog(line: { name?: string; text: string }) {
		log.push(line);
		if (log.length > 50) log.shift();
		requestAnimationFrame(() => logEl?.scrollTo(0, logEl.scrollHeight));
	}

	function syncInfo() {
		if (!game) return;
		const t = game.cur;
		info = { id: t.id, name: t.name, owner: t.owner, width: t.width, dark: t.dark ?? 0 };
		hasDraft = !!readDraft(t.id);
		picked = game.picked === null ? null : { ...t.objects[game.picked] };
	}

	const cleanPeer = (p: PeerInfo): PeerInfo => ({
		...p,
		avatar: typeof p.avatar === 'string' && p.avatar.startsWith(AVATAR_PREFIX) ? p.avatar : null
	});

	onMount(() => {
		try {
			name = localStorage.getItem('unj-town:name') || name;
			avatar = localStorage.getItem('unj-town:avatar');
		} catch {
			// 保存領域が使えなくても遊べる
		}

		const start = readDraft(first.id) ?? parseTown(structuredClone(first))!;
		const g = (game = new Game(canvas, start, { name, avatar: avatar ?? DEFAULT_AVATAR }, {
			onTown(t) {
				syncInfo();
				addLog({ text: `${t.name} に入りました` });
				// 箱庭を移ったら URL だけ差し替える（リロードすると今いる箱庭に入り直せる）
				goto(resolve('/t/[id]', { id: t.id }), { shallow: true, replace: true });
				count = 1;
				net?.join();
			},
			onMove: (x, y, dir) => net?.move(x, y, dir),
			onPick: () => syncInfo(),
			onEdit: () => syncInfo()
		}));
		syncInfo();

		net = new Net(
			() => ({ town: g.cur.id, name, x: Math.round(g.me.x), y: Math.round(g.me.y), dir: g.me.dir, avatar }),
			{
				status: (v) => (online = v),
				peers(list) {
					g.setPeers(list.map(cleanPeer));
					count = g.peers.size + 1;
				},
				join(p) {
					g.upsertPeer(cleanPeer(p));
					count = g.peers.size + 1;
					addLog({ text: `${p.name} が来ました` });
				},
				leave(id) {
					g.removePeer(id);
					count = g.peers.size + 1;
				},
				move: (id, x, y, dir) => g.movePeer(id, x, y, dir),
				chat(id, who, body) {
					g.say(id, body);
					addLog({ name: who, text: body });
				}
			}
		);

		const KEYS: Record<string, 'left' | 'right' | 'jump' | 'down'> = {
			ArrowLeft: 'left',
			ArrowRight: 'right',
			ArrowUp: 'jump',
			ArrowDown: 'down',
			' ': 'jump',
			a: 'left',
			d: 'right',
			w: 'jump',
			s: 'down'
		};
		const typing = (e: Event) => e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
		const key = (v: boolean) => (e: KeyboardEvent) => {
			const k = KEYS[e.key];
			if (!k || typing(e)) return;
			e.preventDefault();
			g.input[k] = v;
		};
		const down = key(true);
		const up = key(false);
		const release = () => Object.assign(g.input, { left: false, right: false, jump: false, down: false });
		const noZoom = (e: Event) => e.preventDefault(); // iOS のピンチ拡大を止める
		window.addEventListener('keydown', down);
		window.addEventListener('keyup', up);
		window.addEventListener('blur', release);
		document.addEventListener('gesturestart', noZoom);

		return () => {
			window.removeEventListener('keydown', down);
			window.removeEventListener('keyup', up);
			window.removeEventListener('blur', release);
			document.removeEventListener('gesturestart', noZoom);
			g.destroy();
			net?.close();
		};
	});

	/** 押している間だけ入力を入れるボタン。 */
	function hold(node: HTMLElement, key: 'left' | 'right' | 'jump' | 'down') {
		const set = (v: boolean) => (e: Event) => {
			e.preventDefault();
			if (game) game.input[key] = v;
		};
		const on = set(true);
		const off = set(false);
		node.addEventListener('pointerdown', on);
		for (const t of ['pointerup', 'pointercancel', 'pointerleave']) node.addEventListener(t, off);
		node.addEventListener('contextmenu', off);
		return {
			destroy() {
				node.removeEventListener('pointerdown', on);
				for (const t of ['pointerup', 'pointercancel', 'pointerleave']) node.removeEventListener(t, off);
				node.removeEventListener('contextmenu', off);
			}
		};
	}

	function send(e: Event) {
		e.preventDefault();
		const body = text.trim().slice(0, 140);
		if (!body || !game) return;
		text = '';
		game.say(null, body);
		addLog({ name, text: body });
		net?.chat(body);
	}

	// ---- エディタ ----

	function toggleEdit() {
		if (!game) return;
		edit = !edit;
		game.edit = edit;
		if (!edit) {
			placeSrc = game.placeSrc = null;
			game.picked = null;
			panel = 'none';
			syncInfo();
		}
	}

	function choose(src: string | null) {
		if (!game) return;
		placeSrc = game.placeSrc = placeSrc === src ? null : src;
	}

	function chooseUrl() {
		const url = prompt('置きたい PNG の URL（https://…）')?.trim();
		if (!url) return;
		if (!isValidSrc(url)) return alert('https:// で始まる URL を入れてください');
		placeSrc = null;
		choose(url);
	}

	const change = (fn: ((o: TownObject) => void) | null) => game?.editPicked(fn);
	const nudge = (dx: number, dy: number) => change((o) => ((o.x += dx * GRID), (o.y += dy * GRID)));
	const layer = (d: number) => change((o) => (o.z = Math.min(99, Math.max(-99, (o.z ?? 0) + d))));
	function cycleCollider() {
		const order: ColliderKind[] = ['none', 'solid', 'floor'];
		change((o) => {
			const next = order[(order.indexOf(o.collider ?? 'none') + 1) % 3];
			if (next === 'none') delete o.collider;
			else o.collider = next;
		});
	}
	function cycleLight() {
		const order = [0, 60, 110, 160];
		change((o) => {
			const next = order[(order.indexOf(o.light ?? 0) + 1) % order.length];
			if (next) o.light = next;
			else delete o.light;
		});
	}

	function resizeTown(d: number) {
		if (!game) return;
		const t = game.cur;
		t.width = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, t.width + d));
		for (const o of t.objects) o.x = Math.min(o.x, t.width);
		game.changed();
	}

	function cycleDark() {
		if (!game) return;
		const order = [0, 0.5, 0.8];
		const next = order[(order.indexOf(game.cur.dark ?? 0) + 1) % order.length];
		if (next) game.cur.dark = next;
		else delete game.cur.dark;
		game.changed();
	}

	function openDdl() {
		if (!game) return;
		ddl = JSON.stringify(game.cur, null, '\t');
		ddlError = '';
		panel = 'ddl';
	}

	function applyDdl() {
		if (!game) return;
		let t = null;
		try {
			t = parseTown(JSON.parse(ddl));
		} catch {
			// 下でまとめてエラーにする
		}
		if (!t) return (ddlError = 'DDL として読めません（JSON の書き方を確かめてください）');
		if (t.id !== game.cur.id) return (ddlError = `id は "${game.cur.id}" のままにしてください`);
		game.replaceTown(t);
		game.changed();
		panel = 'none';
	}

	async function copyDdl() {
		try {
			await navigator.clipboard.writeText(ddl);
			ddlError = 'コピーしました';
		} catch {
			ddlError = 'コピーできませんでした。手で選んでコピーしてください';
		}
	}

	async function discardDraft() {
		if (!game || !confirm('この箱庭の下書きを捨てて、公開されている状態に戻しますか？')) return;
		const id = game.cur.id;
		clearDraft(id);
		const t = await loadTown(id);
		if (t && game.cur.id === id) game.replaceTown(t);
		syncInfo();
	}

	// ---- 設定 ----

	function saveName() {
		name = name.trim().slice(0, 16) || '名無し';
		try {
			localStorage.setItem('unj-town:name', name);
		} catch {
			// 保存できなくても今回は反映する
		}
		if (game) game.me.name = name;
		net?.join();
	}

	function setAvatar(src: string | null) {
		avatar = src;
		try {
			if (src) localStorage.setItem('unj-town:avatar', src);
			else localStorage.removeItem('unj-town:avatar');
		} catch {
			// 同上
		}
		if (game) game.me.avatar = src ?? DEFAULT_AVATAR;
		net?.join();
	}

	function pickAvatar(e: Event) {
		const input = e.target as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		avatarError = '';
		if (!file) return;
		if (file.type !== 'image/png') return (avatarError = 'PNG 画像を選んでください');
		if (file.size > AVATAR_SPEC.maxBytes) {
			return (avatarError = `ファイルが大きすぎます（${Math.round(AVATAR_SPEC.maxBytes / 1024)}KB まで）`);
		}
		const reader = new FileReader();
		reader.onload = () => {
			const src = String(reader.result);
			const im = new Image();
			im.onload = () => {
				avatarError = checkAvatarSize(im.naturalWidth, im.naturalHeight) ?? '';
				if (!avatarError) setAvatar(src);
			};
			im.onerror = () => (avatarError = '画像として読めませんでした');
			im.src = src;
		};
		reader.readAsDataURL(file);
	}
</script>

<svelte:head>
	<title>{info.name} | うんJタウン</title>
</svelte:head>

<div class="app">
	<header>
		<a class="home" href={resolve('/')} aria-label="箱庭一覧へ">≡</a>
		<div class="title">
			<strong>{info.name}</strong>
			<small>
				{#if !SOCKET_URL}ひとり用{:else if online}{count}人{:else}接続中…{/if}
				{#if hasDraft}・下書き{/if}
			</small>
		</div>
		<button class:on={edit} onclick={toggleEdit}>編集</button>
		<button class:on={panel === 'settings'} onclick={() => (panel = panel === 'settings' ? 'none' : 'settings')}>
			設定
		</button>
	</header>

	<canvas bind:this={canvas} style:height="{VIEW_H}px"></canvas>

	<section class="mid">
		{#if panel === 'settings'}
			<div class="panel">
				<label>
					なまえ
					<input bind:value={name} maxlength="16" onchange={saveName} />
				</label>
				<div>
					アバター
					<p class="note">
						横{AVATAR_SPEC.frames}コマ（立ち・歩き1・歩き2）を並べた透過PNG。右ななめ前向きで描く（左向きは自動で反転）。
						1コマ {AVATAR_SPEC.minW}〜{AVATAR_SPEC.maxW} × {AVATAR_SPEC.minH}〜{AVATAR_SPEC.maxH}px、{AVATAR_SPEC.maxBytes /
							1024}KB まで。
						{#if PAINT_URL}<a href={PAINT_URL} target="_blank" rel="noopener">HGペイントで描く</a>{/if}
					</p>
					<div class="row">
						<img class="avatar" src={avatar ?? fileUrl(DEFAULT_AVATAR)} alt="いまのアバター" />
						<label class="file">
							画像を選ぶ
							<input type="file" accept="image/png" onchange={pickAvatar} />
						</label>
						{#if avatar}<button onclick={() => setAvatar(null)}>標準に戻す</button>{/if}
					</div>
					{#if avatarError}<p class="error">{avatarError}</p>{/if}
				</div>
				<button onclick={() => (panel = 'none')}>閉じる</button>
			</div>
		{:else if panel === 'ddl'}
			<div class="panel">
				<p class="note">
					この箱庭の定義（DDL）です。直接書き換えて「反映」もできます。公開するには towns/{info.id}.json
					に貼り付けてください。
				</p>
				<textarea bind:value={ddl} spellcheck="false"></textarea>
				{#if ddlError}<p class="error">{ddlError}</p>{/if}
				<div class="row">
					<button onclick={copyDdl}>コピー</button>
					<button onclick={applyDdl}>反映</button>
					<button onclick={() => (panel = 'none')}>閉じる</button>
				</div>
			</div>
		{:else if edit}
			<div class="panel">
				{#if picked}
					<div class="row">
						<img class="thumb" src={fileUrl(picked.src)} alt="" />
						<span class="note">x{picked.x} y{picked.y} z{picked.z ?? 0}</span>
						<button onclick={() => change(null)}>削除</button>
					</div>
					<div class="row">
						<button onclick={() => nudge(-1, 0)}>←</button>
						<button onclick={() => nudge(1, 0)}>→</button>
						<button onclick={() => nudge(0, 1)}>↑</button>
						<button onclick={() => nudge(0, -1)}>↓</button>
						<button onclick={() => layer(-1)}>奥へ</button>
						<button onclick={() => layer(1)}>手前へ</button>
					</div>
					<div class="row">
						<button onclick={cycleCollider}>判定：{COLLIDER_LABEL[picked.collider ?? 'none']}</button>
						<button onclick={cycleLight}>光：{picked.light ?? 'なし'}</button>
					</div>
				{:else}
					<p class="note">
						{placeSrc ? '画面をタップすると置けます。' : '素材を選んでタップで置く／置いた物をタップ（長押し）で選ぶ。'}
						編集中は壁をすり抜けて上下にも動けます。
					</p>
				{/if}
				<div class="palette">
					{#each PALETTE as [src, label] (src)}
						<button class:on={placeSrc === src} onclick={() => choose(src)} aria-label={label}>
							<img src={fileUrl(src)} alt="" />
						</button>
					{/each}
					<button class:on={!!placeSrc && !placeSrc.startsWith('/')} onclick={chooseUrl}>URL</button>
				</div>
				<div class="row">
					<button onclick={() => resizeTown(-160)}>幅−</button>
					<span class="note">{info.width}px</span>
					<button onclick={() => resizeTown(160)}>幅＋</button>
					<button onclick={cycleDark}>暗さ：{info.dark || 'なし'}</button>
				</div>
				<div class="row">
					<button onclick={openDdl}>DDL</button>
					{#if hasDraft}<button onclick={discardDraft}>下書きを捨てる</button>{/if}
				</div>
			</div>
		{:else}
			<div class="log" bind:this={logEl}>
				{#each log as line, i (i)}
					<p class:sys={!line.name}>{#if line.name}<b>{line.name}</b>：{/if}{line.text}</p>
				{/each}
			</div>
			<form onsubmit={send}>
				<input bind:value={text} maxlength="140" placeholder="ひとこと" enterkeyhint="send" autocomplete="off" />
				<button>送る</button>
			</form>
		{/if}
	</section>

	<footer>
		<button class="pad" use:hold={'left'} aria-label="左へ">◀</button>
		<button class="pad" use:hold={'right'} aria-label="右へ">▶</button>
		<span class="gap"></span>
		{#if edit}
			<button class="pad" use:hold={'down'} aria-label="下へ">▼</button>
		{:else}
			<button class="small" onclick={() => game?.respawn()}>はじめの場所へ</button>
		{/if}
		<button class="pad jump" use:hold={'jump'} aria-label={edit ? '上へ' : 'ジャンプ'}>▲</button>
	</footer>
</div>

<style>
	.app {
		position: fixed;
		inset: 0;
		display: flex;
		flex-direction: column;
		user-select: none;
		-webkit-user-select: none;
		touch-action: manipulation;
		padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);
	}
	header {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 6px 8px;
		flex: none;
	}
	.home {
		font-size: 20px;
		text-decoration: none;
		padding: 0 6px;
	}
	.title {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		line-height: 1.2;
	}
	.title strong {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	small,
	.note {
		font-size: 12px;
		opacity: 0.65;
	}
	canvas {
		display: block;
		width: 100%;
		flex: none;
		/* スクロールやピンチを canvas では起こさない */
		touch-action: none;
		background: #0b0c14;
	}
	.mid {
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;
	}
	.log {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		padding: 6px 10px;
		user-select: text;
		-webkit-user-select: text;
	}
	.log p {
		margin: 0 0 2px;
		overflow-wrap: anywhere;
	}
	.log .sys {
		opacity: 0.5;
		font-size: 12px;
	}
	form {
		display: flex;
		gap: 6px;
		padding: 6px 8px;
		flex: none;
	}
	form input {
		flex: 1;
		min-width: 0;
	}
	.panel {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		padding: 8px 10px;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.panel p {
		margin: 0;
	}
	.panel label {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
	}
	.palette {
		display: flex;
		gap: 6px;
		overflow-x: auto;
		flex: none;
		padding-bottom: 2px;
	}
	.palette button {
		flex: none;
		width: 52px;
		height: 52px;
		padding: 4px;
		display: grid;
		place-items: center;
	}
	.palette img,
	.thumb {
		max-width: 40px;
		max-height: 40px;
		image-rendering: pixelated;
	}
	.avatar {
		height: 48px;
		image-rendering: pixelated;
		background: #2a2d42;
		border-radius: 6px;
	}
	.file {
		background: #2a2d42;
		border: 1px solid #3d4160;
		border-radius: 8px;
		padding: 6px 10px;
	}
	.file input {
		display: none;
	}
	textarea {
		flex: 1;
		min-height: 120px;
		font-family: ui-monospace, monospace;
		font-size: 12px;
		white-space: pre;
		user-select: text;
		-webkit-user-select: text;
	}
	.error {
		color: #ffb0a8;
		font-size: 12px;
	}
	button.on {
		background: #4a5bd0;
		border-color: #8794f0;
	}
	footer {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 8px 12px 12px;
		flex: none;
	}
	.gap {
		flex: 1;
	}
	.pad {
		width: 64px;
		height: 56px;
		font-size: 22px;
		border-radius: 14px;
		touch-action: none;
	}
	.jump {
		width: 80px;
	}
	.small {
		font-size: 12px;
		opacity: 0.8;
	}
</style>
