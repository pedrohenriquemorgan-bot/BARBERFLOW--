# Stripe Billing — implementação atual

Status: integração implementada e publicada em **modo de teste**. A integração não está habilitada para cobranças reais.

## Modelo comercial implementado

- Um plano BarberFlow, com três frequências de cobrança.
- Mensal: R$ 39,99.
- Trimestral: R$ 107,97.
- Anual: R$ 379,88.
- Trial de 7 dias por barbearia, controlado pelo banco.
- Cartão: Checkout Stripe em modo `subscription`, com recorrência.
- Pix: Checkout em modo `payment`, cobrança avulsa e renovação manual. O valor vem do Price allowlist do Stripe e o período é estendido conforme a frequência escolhida.
- O navegador nunca ativa uma assinatura. A confirmação depende de webhook Stripe validado ou da função autenticada de recuperação de Pix.

## Fluxos implementados

1. `create-checkout-session`: exige JWT Supabase válido, vínculo ativo de proprietário, barbearia ativa e frequência permitida. Cria Checkout recorrente.
2. `create-pix-checkout`: exige JWT e proprietário, consulta o Price no Stripe, impede cobranças Pix pendentes duplicadas e cria Checkout avulso.
3. `stripe-webhook`: valida HMAC do corpo bruto, aplica tolerância temporal, registra eventos idempotentes e atualiza assinaturas/pagamentos.
4. `recover-pix-payment`: exige autenticação e valida a propriedade, sessão, PaymentIntent, valor, moeda, metadados e estado antes de confirmar o Pix.
5. `my_subscription_access`: calcula o acesso no servidor; o cliente não define o próprio estado de assinatura.

## Estados e regras

- Cartão só libera acesso depois que o Stripe confirma o pagamento inicial.
- Renovações pagas e falhas são reconciliadas pelos eventos de invoice.
- Estados Stripe `past_due`, `unpaid`, `paused` e `incomplete_expired` devem manter o acesso bloqueado ou em atraso.
- Pix pendente, expirado ou falho não ativa acesso.
- Pix confirmado é validado contra o PaymentIntent e confirmado por RPC transacional idempotente.
- Cancelamentos preservam o histórico.
- Nenhum dado de cartão ou CVC é armazenado pelo BarberFlow.

## Segurança e configuração

- As funções Stripe implantadas nesta etapa aceitam exclusivamente chaves `sk_test_`; a recuperação Pix aceita somente sessões `cs_test_`. Não há suporte ativo a cobranças live nesta etapa.
- CORS aceita o domínio principal `https://barberflow-sand.vercel.app`, a origem configurada em `APP_BASE_URL` e previews HTTPS do projeto Vercel `barberflow-*` pertencentes ao projeto. A autenticação JWT continua obrigatória nas funções de checkout.
- Cada tentativa de cartão recebe um `requestId` UUID próprio, incorporado à chave de idempotência Stripe; frequências diferentes e novas tentativas não reutilizam a mesma chave. Para compatibilidade com versões antigas do frontend, o servidor gera um UUID quando o campo não é enviado.
- Chaves Stripe e `SUPABASE_SERVICE_ROLE_KEY` permanecem exclusivamente no ambiente server-side do Supabase.
- A Vercel contém apenas as variáveis públicas necessárias ao frontend.
- O ambiente de produção ainda não está habilitado para pagamentos reais. A ativação futura exige configuração Stripe live, webhook live, testes de ponta a ponta e revisão por um titular adulto/legalmente autorizado.

## Validação já executada

- CI do commit `1b48729`: TypeScript, build de produção e migrations/pgTAP aprovados.
- Banco: 13 arquivos pgTAP e 174 asserções passaram no último CI.
- Supabase: RLS habilitada nas tabelas públicas; as seis tabelas sem políticas diretas também não concedem privilégios de leitura/escrita a `anon` ou `authenticated`.
- Ainda não há suíte automatizada de integração que simule eventos reais Stripe de ponta a ponta; os fluxos de pagamento continuam precisando de validação em sandbox.
- Os logs de 13/12/2026 registraram respostas `OPTIONS 403` em `create-pix-checkout`; o bloqueio estava no CORS rígido que comparava a origem do navegador somente com `APP_BASE_URL`. A lista de origens permitidas foi ajustada para o domínio principal e previews HTTPS conhecidos.

## Pendências antes de produção

- Configurar e testar o par de chaves do Cloudflare Turnstile no frontend e no Supabase. A variável pública `VITE_TURNSTILE_SITE_KEY` não está cadastrada na Vercel neste momento; sem ela, o formulário não consegue enviar token CAPTCHA.
- Ativar a proteção contra senhas comprometidas no Supabase Auth.
- Executar testes completos de cartão, Pix, renovação, falha, cancelamento, webhook duplicado e recuperação usando a Stripe em sandbox.
- Somente depois de aprovação e configuração apropriadas, planejar a mudança para credenciais live. Não colocar chaves secretas no frontend nem em arquivos versionados.
