'use strict';

const http = require('http');
const fs   = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

// ─── Config ───────────────────────────────────────────────────────────────────
const PORT = 3000;
const CLIENT_FILE = path.join(__dirname, '..', 'client', 'index.html');

// ─── Class definitions ────────────────────────────────────────────────────────
const CLASSES = {
  warrior: {
    name: 'Guerreiro',
    emoji: '⚔️',
    maxHp: 120,
    minDmg: 12,
    maxDmg: 22,
    critChance: 0.15,
    critMult: 1.8,
  },
  archer: {
    name: 'Arqueiro',
    emoji: '🏹',
    maxHp: 90,
    minDmg: 10,
    maxDmg: 20,
    critChance: 0.30,
    critMult: 2.0,
  },
  mage: {
    name: 'Mago',
    emoji: '🔮',
    maxHp: 80,
    minDmg: 18,
    maxDmg: 32,
    critChance: 0.15,
    critMult: 1.8,
  },
};

// ─── Rooms & state ────────────────────────────────────────────────────────────
const rooms = new Map();   // roomId → Room

class Room {
  constructor(id) {
    this.id          = id;
    this.fighters    = [];   // max 2 Player
    this.spectators  = [];
    this.turn        = 0;
    this.state       = 'idle'; // 'idle' | 'battle' | 'shopping'
    this.ranking     = {};   // playerName → wins
    this.history     = [];
  }

  broadcast(data, excludeWs = null) {
    const msg = JSON.stringify(data);
    for (const p of this.fighters) {
      if (p.ws !== excludeWs && p.ws.readyState === 1) p.ws.send(msg);
    }
    for (const s of this.spectators) {
      if (s.ws !== excludeWs && s.ws.readyState === 1) s.ws.send(msg);
    }
  }

  broadcastAll(data) { this.broadcast(data, null); }

  send(ws, data) {
    if (ws.readyState === 1) ws.send(JSON.stringify(data));
  }

  currentFighter() { return this.fighters[this.turn % 2]; }
  opponent(fighter) { return this.fighters.find(f => f !== fighter); }

  addHistory(entry) {
    this.history.push(entry);
    if (this.history.length > 100) this.history.shift();
  }
}

class Player {
  constructor(ws, name, cls) {
    this.ws            = ws;
    this.name          = name;
    this.cls           = CLASSES[cls];
    this.clsKey        = cls;
    this.hp            = this.cls.maxHp;
    this.defending     = false;
    this.gold          = 0;
    this.specialCD     = 0;  // turns until special available
    this.healCD        = 0;
    this.rematchVote   = false;
    this.equipment     = { sword: false, armor: false, amulet: false };
  }

  get maxHp()    { return this.cls.maxHp + (this.equipment.armor ? 10 : 0); }
  get minDmg()   { return this.cls.minDmg + (this.equipment.sword ? 3 : 0); }
  get maxDmg()   { return this.cls.maxDmg + (this.equipment.sword ? 3 : 0); }
  get critChance(){ return this.cls.critChance + (this.equipment.amulet ? 0.05 : 0); }
  get critMult() { return this.cls.critMult; }

  toPublic() {
    return {
      name:      this.name,
      cls:       this.clsKey,
      clsName:   this.cls.name,
      clsEmoji:  this.cls.emoji,
      hp:        this.hp,
      maxHp:     this.maxHp,
      gold:      this.gold,
      specialCD: this.specialCD,
      healCD:    this.healCD,
      equipment: this.equipment,
    };
  }
}

// ─── HTTP server ──────────────────────────────────────────────────────────────
const server = http.createServer((req, res) => {
  fs.readFile(CLIENT_FILE, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(data);
  });
});

// ─── WebSocket server ─────────────────────────────────────────────────────────
const wss = new WebSocketServer({ server });

wss.on('connection', ws => {
  ws._player = null;
  ws._room   = null;

  ws.on('message', raw => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    handleMessage(ws, msg);
  });

  ws.on('close', () => handleDisconnect(ws));

  // Send server welcome
  send(ws, { type: 'CONNECTED' });
});

// ─── Message router ───────────────────────────────────────────────────────────
function handleMessage(ws, msg) {
  switch (msg.type) {
    case 'JOIN':      return handleJoin(ws, msg);
    case 'ACTION':    return handleAction(ws, msg);
    case 'CHAT':      return handleChat(ws, msg);
    case 'REMATCH':   return handleRematch(ws);
    case 'BUY':       return handleBuy(ws, msg);
    default: send(ws, { type: 'ERROR', message: 'Tipo de mensagem desconhecido' });
  }
}

// ─── JOIN ─────────────────────────────────────────────────────────────────────
function handleJoin(ws, msg) {
  const { name, room: roomId, cls } = msg;

  if (!name || !roomId || !cls) {
    return send(ws, { type: 'ERROR', message: 'Nome, sala e classe são obrigatórios' });
  }
  if (!CLASSES[cls]) {
    return send(ws, { type: 'ERROR', message: 'Classe inválida' });
  }
  if (!name.trim() || name.length > 20) {
    return send(ws, { type: 'ERROR', message: 'Nome inválido (máx 20 chars)' });
  }

  if (!rooms.has(roomId)) rooms.set(roomId, new Room(roomId));
  const r = rooms.get(roomId);

  // Check name collision in fighters
  if (r.fighters.some(f => f.name === name.trim())) {
    return send(ws, { type: 'ERROR', message: 'Nome já em uso nesta sala' });
  }

  const player = new Player(ws, name.trim(), cls);
  ws._player = player;
  ws._room   = r;

  if (r.fighters.length < 2) {
    r.fighters.push(player);

    send(ws, {
      type:    'JOINED',
      name:    player.name,
      cls:     player.clsKey,
      clsName: player.cls.name,
      clsEmoji:player.cls.emoji,
      maxHp:   player.maxHp,
      isSpectator: false,
      ranking: r.ranking,
    });

    if (r.fighters.length === 1) {
      send(ws, { type: 'WAITING' });
    } else {
      startBattle(r);
    }
  } else {
    // Spectator
    r.spectators.push({ ws, name: player.name });
    send(ws, {
      type: 'JOINED',
      name: player.name,
      isSpectator: true,
      ranking: r.ranking,
    });
    send(ws, {
      type: 'SPECTATOR_STATE',
      fighters: r.fighters.map(f => f.toPublic()),
      history:  r.history,
      state:    r.state,
    });
  }
}

// ─── Battle start ─────────────────────────────────────────────────────────────
function startBattle(r) {
  r.state   = 'battle';
  r.turn    = Math.random() < 0.5 ? 0 : 1; // random first turn
  r.history = [];

  for (const f of r.fighters) {
    f.defending    = false;
    f.specialCD    = 0;
    f.healCD       = 0;
    f.rematchVote  = false;
    f.shopReady    = false;
    f.hp           = f.maxHp;
  }

  r.broadcastAll({
    type:     'BATTLE_START',
    fighters: r.fighters.map(f => f.toPublic()),
    turnName: r.currentFighter().name,
  });
}

// ─── ACTION ──────────────────────────────────────────────────────────────────
function handleAction(ws, msg) {
  const r = ws._room;
  const p = ws._player;
  if (!r || !p || r.state !== 'battle') return send(ws, { type: 'ERROR', message: 'Batalha não iniciada' });
  if (r.currentFighter() !== p) return send(ws, { type: 'ERROR', message: 'Não é o seu turno' });

  const opp = r.opponent(p);
  const { action } = msg;
  let result = {};

  // Decrement cooldowns at start of turn
  if (p.specialCD > 0) p.specialCD--;
  if (p.healCD > 0)    p.healCD--;

  if (action === 'attack') {
    const { damage, crit } = rollDamage(p, opp);
    opp.hp = Math.max(0, opp.hp - damage);
    opp.defending = false;
    result = { action: 'attack', actorName: p.name, damage, crit, blocked: false };
    r.addHistory(`${p.name} atacou ${opp.name} (${crit ? 'CRÍTICO! ' : ''}-${damage} HP)`);

  } else if (action === 'defend') {
    p.defending = true;
    result = { action: 'defend', actorName: p.name, damage: 0, crit: false, blocked: false };
    r.addHistory(`${p.name} se defendeu`);

  } else if (action === 'special') {
    if (p.specialCD > 0) return send(ws, { type: 'ERROR', message: `Golpe especial em cooldown (${p.specialCD} turnos)` });
    const dmg = rand(25, 40);
    const absorbed = opp.defending ? Math.floor(dmg * 0.65) : 0;
    const finalDmg = dmg - absorbed;
    opp.hp = Math.max(0, opp.hp - finalDmg);
    opp.defending = false;
    p.specialCD = 3;
    result = { action: 'special', actorName: p.name, damage: finalDmg, crit: false, blocked: absorbed > 0 };
    r.addHistory(`${p.name} usou Golpe Especial em ${opp.name} (-${finalDmg} HP)${absorbed > 0 ? ' [BLOQUEADO PARCIALMENTE]' : ''}`);

  } else if (action === 'heal') {
    if (p.healCD > 0) return send(ws, { type: 'ERROR', message: `Cura em cooldown (${p.healCD} turnos)` });
    const amount = rand(15, 25);
    p.hp = Math.min(p.maxHp, p.hp + amount);
    p.healCD = 4;
    result = { action: 'heal', actorName: p.name, healAmount: amount, damage: 0, crit: false, blocked: false };
    r.addHistory(`${p.name} se curou (+${amount} HP)`);

  } else {
    return send(ws, { type: 'ERROR', message: 'Ação inválida' });
  }

  r.turn++;

  const payload = {
    type:     'ACTION',
    ...result,
    fighters: r.fighters.map(f => f.toPublic()),
    turnName: r.currentFighter().name,
    history:  r.history.slice(-20),
  };

  r.broadcastAll(payload);

  // Check win condition
  if (opp.hp <= 0) {
    endGame(r, p, opp);
  }
}

function rollDamage(attacker, defender) {
  let dmg = rand(attacker.minDmg, attacker.maxDmg);
  const crit = Math.random() < attacker.critChance;
  if (crit) dmg = Math.round(dmg * attacker.critMult);

  if (defender.defending) {
    dmg = Math.max(1, Math.floor(dmg * 0.35));
    defender.defending = false;
  }
  return { damage: dmg, crit };
}

// ─── End game ─────────────────────────────────────────────────────────────────
function endGame(r, winner, loser) {
  r.state = 'shopping';

  winner.gold += 50;
  loser.gold  += 15;

  r.ranking[winner.name] = (r.ranking[winner.name] || 0) + 1;

  // Reset vote flags so both must explicitly click "Pronto"
  for (const f of r.fighters) {
    f.rematchVote = false;
    f.shopReady   = false;
  }

  r.addHistory(`🏆 ${winner.name} venceu a batalha!`);

  r.broadcastAll({
    type:        'GAME_OVER',
    winnerName:  winner.name,
    loserName:   loser.name,
    fighters:    r.fighters.map(f => f.toPublic()),
    ranking:     r.ranking,
    history:     r.history,
  });
}

// ─── REMATCH ──────────────────────────────────────────────────────────────────
function handleRematch(ws) {
  const r = ws._room;
  const p = ws._player;
  if (!r || !p) return;
  if (r.state !== 'shopping') return send(ws, { type: 'ERROR', message: 'Não é possível pedir revanche agora' });
  if (p.rematchVote) return; // ignore duplicate votes

  p.rematchVote = true;

  const allReady = r.fighters.every(f => f.rematchVote);

  // Notify everyone about the vote (and whether both are ready)
  r.broadcastAll({ type: 'REMATCH_VOTE', voterName: p.name, allReady });

  if (allReady) {
    startBattle(r);
  }
}

// ─── CHAT ─────────────────────────────────────────────────────────────────────
function handleChat(ws, msg) {
  const r = ws._room;
  const p = ws._player;
  if (!r) return;

  const text = String(msg.text || '').trim().slice(0, 200);
  if (!text) return;

  r.broadcastAll({
    type:       'CHAT',
    senderName: p ? p.name : 'Espectador',
    text,
    isSpectator: !p,
  });
}

// ─── BUY (shop) ──────────────────────────────────────────────────────────────
const SHOP = {
  sword:  { name: 'Espada de Ferro', cost: 30, desc: '+3 dano' },
  armor:  { name: 'Armadura',        cost: 40, desc: '+10 HP' },
  amulet: { name: 'Amuleto',         cost: 50, desc: '+5% crítico' },
};

function handleBuy(ws, msg) {
  const r = ws._room;
  const p = ws._player;
  if (!r || !p) return;
  if (r.state !== 'shopping') return send(ws, { type: 'ERROR', message: 'Só é possível comprar entre batalhas' });

  const item = SHOP[msg.item];
  if (!item) return send(ws, { type: 'ERROR', message: 'Item inválido' });
  if (p.equipment[msg.item]) return send(ws, { type: 'ERROR', message: 'Você já possui este item' });
  if (p.gold < item.cost) return send(ws, { type: 'ERROR', message: 'Ouro insuficiente' });

  p.gold -= item.cost;
  p.equipment[msg.item] = true;

  send(ws, {
    type:   'BUY_OK',
    item:   msg.item,
    player: p.toPublic(),
  });
}

// ─── Disconnect ───────────────────────────────────────────────────────────────
function handleDisconnect(ws) {
  const r = ws._room;
  const p = ws._player;
  if (!r) return;

  const specIdx = r.spectators.findIndex(s => s.ws === ws);
  if (specIdx !== -1) {
    r.spectators.splice(specIdx, 1);
    return;
  }

  if (p) {
    r.fighters = r.fighters.filter(f => f !== p);
    r.state    = 'idle';
    r.broadcastAll({ type: 'PLAYER_LEFT', name: p.name });
  }

  // Clean up empty rooms
  if (r.fighters.length === 0 && r.spectators.length === 0) {
    rooms.delete(r.id);
  }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
function rand(min, max) { return Math.floor(Math.random() * (max - min + 1)) + min; }
function send(ws, data) { if (ws.readyState === 1) ws.send(JSON.stringify(data)); }

// ─── Start ────────────────────────────────────────────────────────────────────
server.listen(PORT, () => {
  console.log('\n🎮 Mini RPG Multiplayer Server');
  console.log(`   HTTP  → http://localhost:${PORT}`);
  console.log(`   WS    → ws://localhost:${PORT}\n`);
});
