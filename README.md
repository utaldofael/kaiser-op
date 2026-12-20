# kaiser-op — Fichas de Ordem Paranormal RPG v1.3

Plataforma web estática, rápida e responsiva para criação, edição e gerenciamento completo de fichas de agentes de **Ordem Paranormal RPG (Edição v1.3)**.

Projetada para rodar sem build step diretamente no **GitHub Pages**, com persistência local imediata (`localStorage`) e arquitetura em camada de repositório (`Repository Pattern`) pronta para sincronização em nuvem via **Supabase (PostgreSQL + RLS)**.

---

## Stack & Identidade Visual

- **Front-end puro:** `HTML5` + `CSS3` (design tokens em CSS custom properties) + `JavaScript` (ES Modules nativos, zero frameworks ou bundlers).
- **Hospedagem:** Estática via GitHub Pages (com fallback local instantâneo e adaptador Supabase já estruturado em `js/services/supabaseAdapter.js` + `sql/schema.sql`).
- **Design System (regra 60/30/10):**
  - **Modo Escuro (padrão):** Fundo `#0E0E0E`, superfícies `#171717`, acento principal `#C6F432` (Lima Neon), PV `#DC2626`, SAN `#6366F1`, PE `#F59E0B`.
  - **Modo Claro:** Alternância instantânea no topo com preservação de contraste e legibilidade em cards, badges, modais e cards PNG exportados.
  - **Tipografia:** `Inter` (interface) + `JetBrains Mono` (números, fórmulas e rolagens).

---

## O que já foi implementado

### 1. Gestão de Agentes & Navegação
- **Dashboard de Agentes:** grade de cards com avatar, nome, jogador, classe, trilha, NEX, criação rápida, duplicação, exclusão e **Exportar / Importar ficha completa em JSON**.
- **Wizard de Criação em 4 Etapas:** `Atributos` (validação automática de pontos e redução a 0) → `Origem` (26 origens oficiais com perícias e poder automático) → `Classe / Mundano` (Combatente, Especialista, Ocultista e Mundano 0% NEX) → `Toques Finais` (avatar, nome, jogador e notas).
- **Ficha Principal em 3 Colunas (Desktop) + Layout Mobile Responsivo:**
  - **Coluna Esquerda:** Pentagrama de Atributos interativo, NEX, PE/Turno, Deslocamento, barras editáveis de **PV / SAN / PE**, **Defesa / Bloqueio / Esquiva**, Proteção, Resistências e Proficiências.
  - **Coluna Central:** 28 Perícias oficiais com rolagem direta, troca dinâmica de atributo-base, nível de treino (`0 / +5 / +10 / +15`), campo *Outros* e indicadores de penalidade de carga (`+`) e somente treinada (`*`).
  - **Coluna Direita:** 5 abas completas — **COMBATE**, **HABILIDADES**, **RITUAIS**, **INVENTÁRIO** e **DESCRIÇÃO**.
  - **Mobile:** Drawer lateral de navegação + botão flutuante (**FAB `3×3`**) para alternar rapidamente entre seções sem rolagem excessiva.

### 2. Motor de Regras v1.3 (Cálculos Automáticos)
- **Recursos e Progressão:** cálculo automático de **PV**, **PE**, **SAN** e **PE/Turno** por Classe e NEX (`0%` a `99%`), badges automáticos de estados críticos (**`MACHUCADO`**, **`MORRENDO`**, **`PERTURBADO`** e **`ENLOUQUECENDO`** com contador clicável de 3 rodadas), **DT de Rituais** (`10 + Limite de PE + PRE`), **Defesa** (`10 + AGI + Equipamento + Outros`), **Bloqueio** (`Fortitude`) e **Esquiva** (`Defesa + Reflexos`).
- **Carga & Patente:** cálculo automático de carga máxima (`5 × FOR`, mínimo `2`), penalidade automática de **Sobrecarga (`-5` em perícias `+` e `-3m` no Deslocamento)**, alerta de limite absoluto (**`Impossível carregar`** acima de `2× carga máx`), e progressão automática de **Patente**, **Prestígio**, **Crédito** e **Limites de Itens por Categoria (I–IV)** com opção de **override manual** na aba Inventário.

### 3. Catálogos Completos v1.3 (JSON Estático)
- **26 Origens** (`data/origens.json`) com perícias treinadas e poder de origem.
- **101 Habilidades & Poderes** (`data/habilidades.json`): poderes de Combatente (28), Especialista (26), Ocultista (25) — incluindo **60 Habilidades de Trilha** — e **22 Poderes Paranormais** com suporte a **Afinidade**.
- **82 Rituais** (`data/rituais.json`): 1º ao 4º círculo, com modos **Base / Discente / Verdadeiro**, **Teste do Paranormal (Ocultismo · DT `20 + PE`)** em 3D, botão opcional **`Gastar X PE`** e filtro/seletor inteligente para rituais de elemento **`Varia`**.
- **106 Itens** (`data/itens.json`): armas simples, táticas e pesadas, munições, proteções, equipamentos gerais e itens amaldiçoados, além da biblioteca pessoal **Meus Itens** para itens customizados.
- **58 Melhorias** (`data/melhorias.json`): **23 Modificações** e **35 Maldições** com validação estrita de compatibilidade por tipo/subtipo de item, recálculo automático de Categoria, bônus de ataque/dano/crítico/defesa/resistências e seção **`Melhorias Aplicadas`** nos cards expandidos (com descrição completa v1.3).

### 4. Mecânicas Especiais de Combate
- **Sincronização Inventário ↔ Combate / Defesa / Resistências:** equipar armas, proteções, acessórios ou itens amaldiçoados reflete automaticamente nos ataques, na Defesa e nas Resistências do agente.
- **Munições & Modificações:** trava de munição compatível para armas de fogo/disparo e seletor rápido de munições modificadas (*Dum Dum* `+1` multiplicador de crítico, *Explosiva* `+2d6` dano).
- **Múltiplos Danos Extras:** suporte a danos adicionais por ataque (ex.: maldições elementais, *Sanguinária*, *Vibrante*, etc.) rolados na sequência.
- **Passivos de Habilidades & Ataque Especial:** aplicação automática de passivos como *Golpe Pesado* (`+1d`), *Mão Pesada*, *Golpe de Sorte*, *Segurar o Gatilho*, *Tiro Certeiro*, *Combater com Duas Armas* e seletor de **Ataque Especial** (em Ataque ou Dano) com botão opcional **`Gastar X PE`**.
- **Regras Específicas de Armas:**
  - **Motosserra:** penalidade automática de `-1d20` no teste de ataque (seguindo a regra v1.3 para atributos ≤ 1) e **dados `d6` explosivos** (cada `6` rola `+1d6` encadeado, exibido nos dados 3D, chips e PNG).
  - **Fuzil de Precisão:** toggle **`Mirar (+5 margem)`** liberado automaticamente para agentes **Veteranos/Experts em Pontaria (`≥ +10`)**.
  - **Armas Versáteis (`1 Mão` vs `2 Mãos`):** seletor rápido no card para armas de dano duplo (*Bastão* `1d6/1d8`, *Espada* `1d8/1d10`, *Coronhada* `1d4/1d6` e armas customizadas com `/`).

### 5. Dados 3D, Multimídia & Utilitários
- **Palco de Dados 3D em Sequência:** renderização 3D dos dados (`d4`, `d6`, `d8`, `d10`, `d12`, `d20`, `d100`) com revelação sem spoiler de crítico/desastre até os dados pararem.
- **VFX Elementais:** animações e partículas exclusivas por elemento (**Morte**, **Sangue**, **Conhecimento** com 24 sigilos, **Energia** e **Medo**).
- **Áudio Real em MP3:** efeitos sonoros de rolagem, resultado, crítico e desastre (`assets/sounds/`) com controle global de **mute**.
- **Card PNG de Recordação:** exportação em imagem PNG estilizada de qualquer rolagem (avatar do agente, nome, jogador, data/hora, fórmula, chips de dados, badges de crítico/explosão e captura 3D).
- **Crop 1:1 de Imagens:** editor integrado de recorte quadrado para avatares, armas e itens.

---

## Estrutura do Projeto

```text
kaiser-op/
├── index.html                  # Entrada única da SPA (hash routing)
├── css/
│   ├── tokens.css              # Paleta 60/30/10, temas Claro/Escuro e tipografia
│   ├── base.css                # Reset e estilos base
│   ├── layout.css              # Grid de 3 colunas, header e layout mobile
│   └── components.css          # Cards, modais, dados 3D, VFX e controles
├── js/
│   ├── app.js                  # Roteador, tema, áudio e drawer mobile
│   ├── rules/
│   │   ├── ordem-v13.js        # Motor de regras oficiais v1.3
│   │   └── melhorias.js        # Compatibilidade e cálculos de Modificações/Maldições
│   ├── services/
│   │   ├── repository.js       # Camada Repository Pattern
│   │   ├── localAdapter.js     # Persistência localStorage + JSON bundle
│   │   ├── supabaseAdapter.js  # Adaptador pronto para Supabase
│   │   └── dice.js             # Motor de rolagem v1.3 e explosão de dados
│   ├── views/                  # dashboard.js, wizard.js, sheet.js
│   ├── tabs/                   # combate.js, habilidades.js, rituais.js, inventario.js, descricao.js
│   └── utils/                  # dice3dRenderer, diceStage, diceElementVfx, diceAudio, diceShareCard, image, modal, sanitize, asyncLock
├── data/                       # Catálogos v1.3 (origens, habilidades, rituais, itens, melhorias)
├── assets/                     # Pentagramas, 24 sigilos de Conhecimento e 4 MP3 de dados
├── sql/
│   └── schema.sql              # Schema PostgreSQL + RLS para Supabase
└── tests/                      # 16 suítes de testes HTML (regras, segurança, concorrência e dados 3D)
```

---

## Como Rodar Localmente

Como o projeto utiliza ES Modules (`import`/`export`) e `fetch()` dos catálogos em `data/`, basta servir a pasta raiz com qualquer servidor HTTP local:

```bash
# Opção 1 — Python 3
python -m http.server 8080

# Opção 2 — Node.js (npx)
npx serve -l 8080 .
```

Depois, abra `http://localhost:8080` no navegador.

---

## Roadmap — Próximas Atualizações

Em ordem de prioridade:

1. **Integração com Supabase + Sistema de Login *(Prioridade Máxima)***
   - Migração da persistência local para banco de dados em nuvem (**Supabase PostgreSQL + Row Level Security**).
   - Tela de login e cadastro utilizando **Nickname e Senha** para acessar a conta e sincronizar fichas entre dispositivos.
2. **Sistema de Campanhas**
   - Criação e gerenciamento de campanhas pelo mestre, convite de jogadores e organização dos agentes vinculados em cada campanha (com abas de **Agentes** e **Jogadores**).
3. **Ameaças & NPCs**
   - Catálogo consultável de fichas de ameaças e criaturas (filtrável por Elemento — **Conhecimento**, **Energia**, **Morte**, **Sangue**, **Medo** e **Realidade**, além de busca por nome/VD).
   - Ferramenta para o mestre criar ou adaptar suas próprias Ameaças e NPCs.
4. **Personalização de Temas**
   - Seletor de temas e paletas de cores personalizáveis além do Modo Escuro e Modo Claro padrão.
5. **Expansão Final — Suplemento *Sobrevivendo ao Horror***
   - Implementação do suplemento oficial de Ordem Paranormal RPG, adicionando novas mecânicas opcionais, novas origens, nova classe/trilhas, itens e rituais.
