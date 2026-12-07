# Stripe Billing — plano de implementação

Status: modelo comercial aprovado; integração ainda não implementada.

## Modelo comercial

- Produto: BarberFlow Essencial (plano único).
- Preço: R$ 39,99 por ciclo mensal.
- Cartão de crédito: Stripe Billing, recorrência mensal.
- Pix: Checkout de pagamento único; o proprietário inicia uma nova cobrança a cada ciclo.
- Não existe trial nem período de carência.
- A confirmação do navegador nunca ativa uma assinatura. Somente eventos verificados da Stripe podem confirmar pagamentos e atualizar acesso.

## Fluxo do proprietário

1. Criar conta e cadastrar a barbearia.
2. Acessar a etapa de contratação da própria barbearia.
3. Escolher cartão ou Pix.
4. Backend valida sessão Supabase, membership ativo e papel `owner`; consulta o plano/preço vigente no banco.
5. Backend cria a sessão Stripe e registra a tentativa local pendente.
6. Usuário conclui o Checkout hospedado pela Stripe.
7. Webhook com assinatura validada confirma pagamento e atualiza a assinatura local.
8. Interface consulta `my_subscription_access`; somente com `operational = true` libera o painel.

## Cartão

- Checkout Session em modo `subscription`, com cartão como forma de pagamento.
- O Customer e o Subscription ID da Stripe devem ser vinculados à barbearia.
- A assinatura local só fica operacional depois do evento de pagamento inicial confirmado (ex.: `invoice.paid`).
- Renovações são reconciliadas por eventos de invoice pagos/falhos.
- Falha de renovação muda o estado local para `past_due`/bloqueado conforme o período e as regras aprovadas.
- Cancelamento deve refletir o estado da Stripe sem apagar histórico.

## Pix

- Checkout Session em modo `payment`, com Pix, BRL e valor fixo validado no servidor.
- A cobrança é de um único ciclo, não uma assinatura recorrente.
- Guardar Checkout Session ID, PaymentIntent ID, vencimento e período que o pagamento cobre.
- Aguardar evento assíncrono de pagamento confirmado; Checkout concluído ou Pix criado não significa pagamento recebido.
- Após confirmação, iniciar/estender o período de 30 dias e marcar a assinatura local como `active`.
- Antes do fim do ciclo, oferecer ação para gerar a cobrança seguinte. Sem pagamento até o vencimento, `private.is_subscription_operational` deve negar acesso pelo relógio do servidor; rotina backend pode atualizar o status para `past_due`/ `blocked`.
- Eventos repetidos devem ser idempotentes. Não prorrogar duas vezes o período pelo mesmo pagamento.

## Segurança e persistência a preparar

A migration 07 atual tem `subscriptions`, `subscription_payments` e `webhook_events`, mas não possui todos os campos de conciliação necessários. Antes de integrar, desenhar uma migration aditiva para persistir, no mínimo:

- Forma de cobrança e modalidade (`card/recurring` ou `pix/manual`).
- Stripe Customer ID.
- Stripe Checkout Session ID.
- Stripe Subscription ID (cartão) e PaymentIntent ID (cada pagamento).
- Estado, vencimento e período coberto de cada cobrança.
- Chaves únicas para IDs externos e proteção contra eventos/pagamentos duplicados.

Não armazenar dados de cartão, CVC ou credenciais de pagamento. Nunca expor `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` ou `SUPABASE_SERVICE_ROLE_KEY) no frontend.

## Edge Functions previstas

- `create-billing-checkout`: exige JWT, confirma que o usuário é owner da barbearia, valida preço/plano no banco e cria Checkout Session. Não aceita preço arbitrário do cliente.
- `stripe-webhook`: endpoint público dedicado, valida assinatura Stripe sobre o corpo bruto, registra evento idempotente em `webhook_events` e processa somente eventos aceitos.
- `create-pix-renewal`: exige JWT e owner, valida ciclo atual e cria cobrança avulsa Pix para o próximo período sem ativar acesso antecipadamente.
- Rotina de reconciliação/expiração: trata sessões abandonadas, pagamentos vencidos e assinaturas Stripe canceladas/falhas.

## Interface prevista

- Tela de contratação com cartão e Pix claramente diferenciados.
- Cartão: informar que a renovação é automática e como cancelar.
- Pix: informar que a renovação é manual, exibir QR/copia-e-cola, vencimento e estado aguardando pagamento.
- Painel de assinatura com método, próximo vencimento e histórico de cobranças.
- Em Pix, botão para gerar a cobrança do próximo ciclo antes do vencimento.
- Erros de consulta ou indisponibilidade do provedor mantêm o painel bloqueado (fail closed), sem presumir pagamento.

## Testes obrigatórios antes de produção

- Owner pode iniciar checkout apenas para a própria barbearia; barbeiro/cliente/usuário externo não pode.
- Preço e moeda são fixos no servidor (R$ 39,99 / BRL).
- Webhook com assinatura inválida é recusado.
- Webhook repetido não duplica pagamento nem estende período.
- Pix pendente/expirado/falhado nunca ativa acesso.
- Pix confirmado ativa apenas um ciclo; nova confirmação duplicada não prorroga novamente.
- Cartão ativa somente após pagamento inicial confirmado; invoice paga/falha/cancelamento atualizam corretamente.
- Período vencido bloqueia o acesso mesmo se a rotina agendada atrasar.
- Usuário não consegue ativar assinatura alterando metadados, URL de retorno ou payload no navegador.

## Limites desta etapa

- Não há integração Stripe no repositório ainda.
- Nenhuma chave Stripe foi solicitada ou armazenada.
- Nenhum pagamento real foi criado.
- Nenhuma migration foi aplicada ao banco remoto.
- Testes e ativação de produção dependem de uma conta Stripe mantida pelo titular adulto/legalmente autorizado e de revisão final.
