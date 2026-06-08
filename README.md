# ⚔️ Mini RPG Multiplayer

Jogo de batalha por turnos multiplayer em tempo real com WebSocket puro — sem frameworks, sem banco de dados, apenas Node.js + HTML/CSS/JS.

---

## Como rodar

### 1. Instale as dependências
```bash
npm install
```

### 2. Inicie o servidor
```bash
npm start
```

Você verá:
```
Mini RPG Multiplayer Server
HTTP  → http://localhost:3000
 WS    → ws://localhost:3000
```

### 3. Jogue!
- Abra **duas abas** (ou dois navegadores) em `http://localhost:3000`
- Em cada aba, coloque um **nome diferente**
- Use a **mesma sala** (ex: `sala1`) nos dois
- Escolha sua **classe**
- A batalha começa automaticamente quando 2 jogadores entram!

> Uma 3ª pessoa que entrar na mesma sala entra automaticamente como **espectador**.

---

## Estrutura do projeto

```
mini-rpg/
├── server/
│   └── server.js      ← Servidor WebSocket + HTTP (Node.js)
├── client/
│   └── index.html     ← Cliente do jogo (HTML/CSS/JS puro)
├── package.json
└── README.md
```

---

## Classes

Antes da batalha, cada jogador escolhe uma classe:

| Classe | Emoji | HP | Dano | Crítico | Estilo |
|---|---|---|---|---|---|
| **Guerreiro** | ⚔️ | 120 | 12–22 | 15% | Tanque resistente |
| **Arqueiro** | 🏹 | 90 | 10–20 | 30% (×2.0) | Alta chance de crítico |
| **Mago** | 🔮 | 80 | 18–32 | 15% | Dano máximo explosivo |

---

## Mecânicas de jogo

### Ações por turno

| Ação | Efeito | Cooldown |
|---|---|---|
| **Atacar** | Dano baseado na classe. 20–30% de chance de crítico (×1.8–2.0) | — |
| **Defender** | Reduz o próximo dano recebido em **65%** | — |
| **Golpe Especial** | Dano fixo de **25–40** (ignora parcialmente defesa) | 3 turnos |
| **Curar** | Recupera **15–25 HP** (limitado ao HP máximo) | 4 turnos |

- HP inicial: baseado na classe (80–120)
- Turnos alternados: jogador 1 → jogador 2 → …
- Quem zerar o HP do oponente **vence**

### Sistema de Ouro

| Resultado | Ouro recebido |
|---|---|
| Vitória | +50  |
| Derrota | +15  |

### Loja (entre batalhas)

Gaste ouro adquirido para fortalecer seu personagem:

| Item | Efeito | Custo |
|---|---|---|
| Espada de Ferro | +3 de dano (mín e máx) | 30 |
| Armadura | +10 HP máximo | 40 |
| Amuleto | +5% de chance de crítico | 50 |

> Equipamentos são permanentes durante a sessão e acumulam entre revanchas.

---

## Sistema de Espectadores

Se a sala já tiver 2 jogadores, jogadores extras entram como **espectadores**:

- Assistem à batalha em tempo real
- Podem usar o chat
- Recebem o estado completo da batalha ao entrar
- Não interferem no jogo

---

## Ranking da Sala

Após cada partida, o placar de vitórias é atualizado e exibido com medalhas:

```
🥇 Arthur    4 vitórias
🥈 Goblin    2 vitórias
```

O ranking é mantido em memória enquanto a sala existir.

---

## Revanche

Após o fim de jogo, ambos os jogadores devem clicar em **"Revanche"** para reiniciar. A batalha começa quando os dois confirmarem.

---

## Visual e Animações

| Elemento | Descrição |
|---|---|
| **Tema medieval** | Fundo escuro, bordas douradas, fonte Cinzel |
| **Barras de HP animadas** | Verde (>60%) → Amarelo (30–60%) → Vermelho (<30%) com pulso |
| **Números flutuantes** | Dano, crítico, cura e bloqueio aparecem e somem sobre o personagem |
| **Animação de ataque** | Sprite avança rapidamente ao atacar |
| **Animação de hit** | Sprite treme ao receber dano |
| **Screen shake** | Tela treme levemente a cada golpe |
| **Animação de defesa** | Sprite brilha azul, ícone 🛡️ aparece sobre o jogador |
| **Animação especial** | Sprite brilha laranja com escala aumentada |
| **Animação de cura** | Sprite brilha verde |

---

## Chat

- Mensagens coloridas por jogador (você / oponente / espectador)
- Mensagens de sistema em itálico
- Emojis rápidos: 😎 😱 ⚔️ 🏆 😂 🔥
- Envio com Enter ou botão

---

## Histórico de Combate

Painel lateral com todas as ações da partida atual:

```
⚔️ Batalha iniciada: ⚔️ Arthur (Guerreiro) vs 🔮 Goblin (Mago)
Arthur atacou Goblin (-18 HP)
Goblin se defendeu
Arthur CRÍTICO! atacou Goblin (-32 HP)
🏆 Arthur venceu a batalha!
```

Colorido por tipo: vermelho (ataque), azul (defesa), laranja (especial), verde (cura), dourado (vitória).

---

## Eventos WebSocket

| Tipo | Direção | Descrição |
|---|---|---|
| `CONNECTED` | S→C | Cliente conectou |
| `JOIN` | C→S | Entrar em sala (name, room, cls) |
| `JOINED` | S→C | Confirmação de entrada |
| `WAITING` | S→C | Aguardando oponente |
| `SPECTATOR_STATE` | S→C | Estado atual da batalha (para espectadores) |
| `BATTLE_START` | S→C | Batalha iniciada com os dois fighters |
| `ACTION` | C→S | Ação do jogador (attack, defend, special, heal) |
| `ACTION` | S→C | Resultado da ação (damage, crit, blocked, fighters, history) |
| `GAME_OVER` | S→C | Fim de jogo com vencedor, ranking, histórico |
| `REMATCH` | C→S | Jogador pede revanche |
| `REMATCH_VOTE` | S→C | Notificação de voto de revanche |
| `CHAT` | C→S / S→C | Mensagem de chat |
| `BUY` | C→S | Comprar item da loja |
| `BUY_OK` | S→C | Confirmação de compra com estado atualizado |
| `PLAYER_LEFT` | S→C | Oponente desconectou |
| `ERROR` | S→C | Erro (turno incorreto, cooldown, sala cheia, etc.) |

---

## Requisitos

- **Node.js** v16+
- **1 dependência:** `ws` (WebSocket library)

---

## Tecnologias

| Camada | Tecnologia |
|---|---|
| Servidor | Node.js (http nativo + ws) |
| Cliente | HTML5 / CSS3 / JavaScript puro |
| Comunicação | WebSocket (RFC 6455) |
| Fonte | Google Fonts — Cinzel / Cinzel Decorative |
