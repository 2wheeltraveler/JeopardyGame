/*
  Trivia showdown — standalone platform layer.
  Gives the game the same small API it used on claude.ai (live rooms, saved
  data, device id), backed by Firebase Realtime Database and the browser.
  Fill in config.js with your Firebase project settings.
*/
(function () {
  'use strict';
  var cfg = window.FIREBASE_CONFIG;
  var fdb = null;
  try {
    if (cfg && cfg.databaseURL && window.firebase) {
      firebase.initializeApp(cfg);
      fdb = firebase.database();
    }
  } catch (e) { fdb = null; }
  window.__fbReady = !!fdb;
  window.__fbKick = function () { if (!fdb) return; try { fdb.goOffline(); setTimeout(function () { try { fdb.goOnline(); } catch (e) {} }, 250); } catch (e) {} };

  var LS = 'trivia-showdown-v1-';
  var me = 'p' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  var clean = function (v) { return v === undefined ? null : JSON.parse(JSON.stringify(v)); };
  var TS = function () { return firebase.database.ServerValue.TIMESTAMP; };

  var connected = false, connCbs = new Set(), offset = 0;
  if (fdb) {
    fdb.ref('.info/connected').on('value', function (s) {
      connected = !!s.val();
      connCbs.forEach(function (f) { try { f(connected); } catch (e) {} });
    });
    fdb.ref('.info/serverTimeOffset').on('value', function (s) { offset = +s.val() || 0; });
  }

  var rooms = {};
  var UP = { hi: 1, bz: 1, fx: 1 };
  function makeRoom(name) {
    var base = fdb.ref('rooms/' + name), peersRef = base.child('peers'), evRef = base.child('ev'), myRef = peersRef.child(me);
    // Phone-to-host chatter (hi, bz, fx) goes to its own list so phones never download each other's messages.
    var upRef = fdb.ref('rooms/' + name + '-up/ev'), upQ = null, peersOn = false;
    var pres = {}, peersMap = {}, snap = Object.freeze([]), peerCbs = new Set(), topicCbs = {}, left = false;
    var mk = function (id, v) {
      return Object.freeze({ peer: id, by: null, isMe: id === me, sameTab: id === me, kind: 'viewer', guest: false,
        presence: Object.freeze((v && v.p) || {}), updatedAt: Date.now() });
    };
    var writePres = function () { return myRef.set({ p: clean(pres), u: TS() }).catch(function () {}); };
    myRef.onDisconnect().remove();
    writePres();
    var reassert = function (c) { if (c && !left) { myRef.onDisconnect().remove(); writePres(); } };
    connCbs.add(reassert);

    var onVal = function (s) {
      var v = s.val() || {}, prev = peersMap, arr = [], joined = [], updated = [], gone = [];
      peersMap = {};
      Object.keys(v).forEach(function (id) {
        var old = prev[id], np = (v[id] && v[id].p) || {};
        var p = old && JSON.stringify(old.presence) === JSON.stringify(np) ? old : mk(id, v[id]);
        peersMap[id] = p; arr.push(p);
        if (!old) joined.push(p); else if (old !== p) updated.push(p);
      });
      Object.keys(prev).forEach(function (id) { if (!peersMap[id]) gone.push(prev[id]); });
      if (!peersMap[me]) { var self = mk(me, { p: pres }); peersMap[me] = self; arr.push(self); }
      snap = Object.freeze(arr);
      var ch = { peers: snap, joined: Object.freeze(joined), left: Object.freeze(gone), updated: Object.freeze(updated) };
      peerCbs.forEach(function (f) { try { f(ch); } catch (e) { console.error(e); } });
    };
    // Subscribe to the full player list only when this device asks for it (the host does; phones don't).
    var watchPeers = function () { if (!peersOn && !left) { peersOn = true; peersRef.on('value', onVal); } };

    var evQ = null, onEv = function (s) {
      var v = s.val() || {}, fns = topicCbs[v.t];
      if (!fns) return;
      var msg = Object.freeze({ topic: v.t, data: v.d === undefined ? null : v.d, peer: v.f, by: null,
        isMe: v.f === me, sameTab: v.f === me, kind: 'viewer', guest: false });
      fns.forEach(function (f) { try { f(msg); } catch (e) { console.error(e); } });
    };
    // Only hear moments sent from now on (server time).
    var startP = fdb.ref('.info/serverTimeOffset').once('value').then(function (s) { return Date.now() + (+s.val() || 0) - 500; });
    startP.then(function (start) {
      if (left) return;
      evQ = evRef.orderByChild('ts').startAt(start);
      evQ.on('child_added', onEv);
    });
    var watchUp = function () {
      if (upQ) return;
      upQ = true;
      startP.then(function (start) { if (left) return; upQ = upRef.orderByChild('ts').startAt(start); upQ.on('child_added', onEv); });
    };
    // Tidy: drop moments older than an hour.
    var tidy = function (ref) {
      ref.orderByChild('ts').endAt(Date.now() + offset - 3600000).limitToFirst(300).once('value').then(function (s) {
        var u = {}; s.forEach(function (c) { u[c.key] = null; });
        if (Object.keys(u).length) ref.update(u).catch(function () {});
      }).catch(function () {});
    };
    setTimeout(function () { tidy(evRef); tidy(upRef); }, 8000);

    var api = {
      name: name,
      me: me,
      emit: function (t, d) {
        if (left) return Promise.reject({ code: 'invalid_argument', message: 'left' });
        return (UP[t] ? upRef : evRef).push({ t: t, d: clean(d === undefined ? null : d), f: me, ts: TS() })
          .then(function () {}, function () { throw { code: 'upstream_error', message: 'send failed' }; });
      },
      on: function (t, f) { if (UP[t]) watchUp(); (topicCbs[t] = topicCbs[t] || new Set()).add(f); return function () { topicCbs[t].delete(f); }; },
      presence: function (patch) {
        Object.keys(patch || {}).forEach(function (k) { if (patch[k] === null) delete pres[k]; else pres[k] = clean(patch[k]); });
        return writePres();
      },
      peers: function () { watchPeers(); return snap; },
      onPeers: function (f) {
        peerCbs.add(f); watchPeers();
        setTimeout(function () { if (peerCbs.has(f)) f({ peers: snap, joined: snap, left: [], updated: [] }); }, 0);
        return function () { peerCbs.delete(f); };
      },
      connected: function () { return connected; },
      onConnection: function (f) { connCbs.add(f); setTimeout(function () { f(connected); }, 0); return function () { connCbs.delete(f); }; },
      leave: function () {
        left = true; delete rooms[name];
        if (peersOn) peersRef.off('value', onVal); if (evQ) evQ.off('child_added', onEv); if (upQ && upQ !== true) upQ.off('child_added', onEv); connCbs.delete(reassert);
        return myRef.onDisconnect().cancel().catch(function () {}).then(function () { return myRef.remove(); }).catch(function () {});
      }
    };
    return api;
  }
  var roomNS = fdb ? Object.freeze({
    join: function (name) {
      if (!/^[a-z0-9][a-z0-9_.-]{0,47}$/.test(name)) return Promise.reject({ code: 'invalid_argument', message: 'bad room name' });
      if (!rooms[name]) rooms[name] = makeRoom(name);
      return Promise.resolve(rooms[name]);
    }
  }) : null;

  // Saved data: "live/..." is shared through Firebase; everything else stays in this browser.
  function lsKey(p) { return LS + 'db-' + p; }
  function lsDoc(p) {
    var read = function () { try { var v = localStorage.getItem(lsKey(p)); return v === null ? null : JSON.parse(v); } catch (e) { return null; } };
    var mksnap = function () { var v = read(); return { exists: v !== null, data: function () { return v; }, metadata: { fromCache: false } }; };
    return {
      get: function () { return Promise.resolve(mksnap()); },
      set: function (v) { try { localStorage.setItem(lsKey(p), JSON.stringify(v)); } catch (e) {} return Promise.resolve(); },
      delete: function () { try { localStorage.removeItem(lsKey(p)); } catch (e) {} return Promise.resolve(); },
      onSnapshot: function (cb) { setTimeout(function () { cb(mksnap()); }, 0); return function () {}; }
    };
  }
  function fbDoc(p) {
    var ref = fdb.ref(p);
    var mk = function (s) { var v = s.val(); return { exists: s.exists(), data: function () { return v; }, metadata: { fromCache: false } }; };
    return {
      get: function () { return ref.once('value').then(mk); },
      set: function (v) { return ref.set(clean(v)); },
      delete: function () { return ref.remove(); },
      onSnapshot: function (cb) { var f = function (s) { cb(mk(s)); }; ref.on('value', f); return function () { ref.off('value', f); }; }
    };
  }
  var dbNS = Object.freeze({
    doc: function (p) {
      if (/^live\//.test(p)) {
        if (fdb) return fbDoc(p);
        return { get: function () { return Promise.reject({ code: 'unavailable' }); }, set: function () { return Promise.reject({ code: 'unavailable' }); },
          delete: function () { return Promise.resolve(); }, onSnapshot: function () { return function () {}; } };
      }
      return lsDoc(p);
    }
  });
  var userNS = Object.freeze({
    id: function () {
      var id = null;
      try { id = localStorage.getItem(LS + 'uid'); if (!id) { id = 'u' + Math.random().toString(36).slice(2, 12); localStorage.setItem(LS + 'uid', id); } } catch (e) { id = 'u-temp'; }
      return Promise.resolve(id);
    }
  });

  window.claude = Object.freeze({
    use: function (n) {
      if (n === 'room') return Promise.resolve(roomNS);
      if (n === 'db') return Promise.resolve(dbNS);
      if (n === 'user') return Promise.resolve(userNS);
      return Promise.resolve(null);
    }
  });
})();
