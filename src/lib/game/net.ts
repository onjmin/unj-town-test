// Socket.io でのリアルタイム同期。箱庭1つ = room 1つ。
// サーバーが無い・つながらないときは、ひとりで歩けるオフライン動作になる。
import { io, type Socket } from 'socket.io-client';
import type { PeerInfo } from './game';

export const SOCKET_URL: string =
	import.meta.env.VITE_SOCKET_URL ?? (import.meta.env.DEV ? 'http://localhost:3001' : '');

export interface JoinInfo {
	town: string;
	name: string;
	x: number;
	y: number;
	dir: number;
	avatar: string | null;
}

export interface NetHandlers {
	/** 入室のたびに、いまその箱庭にいる人の一覧が届く。 */
	peers(list: PeerInfo[]): void;
	join(p: PeerInfo): void;
	leave(id: string): void;
	move(id: string, x: number, y: number, dir: number): void;
	chat(id: string, name: string, text: string): void;
	status(online: boolean): void;
}

export class Net {
	private socket: Socket | null = null;

	/** getJoin は再接続時にも呼ばれ、その時点の居場所で入り直す。 */
	constructor(
		private getJoin: () => JoinInfo,
		private h: NetHandlers
	) {
		if (!SOCKET_URL) return;
		const s = (this.socket = io(SOCKET_URL, { transports: ['websocket', 'polling'] }));
		s.on('connect', () => {
			h.status(true);
			this.join();
		});
		s.on('disconnect', () => {
			h.status(false);
			h.peers([]);
		});
		s.on('peer:join', (p: PeerInfo) => h.join(p));
		s.on('peer:leave', (id: string) => h.leave(id));
		s.on('peer:move', (id: string, x: number, y: number, dir: number) => h.move(id, x, y, dir));
		s.on('chat', (id: string, name: string, text: string) => h.chat(id, name, text));
	}

	/** 箱庭に入る（移動・名前やアバターの変更時も同じ）。 */
	join() {
		this.socket?.emit('join', this.getJoin(), (list: PeerInfo[]) => {
			if (Array.isArray(list)) this.h.peers(list);
		});
	}

	move(x: number, y: number, dir: number) {
		// 位置は最新だけ届けばよいので、詰まったら捨てる
		this.socket?.volatile.emit('move', x, y, dir);
	}

	chat(text: string) {
		this.socket?.emit('chat', text);
	}

	close() {
		this.socket?.close();
	}
}
