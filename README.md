# 👁️ Olho de Tandera

Vigia em tempo real dos 15 jogadores da carteira VIP da **Jogou Ganhou**.
A cada minuto ele olha o Quantum Core e manda push no celular quando um jogador:

- 🟢 fica online
- 💰 deposita
- ⏳ pede saque (fica pendente)
- 💸 recebe o saque
- 🟡 usa as fichas douradas

## Como funciona

```
Netlify (agendado, 1x por minuto) ──► MCP do Quantum Core (site=jogouganhou)
        │ compara com a última olhada (Netlify Blobs)
        └──► web-push ──► seu celular
Painel (PWA) ──► /api/estado (protegido por senha)
```

## Publicar (1ª vez)

```bash
cd C:\Users\micha\Projetos\olhedetandera
npm install
npm run vapid          # gera VAPID_PUBLIC e VAPID_PRIVATE
netlify init           # cria o site no Netlify
```

No Netlify → **Site configuration → Environment variables**, crie:

| Variável | Valor |
|---|---|
| `QC_MCP_TOKEN` | o token `wnr_mcp…` do Quantum Core (o mesmo do jogouganhou-depositos) |
| `QC_SITE` | `jogouganhou` |
| `SENHA_PAINEL` | a senha para entrar no painel |
| `VAPID_PUBLIC` / `VAPID_PRIVATE` | as do `npm run vapid` |

Depois: `netlify deploy --prod`

## No celular

1. Abra o site → entre com a senha.
2. **iPhone:** Safari → Compartilhar → *Adicionar à Tela de Início* → abra pelo ícone.
3. Ajustes → **Ativar neste aparelho** → **Mandar teste**.

## Ajuste fino (se algum dado não aparecer)

Abra **Ajustes → Diagnóstico do Quantum Core**. Ele mostra todas as ferramentas
do Quantum Core, quais o vigia escolheu e o que voltou para o jogador #1.
Se precisar, fixe a ferramenta certa por variável no Netlify:

| Variável | Para quê |
|---|---|
| `QC_TOOL_DEPOSITOS` | ferramenta de depósitos |
| `QC_TOOL_SAQUES` | ferramenta de saques |
| `QC_TOOL_FICHAS` | ferramenta de bônus / fichas douradas |
| `QC_TOOL_SESSAO` / `QC_TOOL_PERFIL` | de onde tirar "online" / último acesso |
| `QC_FICHAS_FILTRO` | nome do bônus das fichas (padrão `dourad\|gold\|ficha\|chip`) |
| `ONLINE_MIN` | minutos sem atividade para virar offline (padrão 10) |
| `QC_ARGS_EXTRA` | argumentos fixos em JSON, ex. `{"site":"jogouganhou"}` |

## Trocar os jogadores da carteira

Edite `netlify/functions/_lib/carteira.mjs` e publique de novo.
