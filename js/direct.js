/* Online play without accounts, for the game on an ordinary website. The two
 * browsers talk straight to each other (WebRTC, through PeerJS). A free public
 * PeerJS server only introduces them. Offers the same join(name) as the claude.ai
 * `room`, so js/net.js works with either.
 * To use your own PeerJS server, set window.PEER_SERVER = { host, port, path, secure } first. */
(function (root) {
  let lib = null;
  const load = () => lib = lib || new Promise((ok, no) => {
    if (root.Peer) return ok(); const e = document.createElement('script'); e.src = 'js/peerjs.min.js'; e.onload = () => ok(); e.onerror = () => { lib = null; no(new Error('peerjs')); }; document.head.append(e);
  });
  const fail = code => Object.assign(new Error(code), { code });

  async function join(name, role) {
    await load(); const host = role === 'host', id = 'feather-smash-' + name, opts = { debug: 0, ...root.PEER_SERVER };
    const net = host ? new root.Peer(id, opts) : new root.Peer(opts), peers = new Map(), links = new Set(); // peers: id -> { peer, kind, presence, link, last }
    let mine = {}, count = 0, closed = false, onChange = null, onError = null, broken = null, tries = 0, timer = 0;
    const list = () => [{ peer: net.id, sameTab: true, kind: 'viewer', presence: mine }, ...peers.values()];
    const tell = c => onChange && onChange({ peers: list(), joined: [], left: [], updated: [], ...c });
    const stop = why => { if (closed || broken) return; broken = fail(why); if (onError) onError(broken); };
    const send = link => { if (link.open) try { link.send({ n: ++count, p: mine }); } catch { /* the link is closing */ } };
    const drop = link => { links.delete(link); const p = peers.get(link.peer); if (p && p.link === link) { peers.delete(link.peer); tell({ left: [p] }); } };
    function use(link) {
      if (links.size >= 4) return link.close(); links.add(link);
      link.on('open', () => { clearTimeout(timer); send(link); });
      link.on('data', m => {
        if (closed || !m || typeof m !== 'object') return; if (m.bye) return drop(link);
        const p = peers.get(link.peer); if (!Number.isFinite(m.n) || !m.p || typeof m.p !== 'object') return;
        if (!p) { const q = { peer: link.peer, sameTab: false, kind: 'viewer', presence: m.p, link, last: m.n }; peers.set(link.peer, q); return tell({ joined: [q] }); }
        if (p.link !== link || m.n <= p.last) return; p.last = m.n; p.presence = m.p; tell({ updated: [p] }); // messages may overtake each other: keep the newest
      });
      link.on('close', () => drop(link)); link.on('error', () => drop(link));
    }

    await new Promise((ok, no) => {
      const slow = setTimeout(() => no(fail('server')), 12000);
      net.on('open', () => { clearTimeout(slow); tries = 0; ok(); });
      net.on('error', e => { clearTimeout(slow); no(fail(e.type)); if (e.type === 'peer-unavailable') stop('nobody'); });
    }).catch(e => { net.destroy(); throw e; });
    // The introduction server is only needed until the two are linked, so losing it later is harmless
    net.on('disconnected', () => { if (closed || links.size) return; if (++tries > 30) return stop('lost'); setTimeout(retry, Math.min(5000, 1000 * tries)); });
    const retry = () => { if (!closed && !links.size && net.disconnected && !net.destroyed) net.reconnect(); };
    const seen = () => { if (!document.hidden) retry(); }; document.addEventListener('visibilitychange', seen); // back from sending the invite in another app
    net.on('connection', use);
    if (!host) { use(net.connect(id, { serialization: 'json', reliable: false })); timer = setTimeout(() => stop('blocked'), 20000); }
    const bye = () => { for (const l of links) if (l.open) try { l.send({ bye: 1 }); } catch { /* already gone */ } };
    root.addEventListener('pagehide', bye);

    return {
      patient: true, // reports by itself when nobody answers
      async presence(o) { mine = { ...mine, ...o }; for (const l of links) send(l); },
      onPeers(fn, bad) { onChange = fn; onError = bad; setTimeout(() => { if (closed) return; if (broken) bad(broken); else tell({ joined: [...peers.values()] }); }, 0); return () => { onChange = onError = null; }; },
      async leave() { if (closed) return; closed = true; clearTimeout(timer); root.removeEventListener('pagehide', bye); document.removeEventListener('visibilitychange', seen); bye(); setTimeout(() => net.destroy(), 300); },
    };
  }
  root.Direct = { load, join };
})(window);
