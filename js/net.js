// APEX CLASH — Zero-Database Transient Room Transport
// Mode A: Auto-connects to optional Node.js in-memory WebSocket server (server.js) when served via HTTP/WS.
// Mode B: Seamless zero-backend BroadcastChannel + localStorage fallback for instant invite-link dual-tab demos.
// No database, no login, no cookies — room state lives strictly in volatile RAM and self-destructs after TTL.

(() => {
function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

class TransientRoomClient {
  constructor(callbacks = {}) {
    this.cb = callbacks; // onStatus, onPeerJoin, onPeerLeave, onMessage, onError, onMemoryWipe
    this.roomId = null;
    this.role = null; // 'p1' | 'p2'
    this.transport = 'local'; // 'ws' | 'tab' | 'local'
    this.playerName = '';
    this.searching = false;
    this.ws = null;
    this.bc = null;
    this.matchBc = null;
    this.ttlSeconds = 60;
    this.peerConnected = false;
    this.bytesInMemory = 0;
    this.closed = false;
    this.clientId = Math.random().toString(36).slice(2, 10);
    this._storageListener = null;
    this._matchStorageListener = null;
    this._heartbeatTimer = null;
    this._wsKeepaliveTimer = null;
    this._matchTimer = null;
  }

  _startWsKeepalive() {
    if (this._wsKeepaliveTimer) clearInterval(this._wsKeepaliveTimer);
    this._wsKeepaliveTimer = setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN && !this.closed) {
        try { this.ws.send(JSON.stringify({ type: 'ping' })); } catch {}
      }
    }, 25000);
  }

  setPlayerName(name) {
    this.playerName = String(name || '').trim().slice(0, 16);
    if (this.transport === 'ws' && this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify({ type: 'set_name', name: this.playerName }));
      } catch {}
    }
  }

  getShareUrl() {
    const base = window.location.href.split('?')[0].split('#')[0];
    return `${base}?room=${encodeURIComponent(this.roomId || '')}`;
  }

  async createOrJoin(roomId, preferredRole = 'p1') {
    this.disconnect(false);
    this.closed = false;
    this.roomId = roomId.toUpperCase();
    this.role = preferredRole;
    this.peerConnected = false;

    // Attempt WebSocket connection if running from an http(s) origin (e.g. node server.js)
    const canTryWs = window.location.protocol === 'http:' || window.location.protocol === 'https:';
    if (canTryWs) {
      const wsOk = await this._tryWebSocket({ matchmake: false });
      if (wsOk) {
        this.transport = 'ws';
        this._emitStatus();
        return 'ws';
      }
    }

    // Fallback to zero-backend same-browser BroadcastChannel / localStorage relay
    this._setupTabChannel();
    this.transport = 'tab';
    this._emitStatus();
    return 'tab';
  }

  async validateAndJoin(roomId) {
    this.disconnect(false);
    this.closed = false;
    this.roomId = String(roomId || '').trim().toUpperCase();
    this.role = 'p2';
    this.peerConnected = false;

    const canTryWs = window.location.protocol === 'http:' || window.location.protocol === 'https:';
    if (canTryWs) {
      const wsRes = await this._tryValidateJoinWs();
      if (wsRes.wsReachable) {
        if (wsRes.ok) {
          this.transport = 'ws';
          this._emitStatus();
          return { ok: true, transport: 'ws' };
        }
        this.disconnect(false);
        return { ok: false, reason: wsRes.reason || 'INVALID OR EXPIRED ROOM CODE' };
      }
    }

    // Fallback: verify a Host tab is actually listening on BroadcastChannel
    const tabOk = await this._tryValidateJoinTab();
    if (tabOk) {
      this.transport = 'tab';
      this._emitStatus();
      return { ok: true, transport: 'tab' };
    }
    this.disconnect(false);
    return { ok: false, reason: 'INVALID OR EXPIRED ROOM CODE' };
  }

  _tryValidateJoinWs() {
    return new Promise((resolve) => {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${proto}//${window.location.host}/ws?room=${encodeURIComponent(this.roomId)}&role=p2&joinOnly=1&cid=${this.clientId}`;
      let settled = false;
      let opened = false;
      const finish = (res) => {
        if (!settled) {
          settled = true;
          clearTimeout(timeout);
          resolve(res);
        }
      };

      const timeout = setTimeout(() => {
        try { if (this.ws) this.ws.close(); } catch {}
        this.ws = null;
        finish({ wsReachable: opened, ok: false, reason: 'CONNECTION TIMED OUT' });
      }, 6000);

      try {
        const ws = new WebSocket(url);
        this.ws = ws;
        ws.onopen = () => {
          opened = true;
          this._startWsKeepalive();
          if (this.playerName) {
            try { ws.send(JSON.stringify({ type: 'set_name', name: this.playerName })); } catch {}
          }
        };
        ws.onmessage = (ev) => {
          this.bytesInMemory = Math.max(ev.data.length, 64);
          let msg;
          try { msg = JSON.parse(ev.data); } catch { return; }
          if (msg.type === 'room_assigned') {
            this.searching = false;
            this.roomId = msg.roomId;
            this.role = msg.role;
            this.ttlSeconds = msg.ttl || 60;
            this.peerConnected = !!msg.peerConnected;
            this._emitStatus();
            finish({ wsReachable: true, ok: true });
            if (this.peerConnected) this.cb.onPeerJoin?.(msg);
          } else if (msg.type === 'room_error') {
            finish({ wsReachable: true, ok: false, reason: msg.reason || 'INVALID ROOM CODE' });
          } else if (msg.type === 'room_wiped') {
            if (!settled) {
              finish({ wsReachable: true, ok: false, reason: msg.reason || 'INVALID OR EXPIRED ROOM CODE' });
            } else {
              this.bytesInMemory = 0;
              this.peerConnected = false;
              this.cb.onMemoryWipe?.(msg);
            }
          } else if (msg.type === 'peer_joined') {
            this.searching = false;
            this.peerConnected = true;
            this._emitStatus();
            this.cb.onPeerJoin?.(msg);
          } else if (msg.type === 'peer_left') {
            this.peerConnected = false;
            this._emitStatus();
            this.cb.onPeerLeave?.(msg);
          } else if (msg.type === 'relay') {
            this.cb.onMessage?.(msg.payload);
          }
        };
        ws.onerror = () => {
          if (!opened) {
            this.ws = null;
            finish({ wsReachable: false, ok: false });
          }
        };
        ws.onclose = () => {
          if (!settled) {
            finish({ wsReachable: opened, ok: false, reason: 'INVALID OR EXPIRED ROOM CODE' });
          } else if (this.transport === 'ws' && !this.closed) {
            this.peerConnected = false;
            this._emitStatus();
            this.cb.onPeerLeave?.({});
          }
        };
      } catch {
        this.ws = null;
        finish({ wsReachable: false, ok: false });
      }
    });
  }

  _tryValidateJoinTab() {
    return new Promise((resolve) => {
      this._setupTabChannel();
      if (this.peerConnected) {
        resolve(true);
        return;
      }
      const start = Date.now();
      const poll = setInterval(() => {
        if (this.peerConnected) {
          clearInterval(poll);
          resolve(true);
        } else if (Date.now() - start >= 900 || this.closed) {
          clearInterval(poll);
          resolve(false);
        }
      }, 60);
    });
  }

  async findRandomMatch() {
    this.disconnect(false);
    this.closed = false;
    this.searching = true;
    this.roomId = null;
    this.role = 'p1';
    this.peerConnected = false;

    const canTryWs = window.location.protocol === 'http:' || window.location.protocol === 'https:';
    if (canTryWs) {
      const wsOk = await this._tryWebSocket({ matchmake: true });
      if (wsOk) {
        this.transport = 'ws';
        this._emitStatus();
        return 'ws';
      }
    }

    this._setupTabMatchmaking();
    this.transport = 'tab';
    this._emitStatus();
    return 'tab';
  }

  _tryWebSocket({ matchmake = false } = {}) {
    return new Promise((resolve) => {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const query = matchmake
        ? `matchmake=1&cid=${this.clientId}`
        : `room=${encodeURIComponent(this.roomId)}&role=${this.role}&cid=${this.clientId}`;
      const url = `${proto}//${window.location.host}/ws?${query}`;
      let settled = false;
      const done = (ok) => {
        if (!settled) {
          settled = true;
          clearTimeout(timeout);
          resolve(ok);
        }
      };

      const timeout = setTimeout(() => {
        try { if (this.ws) this.ws.close(); } catch {}
        this.ws = null;
        done(false);
      }, 6000);

      try {
        const ws = new WebSocket(url);
        this.ws = ws;
        ws.onopen = () => {
          this._startWsKeepalive();
          if (this.playerName) {
            try { ws.send(JSON.stringify({ type: 'set_name', name: this.playerName })); } catch {}
          }
          done(true);
        };
        ws.onmessage = (ev) => {
          this.bytesInMemory = Math.max(ev.data.length, 64);
          let msg;
          try { msg = JSON.parse(ev.data); } catch { return; }
          if (msg.type === 'matchmaking_waiting') {
            this.searching = true;
            this.peerConnected = false;
            this._emitStatus();
          } else if (msg.type === 'room_assigned') {
            this.searching = false;
            this.roomId = msg.roomId;
            this.role = msg.role;
            this.ttlSeconds = msg.ttl || 60;
            this.peerConnected = !!msg.peerConnected;
            this._emitStatus();
            if (this.peerConnected) this.cb.onPeerJoin?.(msg);
          } else if (msg.type === 'peer_joined') {
            this.searching = false;
            this.peerConnected = true;
            this._emitStatus();
            this.cb.onPeerJoin?.(msg);
          } else if (msg.type === 'peer_left') {
            this.peerConnected = false;
            this._emitStatus();
            this.cb.onPeerLeave?.(msg);
          } else if (msg.type === 'room_error') {
            this.bytesInMemory = 0;
            this.peerConnected = false;
            this.cb.onError?.(msg);
          } else if (msg.type === 'room_wiped') {
            this.bytesInMemory = 0;
            this.peerConnected = false;
            this.cb.onMemoryWipe?.(msg);
          } else if (msg.type === 'relay') {
            this.cb.onMessage?.(msg.payload);
          }
        };
        ws.onerror = () => {
          this.ws = null;
          done(false);
        };
        ws.onclose = () => {
          if (this.transport === 'ws' && !this.closed) {
            this.peerConnected = false;
            this._emitStatus();
            this.cb.onPeerLeave?.({});
          }
        };
      } catch {
        this.ws = null;
        done(false);
      }
    });
  }

  _setupTabMatchmaking() {
    const lobbyKey = 'apex-clash-random-lobby';
    const cleanupLobby = () => {
      if (this._matchTimer) {
        clearInterval(this._matchTimer);
        this._matchTimer = null;
      }
      if (this.matchBc) {
        try { this.matchBc.close(); } catch {}
        this.matchBc = null;
      }
      if (this._matchStorageListener) {
        window.removeEventListener('storage', this._matchStorageListener);
        this._matchStorageListener = null;
      }
    };

    const sendLobby = (data) => {
      const env = { ...data, sender: this.clientId, ts: Date.now() };
      if (this.matchBc) {
        try { this.matchBc.postMessage(env); } catch {}
      }
      try {
        localStorage.setItem(lobbyKey, JSON.stringify(env));
        setTimeout(() => {
          try { localStorage.removeItem(lobbyKey); } catch {}
        }, 80);
      } catch {}
    };

    const enterMatchedRoom = (roomId, role) => {
      if (!this.searching || this.closed) return;
      this.searching = false;
      cleanupLobby();
      this.roomId = roomId;
      this.role = role;
      this._setupTabChannel();
      this._emitStatus();
    };

    const handleLobbyMsg = (env) => {
      if (!env || env.sender === this.clientId || !this.searching || this.closed) return;
      if (env.type === 'seek') {
        if (this.clientId < env.sender) {
          const roomId = generateRoomCode();
          sendLobby({ type: 'matched', target: env.sender, roomId });
          enterMatchedRoom(roomId, 'p1');
        }
      } else if (env.type === 'matched' && env.target === this.clientId && env.roomId) {
        enterMatchedRoom(env.roomId, 'p2');
      }
    };

    if (typeof BroadcastChannel !== 'undefined') {
      this.matchBc = new BroadcastChannel(lobbyKey);
      this.matchBc.onmessage = (e) => handleLobbyMsg(e.data);
    }
    this._matchStorageListener = (e) => {
      if (e.key !== lobbyKey || !e.newValue) return;
      try { handleLobbyMsg(JSON.parse(e.newValue)); } catch {}
    };
    window.addEventListener('storage', this._matchStorageListener);

    sendLobby({ type: 'seek' });
    this._matchTimer = setInterval(() => {
      if (this.searching && !this.closed) sendLobby({ type: 'seek' });
    }, 1000);
  }

  _setupTabChannel() {
    const channelName = `apex-clash-room-${this.roomId}`;
    const handleEnvelope = (env) => {
      if (!env || env.sender === this.clientId || env.room !== this.roomId) return;
      this.bytesInMemory = JSON.stringify(env).length;
      if (env.type === 'hello') {
        this.peerConnected = true;
        this._emitStatus();
        this._sendRawTab({ type: 'welcome', charId: env.charId });
        this.cb.onPeerJoin?.(env);
      } else if (env.type === 'welcome') {
        this.peerConnected = true;
        this._emitStatus();
        this.cb.onPeerJoin?.(env);
      } else if (env.type === 'bye') {
        this.peerConnected = false;
        this._emitStatus();
        this.cb.onPeerLeave?.(env);
      } else if (env.type === 'wipe') {
        this.bytesInMemory = 0;
        this.peerConnected = false;
        this.cb.onMemoryWipe?.(env);
      } else if (env.type === 'payload') {
        this.cb.onMessage?.(env.payload);
      }
    };

    if (typeof BroadcastChannel !== 'undefined') {
      this.bc = new BroadcastChannel(channelName);
      this.bc.onmessage = (e) => handleEnvelope(e.data);
    }

    // Also mirror through localStorage events as secondary tab relay
    this._storageListener = (e) => {
      if (e.key !== channelName || !e.newValue) return;
      try { handleEnvelope(JSON.parse(e.newValue)); } catch {}
    };
    window.addEventListener('storage', this._storageListener);

    // Announce presence
    this._sendRawTab({ type: 'hello' });
    this._heartbeatTimer = setInterval(() => {
      if (!this.peerConnected && !this.closed) {
        this._sendRawTab({ type: 'hello' });
      }
    }, 1500);
  }

  _sendRawTab(data) {
    if (!this.roomId) return;
    const env = { ...data, sender: this.clientId, room: this.roomId, ts: Date.now() };
    this.bytesInMemory = JSON.stringify(env).length;
    if (this.bc) {
      try { this.bc.postMessage(env); } catch {}
    }
    try {
      const key = `apex-clash-room-${this.roomId}`;
      localStorage.setItem(key, JSON.stringify(env));
      // Immediately clear trace from localStorage so we stay zero-persistence!
      setTimeout(() => {
        try { localStorage.removeItem(key); } catch {}
      }, 80);
    } catch {}
  }

  send(payload) {
    if (this.transport === 'ws' && this.ws && this.ws.readyState === WebSocket.OPEN) {
      const raw = JSON.stringify({ type: 'relay', payload });
      this.bytesInMemory = raw.length;
      this.ws.send(raw);
    } else if (this.transport === 'tab') {
      this._sendRawTab({ type: 'payload', payload });
    }
  }

  wipeRoom(reason = 'MATCH COMPLETE — TTL EXPIRED') {
    if (this.transport === 'ws' && this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify({ type: 'wipe', reason }));
      } catch {}
    } else if (this.transport === 'tab') {
      this._sendRawTab({ type: 'wipe', reason });
    }
    this.bytesInMemory = 0;
    this.peerConnected = false;
    this._emitStatus();
  }

  _emitStatus() {
    this.cb.onStatus?.({
      roomId: this.roomId,
      role: this.role,
      transport: this.transport,
      searching: this.searching,
      peerConnected: this.peerConnected,
      bytesInMemory: this.bytesInMemory,
      shareUrl: this.getShareUrl(),
    });
  }

  disconnect(notify = true) {
    this.closed = true;
    this.searching = false;
    if (this._heartbeatTimer) {
      clearInterval(this._heartbeatTimer);
      this._heartbeatTimer = null;
    }
    if (this._wsKeepaliveTimer) {
      clearInterval(this._wsKeepaliveTimer);
      this._wsKeepaliveTimer = null;
    }
    if (this._matchTimer) {
      clearInterval(this._matchTimer);
      this._matchTimer = null;
    }
    if (notify && this.transport === 'tab') {
      this._sendRawTab({ type: 'bye' });
    }
    if (this.ws) {
      try { this.ws.close(); } catch {}
      this.ws = null;
    }
    if (this.bc) {
      try { this.bc.close(); } catch {}
      this.bc = null;
    }
    if (this.matchBc) {
      try { this.matchBc.close(); } catch {}
      this.matchBc = null;
    }
    if (this._storageListener) {
      window.removeEventListener('storage', this._storageListener);
      this._storageListener = null;
    }
    if (this._matchStorageListener) {
      window.removeEventListener('storage', this._matchStorageListener);
      this._matchStorageListener = null;
    }
    this.peerConnected = false;
    this.bytesInMemory = 0;
  }
}
window.ApexModules = window.ApexModules || {};
window.ApexModules.generateRoomCode = generateRoomCode;
window.ApexModules.TransientRoomClient = TransientRoomClient;
})();
