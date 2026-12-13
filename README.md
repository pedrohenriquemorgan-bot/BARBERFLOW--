# BarberFlow

SaaS multiempresa para barbearias. React + TypeScript + Tailwind + Supabase.

**Estado:** o repositório contém migrations 1 a 24, uma Edge Function de reserva pública e telas de reserva, gestão por link e solicitações. A existência das migrations no Git não significa que estejam aplicadas no Supabase. A última leitura de produção disponível nesta auditoria indicava aplicação até a migration 18; confirme o estado remoto antes de qualquer implantação.

## Estrutura
- `supabase/migrations/` migrações em ordem (aplicar sempre no projeto de DESENVOLVIMENTO primeiro)
- `supabase/tests/database/` testes pgTAP (isolamento, privilégios, auditoria)
- `src/features/` auth e barbearias; `src/shared/` UI e libs
- `docs/DECISIONS.md` decisões técnicas e provisórias

## Como rodar (Codespaces, pelo navegador do Android)
1. Abra o repositório no GitHub (Chrome, "Versão para computador") → Code → Codespaces → Create.
2. `npm install` (roda sozinho no primeiro acesso) e `cp .env.example .env`.
3. Crie um projeto Supabase **de desenvolvimento**. Preencha `.env` com a URL e a chave **anon/publishable**. Nunca a `service_role`.
4. Em Authentication → URL Configuration, inclua a URL do Codespaces (porta 5173) em Redirect URLs.
5. Banco local para testes: `npx supabase init` (cria `config.toml`, não apaga as migrações) e `npx supabase start`.
6. Rode todas as suítes pgTAP presentes em `supabase/tests/database/` com `npx supabase test db`. Não considere os testes aprovados até executar o comando e verificar o resultado completo.
7. Só então: `npx supabase link --project-ref SEU_REF_DEV` e `npx supabase db push`.
8. `npm run dev`. Pause o Codespace ao terminar (economiza horas gratuitas).

## Primeiro super_admin (procedimento controlado)
Não existe cadastro público. Depois de criar sua conta normal e ativar MFA (TOTP) nela, insira o registro em `admin_users` pelo SQL Editor do projeto, em ambiente controlado, com seu `user_id`. Sem trigger com e-mail fixo.

## Depois dos testes passarem (ambiente de DESENVOLVIMENTO)
1. Edge Function: copie `supabase/config.functions.example.toml` para `supabase/config.toml`, depois
   `npx supabase functions deploy public-booking` e `npx supabase secrets set ALLOWED_ORIGIN=https://SEU-DOMINIO TURNSTILE_SECRET_KEY=...`.
   Sem `TURNSTILE_SECRET_KEY` a criação de reservas é recusada (só em dev use `ALLOW_NO_CAPTCHA=true`).
   No front, defina `VITE_TURNSTILE_SITE_KEY` (chave pública).
2. Jobs: execute `docs/cron.sql.example` no SQL Editor.
3. Plano único: faça login como super_admin (com MFA) e chame `admin_upsert_plan`. Nenhum valor comercial foi inventado.
4. Publicação: Vercel (o `vercel.json` já trata as rotas do SPA). Variáveis: as duas `VITE_SUPABASE_*` (+ Turnstile).

## Telas existentes
Login/cadastro, criação de barbearia, seletor de barbearia, estado da assinatura, **catálogo e expediente** (serviços, profissionais,
preço por profissional, horários, convite de barbeiro), **solicitações e agenda** (aprovar, recusar, cancelar, concluído/faltou),
**financeiro** (resumo do mês, saldos a receber, pagamento parcial idempotente, despesas), página pública `/b/slug`,
gestão da reserva por link `/r/token`, aceite de convite `/convite/token`.

## Ainda NÃO existe
Telas de: comissões, configurações da barbearia (intervalo/antecedência), anulação/correção de pagamento (BF-021) e estorno,
painel do barbeiro com seus valores e comissões, área de assinatura/pagamento, painel administrativo, reagendamento na tela do cliente.
Também: worker de envio de notificações (depende do provedor de WhatsApp/e-mail); ativação de assinatura por pagamento (depende do gateway);
LGPD/política de privacidade; backups testados. As funções de banco para quase tudo isso já existem; falta a interface.
